import { prisma } from "@/lib/prisma";
import { LAST_ACTION_CTES } from "@/lib/sdr-queue/last-action";
import { findWorkedCompanyIds } from "@/lib/sdr-queue/company-history";
import { findAbsentRdvRecalls } from "@/lib/sdr-queue/absent-rdv";
import { findEmailOpenedRecalls } from "@/lib/sdr-queue/email-opened";
import { findSharedPhoneCalls, sharedPhoneRowKey } from "@/lib/sdr-queue/shared-phone";
import { cooldownCutoff, getCooldownDisabledListIds, summarizePaused } from "@/lib/sdr-queue/cooldown";
import { statusConfigService } from "@/lib/services/StatusConfigService";
import { callbackCodesFromStatuses } from "@/lib/callbacks/pending";
import { callbackGate } from "@/lib/sdr-queue/callback-gate";
import { getSdrMissionScope } from "@/lib/sdr-today-missions";
import { COMPANY_PHONE_SQL, COMPANY_REVENUE_SQL, COMPANY_SIZE_SQL } from "@/lib/sdr-queue/company-sql";
import { applySmartOrder, qualifyQueueRows, smartQueueMode } from "@/lib/qualification/queue";
import type { QualificationView } from "@/lib/qualification/types";
import { otherPhones } from "@/lib/sdr-queue/phones";
import { compareQueueRows } from "@/lib/sdr-queue/queue-order";

// ============================================
// SDR QUEUE — the File d'actions loader, moved out of GET /api/sdr/action-queue
// unchanged so the parallel dialer reuses it. Original route notes:
// GET /api/sdr/action-queue
// Returns a list of queue items (same pool as /api/actions/next, but not filtered
// by contactability) for table view. Contacts/companies with no phone/email/LinkedIn
// for the mission's channel are still included (hasContactInfo: false) so SDRs can
// see and enrich them — unlike /api/actions/next, which stays strictly call-ready
// only for the single-lead auto-advance flow.
// Query: missionId?, listId?, search? (filter by name/company)
// Returns full eligible queue (no artificial limit).
// ============================================

function escapeIlikePattern(raw: string): string {
    return raw
        .replace(/\\/g, "\\\\")
        .replace(/%/g, "\\%")
        .replace(/_/g, "\\_");
}


// Headcount and revenue for the SDR filters (#118). Imports put them under free
// keys of customData (TAILLE, Effectif, CA, Chiffre d'affaires…), so the first
// matching key is read when the typed column is empty. Parsing into buckets
// happens in lib/sdr-queue/company-facets.ts. The SQL fragments are shared with
// the qualification loader (lib/sdr-queue/company-sql.ts).

export interface ActionQueueParams {
    sdrId: string;
    role: string;
    missionId?: string | null;
    listId?: string | null;
    channel?: string | null;
    search?: string | null;
    /** Organisation cap on attempts, passed to the qualification (dialer policy). */
    maxAttempts?: number | null;
    /** false: rows come without their explained qualification (the cockpit does not show it). The order is the same. */
    withQualification?: boolean;
}

/**
 * The File d'actions: every row an SDR may work on, with the queue's own
 * eligibility (mission scope, cooldown, exclusions, SKIP statuses) and its
 * explained qualification. Shared by GET /api/sdr/action-queue and the parallel
 * dialer, so the dialer can never pick a prospect the queue would not show.
 */
