import { after } from 'next/server';
import { actionService } from '@/lib/services/ActionService';
import { resolveLoggableStatus } from '@/lib/services/StatusConfigService';
import { createExclusionFromRow } from '@/lib/exclusions/service';
import { prisma } from '@/lib/prisma';
import { enqueueActionCallEnrichment } from '@/lib/call-enrichment/scheduler';
import { linkCallToAction } from '@/lib/telephony/service';
import { fillRdvFicheIfEmpty } from '@/lib/call-enrichment/rdv-fiche';
import { z } from 'zod';
import { ActionValidationError } from '@/lib/actions/action-result';
import { OwnershipError, applyResult, guardResult, ownershipDb, presentOwnership, type OwnershipView, type Target } from '@/lib/ownership/service';
import { REDIRECT_RESULT } from '@/lib/ownership/status';

// ============================================
// RECORD ACTION — the rules of POST /api/actions, shared with POST /api/actions/bulk
// so a row disqualified in bulk goes through exactly the same checks and side effects.
// Must run inside a request: the enrichment is scheduled with after().
// ============================================

export const createActionSchema = z.object({
    contactId: z.string().min(1, 'Contact requis').optional(),
    companyId: z.string().min(1, 'Company requis').optional(),
    campaignId: z.string().min(1, 'Campagne requise'),
    channel: z.enum(['CALL', 'EMAIL', 'LINKEDIN']),
    result: z.string().min(1, 'Résultat requis'),
    note: z.string().max(500, 'Note trop longue (max 500 caractères)').optional(),
    callbackDate: z.union([z.string(), z.date()]).optional().transform((s) => (s ? (typeof s === 'string' ? new Date(s) : s) : undefined)),
    duration: z.number().positive().max(7200, 'Durée invalide').optional(),
    meetingType: z.enum(['VISIO', 'PHYSIQUE', 'TELEPHONIQUE']).optional(),
    meetingCategory: z.enum(['EXPLORATOIRE', 'BESOIN']).optional(),
    meetingAddress: z.string().max(500).optional(),
    meetingJoinUrl: z.string().url('Lien de rejoindre invalide').max(2000).optional(),
    meetingPhone: z.string().max(50).optional(),
    /** Integrated-phone call this outcome qualifies (« Mes appels » → Sans statut). */
    telephonyCallId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
    /**
     * Anti-doublon: the company version the fiche was opened with (claim
     * answer). A newer change made by someone else refuses the save, so an old
     * tab cannot overwrite a fresher status.
     */
    companyVersion: z.number().int().nonnegative().optional(),
    /** « Orienté vers un autre interlocuteur »: the contact named (existing or just added), or still to be found. */
    redirect: z.union([
        z.object({ contactId: z.string().min(1) }),
        z.object({ toIdentify: z.literal(true) }),
    ]).optional(),
    /**
     * Optional "ne plus contacter" carried by the same call, so an SDR closing a
     * refusal does it in one gesture instead of a second trip through a manager.
     * The scope id is resolved server-side from the campaign — never sent — so a
     * crafted payload cannot exclude a prospect for another client.
     */
    exclusion: z.object({
        target: z.enum(['COMPANY', 'CONTACT']),
        scope: z.enum(['CLIENT', 'MISSION']),
        reason: z.string().trim().min(3, 'Motif requis').max(500, 'Motif trop long'),
        duration: z.enum(['permanent', '3m', '6m', '12m']).default('permanent'),
    }).optional(),
}).refine(data => data.contactId || data.companyId, {
    message: 'Contact ou Company requis',
    path: ['contactId'],
}).refine(
    (data) => {
        if (data.result !== 'MEETING_BOOKED' || !data.meetingType) return true;
        // VISIO/PHYSIQUE: link and address are optional (e.g. manager-created RDV)
        return true;
    },
    {
        message: 'VISIO requiert un lien de rejoindre ; PHYSIQUE requiert une adresse.',
        path: ['meetingType'],
    }
);

export type CreateActionPayload = z.infer<typeof createActionSchema>;

export type RecordActionResult =
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the service returns an untyped action
    | { ok: true; action: any }
    /** A client error (400, or 409/403 refused by the anti-doublon rules): nothing was stored. */
    | { ok: false; error: string; status?: number; ownership?: OwnershipView | null };

