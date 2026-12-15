import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
    successResponse,
    requireRole,
    withErrorHandler,
} from '@/lib/api-utils';
import { statusConfigService } from '@/lib/services/StatusConfigService';
import { callbackCodesFromStatuses } from '@/lib/callbacks/pending';
import { callbackGate } from '@/lib/sdr-queue/callback-gate';
import { getSdrMissionScope } from '@/lib/sdr-today-missions';
import { LAST_ACTION_CTES } from '@/lib/sdr-queue/last-action';
import { findAbsentRdvRecalls } from '@/lib/sdr-queue/absent-rdv';
import { findEmailOpenedRecalls } from '@/lib/sdr-queue/email-opened';
import { findSharedPhoneCalls, sharedPhoneRowKey } from '@/lib/sdr-queue/shared-phone';
import { cooldownCutoff, getCooldownDisabledListIds, summarizePaused } from '@/lib/sdr-queue/cooldown';
import { listCommercialIds } from '@/lib/lists/commercials';
import { applySmartOrder, qualifyQueueRows, smartQueueMode } from '@/lib/qualification/queue';
import { compareQueueRows } from '@/lib/sdr-queue/queue-order';


const COMPANY_PHONE_SQL = `COALESCE(NULLIF(co.phone, ''), NULLIF(co."customData"->'additionalPhones'->>0, ''))`;

// ============================================
// OPTIMIZED QUEUE QUERY - PHASE 2.5
// ============================================
// Single SQL query using CTEs for performance
// Now supports missionId and listId filters
// ============================================