export async function loadActionQueue(params: ActionQueueParams) {
    const missionId = params.missionId ?? null;
    const listId = params.listId ?? null;
    const channelParam = params.channel?.toUpperCase();
    const VALID_CHANNELS = ["CALL", "EMAIL", "LINKEDIN"] as const;
    const isValidChannel = (value: string | undefined): value is (typeof VALID_CHANNELS)[number] =>
        !!value && VALID_CHANNELS.includes(value as (typeof VALID_CHANNELS)[number]);
    const channelFilter = isValidChannel(channelParam)
        ? `AND ('${channelParam}' = ANY(m.channels))`
        : "";
    const search = params.search?.trim() ?? "";
    const hasSearch = search.length > 0;
    // Phone search: compare digits only, ignoring the +33 / leading 0 prefix, so
    // "06 12 34 56 78", "+33612345678" and "612 345" all find the same prospect.
    const searchDigits = search.replace(/\D/g, "");
    const phoneNeedle = searchDigits.length >= 4
        ? (searchDigits.startsWith("33") && searchDigits.length > 9 ? searchDigits.slice(2) : searchDigits)
            .replace(/^0+/, "")
            .slice(-9)
        : "";
    const hasPhoneSearch = phoneNeedle.length >= 3;
    const cooldownDate = cooldownCutoff();
    const sdrId = params.sdrId;
    const isBooker = params.role === "BOOKER";
    const isSdr = params.role === "SDR";

    // SDRs are limited to missions in today's planning (ScheduleBlock), unless they hold the
    // « changer de mission sans planning » permission; never a client-supplied missionId outside it.
    let sdrTodayMissionIds: string[] = [];
    if (isSdr) {
        sdrTodayMissionIds = await getSdrMissionScope(sdrId);
        if (sdrTodayMissionIds.length === 0 || (missionId && !sdrTodayMissionIds.includes(missionId))) {
            return { items: [], paused: null };
        }
    }

    const missionFilter = missionId ? `AND m.id = '${missionId.replace(/'/g, "''")}'` : "";
    const listFilter = listId ? `AND l.id = '${listId.replace(/'/g, "''")}'` : "";
    const sdrTodayMissionFilter = isSdr
        ? `AND m.id IN (${sdrTodayMissionIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")})`
        : "";

    // A chosen mission skips the SDRAssignment join only for SDRs, already held to
    // their planning above. A business developer stays on missions assigned to them
    // even when the request names another one.
    const shouldBypassAssignmentGate = Boolean(missionId) && isSdr;

    // Anti-doublon (lib/ownership): a company owned by another SDR, being worked
    // by someone else right now, or HS / refus définitif in its mission is not in
    // this SDR's queue. Teammates still see it in search and history, read-only.
    const sdrLiteral = `'${sdrId.replace(/'/g, "''")}'`;
    const ownershipJoin = `LEFT JOIN "MissionCompany" mco ON mco."missionId" = m.id AND mco."companyId" = co.id`;
    const ownershipWhere = `AND (mco.id IS NULL OR (
                  mco.status NOT IN ('HORS_CIBLE', 'REFUS_DEFINITIF')
                  AND (mco."assignedSdrId" IS NULL OR mco."assignedSdrId" = ${sdrLiteral})
                  AND (mco."lockedById" IS NULL OR mco."lockedById" = ${sdrLiteral} OR mco."lockedUntil" < now())
              ))`;

    // Booker and mission-filtered requests: no SDRAssignment join
    const sdrAssignmentJoin = isBooker || shouldBypassAssignmentGate
        ? ""
        : `INNER JOIN "SDRAssignment" sa ON sa."missionId" = m.id`;
    const sdrAssignmentWhere = isBooker || shouldBypassAssignmentGate
        ? ""
        : `AND sa."sdrId" = $1`;

    const rawResult = await prisma.$queryRawUnsafe<
        Array<{
            contact_id: string | null;
            company_id: string;
            company_name: string;
            company_industry: string | null;
            company_website: string | null;
            company_country: string | null;
            company_size: string | null;
            company_revenue: string | null;
            company_phone: string | null;
            contact_first_name: string | null;
            contact_last_name: string | null;
            contact_title: string | null;
            contact_email: string | null;
            contact_phone: string | null;
            contact_additional_phones: unknown;
            company_additional_phones: unknown;
            contact_linkedin: string | null;
            contact_status: string;
            has_contact_info: boolean;
            list_id: string;
            campaign_id: string;
            mission_name: string;
            mission_channel: string;
            preferred_interlocuteur_id: string | null;
            secondary_commercial_ids: string[] | null;
            assigned_sdr_id: string | null;
            primary_contact_id: string | null;
            last_action_result: string | null;
            last_action_note: string | null;
            last_action_created: Date | null;
            last_action_callback_date: Date | null;
            last_action_sdr_id: string | null;
            last_action_sdr_name: string | null;
            last_action_scope?: 'CONTACT' | 'COMPANY' | null;
            company_last_action_result?: string | null;
            company_last_action_note?: string | null;
            company_last_action_created?: Date | null;
            company_last_action_sdr_id?: string | null;
            company_last_action_sdr_name?: string | null;
        }>
    >(
        `
        WITH sdr_contacts AS (
            -- One row per contact/company pair (even if multiple active campaigns exist)
            SELECT DISTINCT ON (c.id, co.id)
                c.id as contact_id,
                co.id as company_id,
                co.name as company_name,
                co.industry as company_industry,
                co.website as company_website,
                co.country as company_country,
                ${COMPANY_SIZE_SQL} as company_size,
                ${COMPANY_REVENUE_SQL} as company_revenue,
                ${COMPANY_PHONE_SQL} as company_phone,
                c."firstName" as contact_first_name,
                c."lastName" as contact_last_name,
                c.title as contact_title,
                c.email as contact_email,
                c.phone as contact_phone,
                c."additionalPhones" as contact_additional_phones,
                co."customData"->'additionalPhones' as company_additional_phones,
                c.linkedin as contact_linkedin,
                c.status::text as contact_status,
                (
                    ('CALL' = ANY(m.channels) AND (c.phone IS NOT NULL AND c.phone != '' OR ${COMPANY_PHONE_SQL} IS NOT NULL)) OR
                    ('EMAIL' = ANY(m.channels) AND c.email IS NOT NULL AND c.email != '') OR
                    ('LINKEDIN' = ANY(m.channels) AND c.linkedin IS NOT NULL AND c.linkedin != '')
                ) as has_contact_info,
                l.id as list_id,
                camp.id as campaign_id,
                m.name as mission_name,
                m.channel as mission_channel,
                -- "Base de donnees par commercial": the list's own commercial wins,
                -- the mission default is the fallback. Resolved here so the table
                -- view opens the booking drawer on the right calendar, exactly as
                -- /api/actions/next already does for the card view.
                COALESCE(l."commercialInterlocuteurId", m."defaultInterlocuteurId") as preferred_interlocuteur_id,
                CASE WHEN l."commercialInterlocuteurId" IS NOT NULL THEN l."secondaryCommercialIds" ELSE ARRAY[]::text[] END as secondary_commercial_ids,
                mco."assignedSdrId" as assigned_sdr_id,
                mco."primaryContactId" as primary_contact_id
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
            ${ownershipJoin}
            WHERE m."isActive" = true
              AND (l."isActive" IS NULL OR l."isActive" = true)
              AND (l."isArchived" IS NULL OR l."isArchived" = false)
              AND camp."isActive" = true
              -- "Ne plus contacter": the materialized stamp maintained by
              -- lib/exclusions/service.ts. Unlike a SKIP status, this survives
              -- a re-import and covers every list the rule reaches.
              AND c."excludedAt" IS NULL
              AND co."excludedAt" IS NULL
              ${ownershipWhere}
              ${sdrAssignmentWhere}
              ${missionFilter}
              ${sdrTodayMissionFilter}
              ${listFilter}
              ${channelFilter}
            ORDER BY c.id, co.id
        ),
        sdr_companies AS (
            -- One row per company that has NO contacts at all (nothing else could
            -- represent it) — shown regardless of whether the company itself has a
            -- phone, so SDRs can see and enrich it, not just call it.
            SELECT DISTINCT ON (co.id)
                NULL::text as contact_id,
                co.id as company_id,
                co.name as company_name,
                co.industry as company_industry,
                co.website as company_website,
                co.country as company_country,
                ${COMPANY_SIZE_SQL} as company_size,
                ${COMPANY_REVENUE_SQL} as company_revenue,
                ${COMPANY_PHONE_SQL} as company_phone,
                NULL::text as contact_first_name,
                NULL::text as contact_last_name,
                NULL::text as contact_title,
                NULL::text as contact_email,
                NULL::text as contact_phone,
                NULL::jsonb as contact_additional_phones,
                co."customData"->'additionalPhones' as company_additional_phones,
                NULL::text as contact_linkedin,
                'INCOMPLETE'::text as contact_status,
                ('CALL' = ANY(m.channels) AND ${COMPANY_PHONE_SQL} IS NOT NULL) as has_contact_info,
                l.id as list_id,
                camp.id as campaign_id,
                m.name as mission_name,
                m.channel as mission_channel,
                -- "Base de donnees par commercial": the list's own commercial wins,
                -- the mission default is the fallback. Resolved here so the table
                -- view opens the booking drawer on the right calendar, exactly as
                -- /api/actions/next already does for the card view.
                COALESCE(l."commercialInterlocuteurId", m."defaultInterlocuteurId") as preferred_interlocuteur_id,
                CASE WHEN l."commercialInterlocuteurId" IS NOT NULL THEN l."secondaryCommercialIds" ELSE ARRAY[]::text[] END as secondary_commercial_ids,
                mco."assignedSdrId" as assigned_sdr_id,
                mco."primaryContactId" as primary_contact_id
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
            ${ownershipJoin}
            WHERE m."isActive" = true
              AND (l."isActive" IS NULL OR l."isActive" = true)
              AND (l."isArchived" IS NULL OR l."isArchived" = false)
              AND camp."isActive" = true
              AND co."excludedAt" IS NULL
              ${ownershipWhere}
              ${sdrAssignmentWhere}
              AND NOT EXISTS (
                  SELECT 1 FROM "Contact" c2
                  WHERE c2."companyId" = co.id
              )
              ${missionFilter}
              ${sdrTodayMissionFilter}
              ${listFilter}
              ${channelFilter}
            ORDER BY co.id
        ),
        all_targets AS (
            SELECT * FROM sdr_contacts
            UNION ALL
            SELECT * FROM sdr_companies
        ),
        ${LAST_ACTION_CTES}
        SELECT * FROM targets_with_last_action
        WHERE 1=1
        ${hasSearch ? `
        AND (
            (contact_first_name IS NOT NULL AND contact_first_name ILIKE $${isBooker || shouldBypassAssignmentGate ? 2 : 3})
            OR (contact_last_name IS NOT NULL AND contact_last_name ILIKE $${isBooker || shouldBypassAssignmentGate ? 2 : 3})
            OR (company_name IS NOT NULL AND company_name ILIKE $${isBooker || shouldBypassAssignmentGate ? 2 : 3})
            ${hasPhoneSearch ? `
            OR regexp_replace(COALESCE(contact_phone, ''), '[^0-9]', '', 'g') LIKE $${isBooker || shouldBypassAssignmentGate ? 3 : 4}
            OR regexp_replace(COALESCE(company_phone, ''), '[^0-9]', '', 'g') LIKE $${isBooker || shouldBypassAssignmentGate ? 3 : 4}
            OR EXISTS (
                SELECT 1 FROM jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(contact_additional_phones) = 'array' THEN contact_additional_phones ELSE '[]'::jsonb END
                ) AS p(v)
                WHERE regexp_replace(p.v, '[^0-9]', '', 'g') LIKE $${isBooker || shouldBypassAssignmentGate ? 3 : 4}
            )
            OR EXISTS (
                SELECT 1 FROM jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(company_additional_phones) = 'array' THEN company_additional_phones ELSE '[]'::jsonb END
                ) AS p(v)
                WHERE regexp_replace(p.v, '[^0-9]', '', 'g') LIKE $${isBooker || shouldBypassAssignmentGate ? 3 : 4}
            )` : ""}
        )` : ""}
    `,
        ...(isBooker || shouldBypassAssignmentGate
            ? (hasSearch ? [cooldownDate, `%${escapeIlikePattern(search)}%`] : [cooldownDate])
            : (hasSearch ? [sdrId, cooldownDate, `%${escapeIlikePattern(search)}%`] : [sdrId, cooldownDate])
        ),
        ...(hasSearch && hasPhoneSearch ? [`%${phoneNeedle}%`] : [])
    );

    // Resolve config in parallel with result processing
    const configPromise = (async () => {
        let configMissionId = missionId ?? null;
        if (!configMissionId && listId) {
            const list = await prisma.list.findUnique({
                where: { id: listId },
                select: { missionId: true },
            });
            configMissionId = list?.missionId ?? null;
        }
        if (!configMissionId && rawResult.length > 0) {
            const camp = await prisma.campaign.findUnique({
                where: { id: rawResult[0].campaign_id },
                select: { missionId: true },
            });
            configMissionId = camp?.missionId ?? null;
        }
        return statusConfigService.getEffectiveStatusConfig(
            configMissionId ? { missionId: configMissionId } : {}
        );
    })();

    const [config, { contactIds: absentContactIds, companyIds: absentCompanyIds }, cooldownOffListIds, workedCompanyIds, emailOpens] = await Promise.all([
        configPromise,
        findAbsentRdvRecalls(rawResult),
        getCooldownDisabledListIds(rawResult.map((r) => r.list_id)),
        findWorkedCompanyIds(rawResult.map((r) => r.company_id)),
        findEmailOpenedRecalls(rawResult),
    ]);
    // Same callback codes as the Rappels page (stored enum values, triggersCallback only).
    const callbackResultCodes = callbackCodesFromStatuses(config.statuses);
    const now = new Date();

    const withPriority = rawResult.map((row) => {
        const isAbsentRdv = row.contact_id
            ? absentContactIds.has(row.contact_id)
            : absentCompanyIds.has(row.company_id);

        if (isAbsentRdv) {
            return { ...row, _priorityOrder: 0, _priorityLabel: "ABSENT_RDV", _openedAt: null as Date | null };
        }
        const { priorityOrder, priorityLabel } = statusConfigService.getPriorityForResult(row.last_action_result, config);
        // Opened our email since the last action: top of the queue (queue-order), unless the
        // last result closed the prospect (priority 999: refus, RDV pris, hors cible...).
        const open = row.contact_id ? emailOpens.get(row.contact_id) : undefined;
        if (open && priorityOrder < 999) {
            return { ...row, _priorityOrder: 0, _priorityLabel: "EMAIL_OPENED", _openedAt: open.openedAt as Date | null };
        }
        return { ...row, _priorityOrder: priorityOrder, _priorityLabel: priorityLabel, _openedAt: null as Date | null };
    });
    // Rows held back only by the 24 h pause: the empty state tells the SDR when they come back.
    const pausedRows: typeof withPriority = [];
    const filtered = withPriority.filter((r) => {
        if (r._priorityLabel === "ABSENT_RDV") return true;

        const isInCooldown = !cooldownOffListIds.has(r.list_id)
            && !!r.last_action_created && new Date(r.last_action_created).getTime() >= cooldownDate.getTime();
        // A company handed over to this SDR (anti-doublon transfer) brings its callbacks: they are theirs now.
        const ownsCompany = r.assigned_sdr_id === sdrId;
        const isOwnedCallback = !!r.last_action_result && callbackResultCodes.has(r.last_action_result) && (r.last_action_sdr_id === sdrId || ownsCompany);

        if (r._priorityOrder >= 999) return false;
        // A callback waits for its day, and for its author (or the company's owner) first.
        const gate = callbackGate(ownsCompany ? { ...r, last_action_sdr_id: sdrId } : r, sdrId, callbackResultCodes, now);
        if (gate === "owned_by_other") return false;
        // An email just opened beats both the callback date and the 24 h pause.
        if (r._priorityLabel === "EMAIL_OPENED") return true;
        if (gate === "scheduled") return false;
        if (!isInCooldown) return true;
        if (!isOwnedCallback) pausedRows.push(r);
        return isOwnedCallback;
    });
    // Never-called rows with a number first, then callbacks and retries, then rows without a number (queue-order.ts).
    const sorted = filtered.sort(compareQueueRows);
    // Explained qualification (lib/qualification). In "shadow" (default) it is only attached to each
    // row; SMART_QUEUE=on also orders by it. A failure here falls back to the legacy order above.
    const withQualification = params.withQualification !== false;
    const smartOrder = smartQueueMode() === "on";
    const [qualifications, sharedPhoneCalls] = await Promise.all([
        withQualification || smartOrder
            ? qualifyQueueRows(sorted, { config, maxAttempts: params.maxAttempts ?? null })
            : new Map<(typeof sorted)[number], QualificationView>(),
        findSharedPhoneCalls(sorted.map((row) => ({
            contactId: row.contact_id,
            companyId: row.company_id,
            phone: row.contact_phone || row.company_phone,
        }))),
    ]);
    const result = smartOrder ? applySmartOrder(sorted, qualifications) : sorted;

    const items = result.map((row) => ({
        contactId: row.contact_id,
        companyId: row.company_id,
        hasCompanyHistory: workedCompanyIds.has(row.company_id),
        isPrimaryContact: !!row.contact_id && row.contact_id === row.primary_contact_id,
        ownedByMe: row.assigned_sdr_id === sdrId,
        contact: row.contact_id
            ? {
                id: row.contact_id,
                firstName: row.contact_first_name,
                lastName: row.contact_last_name,
                title: row.contact_title,
                email: row.contact_email,
                phone: row.contact_phone,
                additionalPhones: otherPhones(row.contact_additional_phones, row.contact_phone),
                linkedin: row.contact_linkedin,
                status: row.contact_status,
            }
            : null,
        company: {
            id: row.company_id,
            name: row.company_name,
            industry: row.company_industry,
            website: row.company_website,
            country: row.company_country,
            size: row.company_size,
            revenue: row.company_revenue,
            phone: row.company_phone || null,
            additionalPhones: otherPhones(row.company_additional_phones, row.company_phone),
        },
        campaignId: row.campaign_id,
        channel: row.mission_channel,
        missionName: row.mission_name,
        preferredInterlocuteurId: row.preferred_interlocuteur_id,
        preferredInterlocuteurIds: Array.from(new Set(
            [row.preferred_interlocuteur_id, ...(row.secondary_commercial_ids ?? [])].filter((id): id is string => !!id)
        )),
        lastAction: row.last_action_result
            ? {
                result: row.last_action_result,
                note: row.last_action_note,
                createdAt: row.last_action_created?.toISOString(),
                callbackDate: row.last_action_callback_date?.toISOString(),
                scope: row.last_action_scope ?? (row.contact_id ? "CONTACT" : "COMPANY"),
            }
            : null,
        lastActionBy: row.last_action_sdr_id
            ? { id: row.last_action_sdr_id, name: row.last_action_sdr_name || null }
            : null,
        companyLastAction: row.company_last_action_result
            ? {
                result: row.company_last_action_result,
                note: row.company_last_action_note,
                createdAt: row.company_last_action_created?.toISOString(),
                sdrId: row.company_last_action_sdr_id,
                sdrName: row.company_last_action_sdr_name || null,
            }
            : null,
        sharedPhoneCall: sharedPhoneCalls.get(sharedPhoneRowKey(row.contact_id, row.company_id)) ?? null,
        priority: row._priorityLabel,
        emailOpen: (() => {
            const open = row.contact_id && row._priorityLabel === "EMAIL_OPENED" ? emailOpens.get(row.contact_id) : undefined;
            return open
                ? { openedAt: open.openedAt.toISOString(), opens: open.opens, clicked: open.clicked, subject: open.subject }
                : null;
        })(),
        hasContactInfo: row.has_contact_info,
        qualification: withQualification ? qualifications.get(row) ?? null : null,
    }));

    return { items, paused: summarizePaused(pausedRows) };
}

export type ActionQueueItem = Awaited<ReturnType<typeof loadActionQueue>>["items"][number];