export async function recordAction(
    actor: { id: string; role: string },
    data: CreateActionPayload,
): Promise<RecordActionResult> {
    // One of the ten statuses (lib/statuses/catalog.ts). A code they replaced,
    // sent by a page still open on the previous version, becomes the new one.
    const statusDef = resolveLoggableStatus(data.result);
    if (!statusDef) return { ok: false, error: "Ce statut n'existe plus. Rechargez la page et choisissez-en un autre." };
    data.result = statusDef.code;
    if (statusDef.requiresNote && !data.note?.trim()) {
        return { ok: false, error: 'Une note est requise pour ce statut' };
    }
    if (data.result === REDIRECT_RESULT && !data.redirect) {
        return { ok: false, error: "Indiquez vers qui l'appel a été orienté : un contact existant, un nouveau contact, ou à identifier." };
    }

    // Anti-doublon (lib/ownership), checked on the server whatever the screen
    // showed: not an HS company, not one another SDR owns or is working right
    // now, not a fiche older than someone else's change, and still on the
    // mission. The first SDR to qualify a free company takes it.
    let target: Target | null = null;
    try {
        target = await guardResult(ownershipDb, actor, {
            companyId: data.companyId,
            contactId: data.contactId,
            result: data.result,
            expectedVersion: data.companyVersion ?? null,
        });
    } catch (err) {
        if (!(err instanceof OwnershipError)) throw err;
        if (err.reason !== 'unknown_company') {
            return {
                ok: false,
                error: err.message,
                status: err.reason === 'not_on_mission' ? 403 : 409,
                ownership: err.state ? presentOwnership(err.state, actor.id) : null,
            };
        }
    }

    let primaryContactId: string | null = null;
    if (data.result === REDIRECT_RESULT && data.redirect && 'contactId' in data.redirect) {
        const named = target
            ? await prisma.contact.findFirst({ where: { id: data.redirect.contactId, companyId: target.companyId }, select: { id: true } })
            : null;
        if (!named) return { ok: false, error: "Le contact indiqué n'appartient pas à cette entreprise." };
        if (named.id === data.contactId) return { ok: false, error: 'Choisissez un autre interlocuteur que la personne appelée.' };
        primaryContactId = named.id;
    }
    if (data.result === REDIRECT_RESULT && data.redirect && 'toIdentify' in data.redirect) {
        data.note = ['Interlocuteur à identifier.', data.note?.trim()].filter(Boolean).join(' ');
    }

    // Use service layer with transaction. A configured status that cannot be
    // mapped to the ActionResult enum is a client error, not a server crash.
    let action: any;
    try {
        action = await actionService.createAction({
            contactId: data.contactId,
            companyId: data.companyId,
            sdrId: actor.id,
            campaignId: data.campaignId,
            channel: data.channel,
            result: data.result,
            note: data.note,
            callbackDate: data.callbackDate,
            duration: data.duration,
            meetingType: data.meetingType,
            meetingCategory: data.meetingCategory,
            meetingAddress: data.meetingAddress,
            meetingJoinUrl: data.meetingJoinUrl,
            meetingPhone: data.meetingPhone,
        }, statusDef);
    } catch (error) {
        if (error instanceof ActionValidationError) {
            return { ok: false, error: error.message };
        }
        throw error;
    }

    // The company's status in the mission (HS wins), its main contact, the lock released.
    // The action is already stored: a failure here is logged, never lost by the SDR.
    let ownership: OwnershipView | null = null;
    if (target) {
        try {
            const applied = await applyResult(ownershipDb, actor, target, {
                result: String(action.result ?? data.result),
                callbackDate: action.callbackDate ?? null,
                primaryContactId,
                actionId: action.id,
            });
            ownership = presentOwnership(applied.row, actor.id);
        } catch (err) {
            console.error('Anti-doublon update after action failed:', err);
        }
    }

    // A re-booked absence reuses the first RDV's Action: its recording and
    // fiche are that RDV's history, not this call's.
    if (data.channel === 'CALL' && !action.rebookedAbsent) {
        // A call placed from the in-app softphone already carries its duration and
        // recording: attach it instead of searching Allo for a matching call.
        let viaSoftphone = false;
        try {
            viaSoftphone = Boolean(await linkCallToAction({
                id: action.id,
                sdrId: actor.id,
                callId: data.telephonyCallId,
                contactId: data.contactId,
                companyId: data.companyId,
            }));
        } catch (err) {
            console.error('Linking softphone call to action failed:', err);
        }
        if (!viaSoftphone) after(() => enqueueActionCallEnrichment(action.id));
        // An RDV qualified on a softphone call gets its fiche from the conversation.
        else after(() => fillRdvFicheIfEmpty(action.id).then(() => undefined));
    }

    // The exclusion is applied after the action is safely stored: a failure here
    // must not lose the SDR's call outcome. It is reported back so the drawer can
    // say what actually happened instead of assuming success.
    let exclusion: { id: string; label: string; appliedCompanies: number; appliedContacts: number } | null = null;
    let exclusionError: string | null = null;

    if (data.exclusion) {
        try {
            const campaign = await prisma.campaign.findUnique({
                where: { id: data.campaignId },
                select: { missionId: true, mission: { select: { clientId: true } } },
            });
            if (!campaign) throw new Error('Campagne introuvable');

            const scopeId = data.exclusion.scope === 'MISSION'
                ? campaign.missionId
                : campaign.mission.clientId;

            const rule = await createExclusionFromRow({
                target: data.exclusion.target,
                scope: data.exclusion.scope,
                scopeId,
                companyId: data.companyId ?? null,
                contactId: data.contactId ?? null,
                reason: data.exclusion.reason,
                duration: data.exclusion.duration,
                source: actor.role === 'MANAGER' ? 'MANAGER' : 'SDR_ACTION',
                actorId: actor.id,
            });

            exclusion = {
                id: rule.id,
                label: rule.label,
                appliedCompanies: rule.appliedCompanies,
                appliedContacts: rule.appliedContacts,
            };
        } catch (err) {
            console.error('Exclusion from action failed:', err);
            exclusionError = err instanceof Error ? err.message : 'Exclusion impossible';
        }
    }

    return { ok: true, action: { ...action, exclusion, exclusionError, ownership } };
}