export const GET = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(['SDR', 'BUSINESS_DEVELOPER', 'BOOKER'], request);
    const { searchParams } = new URL(request.url);
    const missionId = searchParams.get('missionId');
    const listId = searchParams.get('listId');
    const channelParam = searchParams.get('channel')?.toUpperCase();
    const VALID_CHANNELS = ['CALL', 'EMAIL', 'LINKEDIN'] as const;
    const isValidChannel = (value: string | undefined): value is (typeof VALID_CHANNELS)[number] =>
        !!value && VALID_CHANNELS.includes(value as (typeof VALID_CHANNELS)[number]);
    const channelFilter = isValidChannel(channelParam)
        ? `AND ('${channelParam}' = ANY(m.channels))`
        : '';

    // 24 h pause — a manager can switch it off per list (lib/sdr-queue/cooldown.ts)
    const cooldownDate = cooldownCutoff();
    const sdrId = session.user.id;
    const isBooker = session.user.role === "BOOKER";
    const isSdr = session.user.role === "SDR";

    // SDRs are limited to missions in today's planning (ScheduleBlock), unless they hold the
    // « changer de mission sans planning » permission; never a client-supplied missionId outside it.
    let sdrTodayMissionIds: string[] = [];
    if (isSdr) {
        sdrTodayMissionIds = await getSdrMissionScope(sdrId);
        if (sdrTodayMissionIds.length === 0 || (missionId && !sdrTodayMissionIds.includes(missionId))) {
            return successResponse({
                hasNext: false,
                message: "Aucune mission dans votre planning du jour",
            });
        }
    }

    // Build dynamic where clauses
    const missionFilter = missionId
        ? `AND m.id = '${missionId.replace(/'/g, "''")}'`
        : '';
    const listFilter = listId
        ? `AND l.id = '${listId.replace(/'/g, "''")}'`
        : '';
    const sdrTodayMissionFilter = isSdr
        ? `AND m.id IN (${sdrTodayMissionIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")})`
        : '';

    // Focus Mode « Passer » : prospects skipped in this session, never ranked again
    // in it. Ids are validated (cuid charset) before they reach the SQL string.
    const SKIP_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
    const skipIds = (key: string) =>
        [...new Set(searchParams.getAll(key).flatMap((v) => v.split(",")).map((v) => v.trim()).filter((v) => SKIP_ID_RE.test(v)))].slice(0, 200);
    const skipContactIds = skipIds('skipContact');
    const skipCompanyIds = skipIds('skipCompany');
    const contactSkipFilter = skipContactIds.length
        ? `AND c.id NOT IN (${skipContactIds.map((id) => `'${id}'`).join(",")})`
        : '';
    const companySkipFilter = skipCompanyIds.length
        ? `AND co.id NOT IN (${skipCompanyIds.map((id) => `'${id}'`).join(",")})`
        : '';

    const shouldBypassAssignmentGate = Boolean(missionId);

    // Booker and mission-filtered requests: no SDRAssignment join
    const sdrAssignmentJoin = isBooker || shouldBypassAssignmentGate
        ? ""
        : `INNER JOIN "SDRAssignment" sa ON sa."missionId" = m.id`;
    const sdrAssignmentWhere = isBooker || shouldBypassAssignmentGate
        ? ""
        : `AND sa."sdrId" = $1`;

    // Anti-doublon (lib/ownership): same rule as the action queue: not another
    // SDR's company, not one being worked right now, never an HS one.
    const sdrLiteral = `'${sdrId.replace(/'/g, "''")}'`;
    const ownershipWhere = `AND NOT EXISTS (
                  SELECT 1 FROM "MissionCompany" mco
                  WHERE mco."missionId" = m.id AND mco."companyId" = co.id
                    AND (mco.status IN ('HORS_CIBLE', 'REFUS_DEFINITIF')
                         OR (mco."assignedSdrId" IS NOT NULL AND mco."assignedSdrId" <> ${sdrLiteral})
                         OR (mco."lockedById" IS NOT NULL AND mco."lockedById" <> ${sdrLiteral} AND mco."lockedUntil" >= now())))`;

    // ============================================
    // OPTIMIZED QUERY: Single CTE-based query
    // Now includes both contacts AND companies (for direct company calls)
    // ============================================
    const result = await prisma.$queryRawUnsafe<Array<{
        contact_id: string;
        company_id: string;
        company_name: string;
        company_industry: string | null;
        company_website: string | null;
        company_country: string | null;
        company_phone: string | null;
        contact_first_name: string | null;
        contact_last_name: string | null;
        contact_title: string | null;
        contact_email: string | null;
        contact_phone: string | null;
        contact_linkedin: string | null;
        contact_status: string;
        campaign_id: string;
        campaign_script: string | null;
        mission_name: string;
        mission_channel: string;
        client_id: string;
        client_booking_url: string | null;
        list_id: string;
        last_action_result: string | null;
        last_action_note: string | null;
        last_action_created: Date | null;
        last_action_callback_date: Date | null;
        last_action_sdr_id?: string | null;
        last_action_sdr_name?: string | null;
        last_action_scope?: 'CONTACT' | 'COMPANY' | null;
        company_last_action_result?: string | null;
        company_last_action_note?: string | null;
        company_last_action_created?: Date | null;
        company_last_action_sdr_id?: string | null;
        company_last_action_sdr_name?: string | null;
        priority: number;
        priority_label: string;
    }>>(`
        WITH sdr_contacts AS (
            -- Get all contacts for active missions
            SELECT DISTINCT
                c.id as contact_id,
                co.id as company_id,
                co.name as company_name,
                co.industry as company_industry,
                co.website as company_website,
                co.country as company_country,
                ${COMPANY_PHONE_SQL} as company_phone,
                c."firstName" as contact_first_name,
                c."lastName" as contact_last_name,
                c.title as contact_title,
                c.email as contact_email,
                c.phone as contact_phone,
                c.linkedin as contact_linkedin,
                c.status::text as contact_status,
                camp.id as campaign_id,
                camp.script as campaign_script,
                m.name as mission_name,
                m.channel as mission_channel,
                cl.id as client_id,
                cl."bookingUrl" as client_booking_url,
                l.id as list_id
            FROM "Contact" c
            INNER JOIN "Company" co ON c."companyId" = co.id
            INNER JOIN "List" l ON co."listId" = l.id
            INNER JOIN "Mission" m ON l."missionId" = m.id
            INNER JOIN "Client" cl ON m."clientId" = cl.id
            -- Strategy resolution: prefer the campaign linked to the list, fall back to
            -- the mission's first active campaign for lists still in transition.
            INNER JOIN "Campaign" camp ON camp.id = COALESCE(
                l."campaignId",
                (
                    SELECT c2."id"
                    FROM "Campaign" c2
                    WHERE c2."missionId" = m.id AND c2."isActive" = true
                    ORDER BY c2."createdAt" ASC
                    LIMIT 1
                )
            )
            ${sdrAssignmentJoin}
            WHERE m."isActive" = true
              AND (l."isActive" IS NULL OR l."isActive" = true)
              AND camp."isActive" = true
              -- "Ne plus contacter": same rule as /api/sdr/action-queue
              AND c."excludedAt" IS NULL
              AND co."excludedAt" IS NULL
              ${ownershipWhere}
              ${sdrAssignmentWhere}
              AND (
                  ('CALL' = ANY(m.channels) AND (c.phone IS NOT NULL AND c.phone != '' OR ${COMPANY_PHONE_SQL} IS NOT NULL)) OR
                  ('EMAIL' = ANY(m.channels) AND c.email IS NOT NULL AND c.email != '') OR
                  ('LINKEDIN' = ANY(m.channels) AND c.linkedin IS NOT NULL AND c.linkedin != '')
              )
              ${missionFilter}
              ${sdrTodayMissionFilter}
              ${listFilter}
              ${channelFilter}
              ${contactSkipFilter}
        ),
        sdr_companies AS (
            -- Get companies that can be called directly
            SELECT DISTINCT
                NULL::text as contact_id,
                co.id as company_id,
                co.name as company_name,
                co.industry as company_industry,
                co.website as company_website,
                co.country as company_country,
                ${COMPANY_PHONE_SQL} as company_phone,
                NULL::text as contact_first_name,
                NULL::text as contact_last_name,
                NULL::text as contact_title,
                NULL::text as contact_email,
                NULL::text as contact_phone,
                NULL::text as contact_linkedin,
                'INCOMPLETE'::text as contact_status,
                camp.id as campaign_id,
                camp.script as campaign_script,
                m.name as mission_name,
                m.channel as mission_channel,
                cl.id as client_id,
                cl."bookingUrl" as client_booking_url,
                l.id as list_id
            FROM "Company" co
            INNER JOIN "List" l ON co."listId" = l.id
            INNER JOIN "Mission" m ON l."missionId" = m.id
            INNER JOIN "Client" cl ON m."clientId" = cl.id
            INNER JOIN "Campaign" camp ON camp.id = COALESCE(
                l."campaignId",
                (
                    SELECT c2."id"
                    FROM "Campaign" c2
                    WHERE c2."missionId" = m.id AND c2."isActive" = true
                    ORDER BY c2."createdAt" ASC
                    LIMIT 1
                )
            )
            ${sdrAssignmentJoin}
            WHERE m."isActive" = true
              AND (l."isActive" IS NULL OR l."isActive" = true)
              AND camp."isActive" = true
              -- "Ne plus contacter": same rule as /api/sdr/action-queue
              AND co."excludedAt" IS NULL
              ${ownershipWhere}
              ${sdrAssignmentWhere}
              AND 'CALL' = ANY(m.channels)
              AND ${COMPANY_PHONE_SQL} IS NOT NULL
              AND NOT EXISTS (
                  SELECT 1 FROM "Contact" c2 
                  WHERE c2."companyId" = co.id 
                  AND (
                      ('CALL' = ANY(m.channels) AND c2.phone IS NOT NULL AND c2.phone != '') OR
                      ('EMAIL' = ANY(m.channels) AND c2.email IS NOT NULL AND c2.email != '') OR
                      ('LINKEDIN' = ANY(m.channels) AND c2.linkedin IS NOT NULL AND c2.linkedin != '')
                  )
              )
              ${missionFilter}
              ${sdrTodayMissionFilter}
              ${listFilter}
              ${channelFilter}
              ${companySkipFilter}
        ),
        all_targets AS (
            -- Combine contacts and companies
            SELECT * FROM sdr_contacts
            UNION ALL
            SELECT * FROM sdr_companies
        ),
        ${LAST_ACTION_CTES}
        SELECT *
        FROM targets_with_last_action
        WHERE 1=1
        -- SQL pre-sort is a hint only; JavaScript re-sorts by config-driven priority after the fetch.
        -- LIMIT must be large enough that callbacks (which may have recent last_action_created) are not cut
        -- before the JS priority pass. 2000 covers most production lists while keeping the payload bounded.
        ORDER BY
            CASE WHEN contact_status = 'ACTIONABLE' THEN 0 WHEN contact_status = 'PARTIAL' THEN 1 WHEN contact_status = 'INCOMPLETE' THEN 2 ELSE 3 END,
            COALESCE(last_action_created, '1970-01-01'::timestamp) ASC
        LIMIT 2000
    `, ...(isBooker || shouldBypassAssignmentGate ? [cooldownDate] : [sdrId, cooldownDate]));

    // Resolve missionId for config and fetch interlocuteurs in parallel
    const configMissionIdPromise = (async () => {
        if (missionId) return missionId;
        if (listId) {
            const list = await prisma.list.findUnique({
                where: { id: listId },
                select: { missionId: true },
            });
            if (list?.missionId) return list.missionId;
        }
        if (result.length > 0) {
            const camp = await prisma.campaign.findUnique({
                where: { id: result[0].campaign_id },
                select: { missionId: true },
            });
            return camp?.missionId ?? null;
        }
        return null;
    })();

    // Sort by config once we have it
    const configMissionId = await configMissionIdPromise;
    const config = await statusConfigService.getEffectiveStatusConfig(
        configMissionId ? { missionId: configMissionId } : {}
    );

    // Same callback codes as the Rappels page (stored enum values, triggersCallback only).
    const callbackResultCodes = callbackCodesFromStatuses(config.statuses);
    const now = new Date();

    const [{ contactIds: absentContactIds, companyIds: absentCompanyIds }, cooldownOffListIds, emailOpens] = await Promise.all([
        findAbsentRdvRecalls(result),
        getCooldownDisabledListIds(result.map((r) => r.list_id)),
        findEmailOpenedRecalls(result),
    ]);

    const withPriority = result.map((row) => {
        const isAbsentRdv = row.contact_id
            ? absentContactIds.has(row.contact_id)
            : absentCompanyIds.has(row.company_id);

        if (isAbsentRdv) {
            return { ...row, _priorityOrder: 0, _priorityLabel: "ABSENT_RDV", _openedAt: null as Date | null };
        }
        const { priorityOrder, priorityLabel } = statusConfigService.getPriorityForResult(
            row.last_action_result,
            config
        );
        // Opened our email since the last action: top (lib/sdr-queue/email-opened).
        const open = row.contact_id ? emailOpens.get(row.contact_id) : undefined;
        if (open && priorityOrder < 999) {
            return { ...row, _priorityOrder: 0, _priorityLabel: "EMAIL_OPENED", _openedAt: open.openedAt as Date | null };
        }
        return { ...row, _priorityOrder: priorityOrder, _priorityLabel: priorityLabel, _openedAt: null as Date | null };
    });
    const pausedRows: typeof withPriority = [];
    const filtered = withPriority.filter((r) => {
        if (r._priorityLabel === "ABSENT_RDV") return true;

        const isInCooldown = !cooldownOffListIds.has(r.list_id)
            && !!r.last_action_created && new Date(r.last_action_created).getTime() >= cooldownDate.getTime();
        const isOwnedCallback = !!r.last_action_result && callbackResultCodes.has(r.last_action_result) && r.last_action_sdr_id === sdrId;

        if (r._priorityOrder >= 999) return false;
        // A callback waits for its day, and for its author first.
        const gate = callbackGate(r, sdrId, callbackResultCodes, now);
        if (gate === "owned_by_other") return false;
        if (r._priorityLabel === "EMAIL_OPENED") return true;
        if (gate === "scheduled") return false;
        if (!isInCooldown) return true;
        if (!isOwnedCallback) pausedRows.push(r);
        return isOwnedCallback;
    });
    // Same order as the File d'appels: never-called rows with a number first (lib/sdr-queue/queue-order).
    const sorted = filtered.sort(compareQueueRows);
    // Explained qualification (lib/qualification). SMART_QUEUE=on ranks the whole pool by it;
    // in "shadow" (default) only the prospect being served is explained and the order is untouched.
    // A scoring failure leaves the legacy pick (see qualifyQueueRows).
    const smartMode = smartQueueMode();
    const qualifications = await qualifyQueueRows(smartMode === "on" ? sorted : sorted.slice(0, 1), { config });
    const next = (smartMode === "on" ? applySmartOrder(sorted, qualifications) : sorted)[0];

    if (!next) {
        const paused = summarizePaused(pausedRows);
        const nextBack = [paused.nextContactAt, paused.nextCompanyAt].filter((t): t is string => !!t).sort()[0];
        const scope = listId ? 'cette liste' : missionId ? 'cette mission' : 'vos missions';
        const parisDay = (d: Date) => d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
        const backAt = nextBack ? new Date(nextBack) : null;
        const backLabel = backAt
            ? `${parisDay(backAt) === parisDay(new Date()) ? '' : 'demain '}à ${backAt.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })}`
            : '';
        return successResponse({
            hasNext: false,
            paused,
            message: paused.total > 0 && backAt
                ? `Rien à appeler pour le moment sur ${scope} : ${paused.total} ligne${paused.total > 1 ? 's' : ''} déjà appelée${paused.total > 1 ? 's' : ''} dans les dernières 24 h (pause 24 h). La prochaine revient ${backLabel}.`
                : `Rien à appeler sur ${scope} : aucun contact ni société disponible.`,
        });
    }

    // bookingUrl comes from the raw SQL now; only fetch interlocuteurs separately
    const clientBookingUrl = next.client_booking_url || undefined;
    let clientInterlocuteurs: Array<Record<string, unknown>> = [];
    try {
        const interlocuteurs = await prisma.clientInterlocuteur.findMany({
            where: { clientId: next.client_id, isActive: true },
            orderBy: { createdAt: 'asc' },
        });
        clientInterlocuteurs = interlocuteurs as Array<Record<string, unknown>>;
    } catch (err) {
        console.warn('Could not fetch client interlocuteurs:', err);
    }

    const campaignMeta = await prisma.campaign.findUnique({
        where: { id: next.campaign_id },
        select: { script: true, rules: true, name: true },
    });

    // Source list for provenance — the company's list (one company belongs to one list)
    const sourceList = await prisma.company.findUnique({
        where: { id: next.company_id },
        select: { list: { select: { id: true, name: true, campaignId: true, commercialInterlocuteurId: true, secondaryCommercialIds: true } } },
    });
    const sourceListName = sourceList?.list?.name ?? null;
    const sourceListId = sourceList?.list?.id ?? null;

    // "Base de données par commercial": when the list being worked is owned by a
    // specific commercial (or, failing that, the mission has a default commercial),
    // the booking view surfaces that commercial's calendar first. This is only a
    // preference hint — the SDR can still expand and pick any other calendar.
    let preferredInterlocuteurIds = listCommercialIds(sourceList?.list);
    let preferredInterlocuteurId: string | null = preferredInterlocuteurIds[0] ?? null;
    if (!preferredInterlocuteurId && configMissionId) {
        const missionDefault = await prisma.mission.findUnique({
            where: { id: configMissionId },
            select: { defaultInterlocuteurId: true },
        });
        preferredInterlocuteurId = missionDefault?.defaultInterlocuteurId ?? null;
        preferredInterlocuteurIds = preferredInterlocuteurId ? [preferredInterlocuteurId] : [];
    }

    const onboarding = await prisma.clientOnboarding.findFirst({
        where: { clientId: next.client_id },
        orderBy: { createdAt: "desc" },
        select: { scripts: true },
    });

    let scriptFromCampaign = campaignMeta?.script ?? next.campaign_script ?? null;
    let effectiveStrategyName = campaignMeta?.name ?? null;
    let isInheritedStrategy = !sourceList?.list?.campaignId;

    if ((!scriptFromCampaign || !scriptFromCampaign.trim()) && configMissionId) {
        // Fallback: check if the mission has another active campaign with a script
        const fallbackCamp = await prisma.campaign.findFirst({
            where: {
                missionId: configMissionId,
                isActive: true,
                script: { not: null },
            },
            orderBy: { createdAt: "asc" },
            select: { script: true, name: true, rules: true },
        });
        if (fallbackCamp?.script?.trim()) {
            scriptFromCampaign = fallbackCamp.script;
            if (!effectiveStrategyName) {
                effectiveStrategyName = fallbackCamp.name;
            }
            isInheritedStrategy = true;
        }
    }

    const scriptFromOnboarding = onboarding?.scripts;
    const scriptCompanion = (campaignMeta?.rules as {
        scriptCompanion?: {
            shared?: { content?: string };
            aiShared?: { content?: string };
            defaultTab?: "base" | "additional" | "ai";
        };
    } | null)?.scriptCompanion;

    const normalizedBaseScript = (() => {
        if (typeof scriptFromCampaign === "string" && scriptFromCampaign.trim()) return scriptFromCampaign;
        if (scriptFromOnboarding && typeof scriptFromOnboarding === "object") {
            const onboardingScripts = scriptFromOnboarding as Record<string, unknown>;
            if (typeof onboardingScripts.base === "string" && onboardingScripts.base.trim()) {
                return onboardingScripts.base;
            }
            const ordered = [
                ["Introduction", onboardingScripts.intro],
                ["Decouverte", onboardingScripts.discovery],
                ["Objections", onboardingScripts.objection],
                ["Closing", onboardingScripts.closing],
            ]
                .map(([label, value]) =>
                    typeof value === "string" && value.trim() ? `--- ${label} ---\n${value.trim()}` : null
                )
                .filter((v): v is string => Boolean(v));
            return ordered.join("\n\n");
        }
        return null;
    })();

    const sharedPhoneCalls = await findSharedPhoneCalls([
        { contactId: next.contact_id, companyId: next.company_id, phone: next.contact_phone || next.company_phone },
    ]);

    return successResponse({
        hasNext: true,
        priority: next._priorityLabel,
        qualification: qualifications.get(next) ?? null,
        missionName: next.mission_name,
        contact: next.contact_id ? {
            id: next.contact_id,
            firstName: next.contact_first_name,
            lastName: next.contact_last_name,
            title: next.contact_title,
            email: next.contact_email,
            phone: next.contact_phone,
            linkedin: next.contact_linkedin,
            status: next.contact_status,
        } : null,
        company: {
            id: next.company_id,
            name: next.company_name,
            industry: next.company_industry,
            website: next.company_website,
            country: next.company_country,
            phone: next.company_phone || null,
        },
        campaignId: next.campaign_id,
        strategyName: effectiveStrategyName,
        isInheritedStrategy,
        sourceListId,
        sourceListName,
        channel: next.mission_channel,
        script: normalizedBaseScript,
        scriptAdditional: scriptCompanion?.shared?.content ?? "",
        scriptAiEnhanced: scriptCompanion?.aiShared?.content ?? "",
        scriptDefaultTab: scriptCompanion?.defaultTab ?? "base",
        clientBookingUrl,
        clientInterlocuteurs,
        preferredInterlocuteurId,
        preferredInterlocuteurIds,
        lastAction: next.last_action_result ? {
            result: next.last_action_result,
            note: next.last_action_note,
            createdAt: next.last_action_created?.toISOString(),
            callbackDate: next.last_action_callback_date?.toISOString(),
            scope: next.last_action_scope ?? (next.contact_id ? "CONTACT" : "COMPANY"),
        } : null,
        lastActionBy: next.last_action_sdr_id
            ? { id: next.last_action_sdr_id, name: next.last_action_sdr_name ?? null }
            : null,
        companyLastAction: next.company_last_action_result ? {
            result: next.company_last_action_result,
            note: next.company_last_action_note,
            createdAt: next.company_last_action_created?.toISOString(),
            sdrId: next.company_last_action_sdr_id,
            sdrName: next.company_last_action_sdr_name ?? null,
        } : null,
        sharedPhoneCall: sharedPhoneCalls.get(sharedPhoneRowKey(next.contact_id, next.company_id)) ?? null,
    });
});
