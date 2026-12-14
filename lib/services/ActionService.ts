import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { resolveActionResult } from '@/lib/actions/action-result';
import { parseDateFromNote, defaultCallbackDate } from '@/lib/utils/parseDateFromNote';
import { withScheduledText } from '@/lib/callbacks/note';
import { DEFAULT_CALLBACK_CODES } from '@/lib/callbacks/codes';
import { statusLabel } from '@/lib/statuses/catalog';
import { createClientPortalNotification, sendNewRdvEmailNotification, createNotification } from '@/lib/notifications';
import { canEmailClientAboutMeeting, meetingEmailSkippedReason } from '@/lib/meetings/clientEmailGate';
import { rebookAbsentRdvInPlace } from '@/lib/meetings/absentRebook';
import { retireAbsenceIfCapped } from '@/lib/meetings/absentAttempts';
import { mergeIntoSameRdv } from '@/lib/meetings/sameRdv';
import { after } from 'next/server';
import type { EffectiveStatusDefinition } from './StatusConfigService';

// ============================================
// ACTION SERVICE
// ============================================
// Centralized business logic for actions
// Replaces scattered logic in API routes
// ============================================

export interface CreateActionInput {
    contactId?: string;
    companyId?: string;
    sdrId: string;
    campaignId: string;
    channel: 'CALL' | 'EMAIL' | 'LINKEDIN';
    result: string;
    note?: string;
    /** When result triggers callback: set from calendar UI; if not provided, parsed from note. */
    callbackDate?: Date;
    duration?: number;
    meetingType?: string;
    meetingCategory?: string;
    meetingAddress?: string;
    meetingJoinUrl?: string;
    meetingPhone?: string;
    /** Imports: never fold into a RDV saved minutes before (a file may hold several RDVs of one company). */
    allowSameRdv?: boolean;
}

export interface ActionWithRelations {
 id: string;
 contact: {
 id: string;
 firstName?: string | null;
 lastName?: string | null;
 company: {
 id: string;
 name: string;
 };
 };
 result: string;
 createdAt: Date;
}

/**
 * Auto-detect meeting category from note text.
 * "BESOIN" = concrete project/need, "EXPLORATOIRE" = discovery/information.
 */
export function detectMeetingCategoryFromNote(note: string | null | undefined): string | null {
    if (!note) return null;
    const lower = note.toLowerCase();
    const besoinKw = [
        "besoin", "projet", "budget", "cahier des charges", "appel d'offre",
        "devis", "proposition", "lancement", "deadline", "urgent",
        "décision", "achat", "investir", "investissement", "signer",
        "go", "valider", "validation", "contractualiser", "déployer",
    ];
    const exploKw = [
        "exploratoire", "découverte", "premier contact", "prise de contact",
        "veille", "information", "se renseigner", "benchmark", "curieux",
        "pas de besoin", "pas de projet", "aucun projet", "à voir", "réflexion",
        "échange", "introduction", "présentation", "demo", "démo",
    ];
    let bScore = 0, eScore = 0;
    for (const kw of besoinKw) if (lower.includes(kw)) bScore++;
    for (const kw of exploKw) if (lower.includes(kw)) eScore++;
    if (bScore > eScore) return "BESOIN";
    if (eScore > bScore) return "EXPLORATOIRE";
    if (bScore > 0) return "BESOIN";
    return null;
}

/** Actions belonging to one list: logged on its companies or on their contacts. */
function listScopeWhere(listId: string): Prisma.ActionWhereInput {
    return {
        OR: [
            { company: { listId } },
            { contact: { company: { listId } } },
        ],
    };
}

export interface ActionFilters {
    sdrId?: string;
    missionId?: string;
    result?: string;
    from?: Date;
    to?: Date;
    contactId?: string;
    companyId?: string;
    /** With companyId: also take the company's twins (see getTwinCompanyIds), so
     * an SDR working one copy of a company sees the calls made on the others. */
    includeTwins?: boolean;
    /** Only actions on this list's companies or on their contacts. */
    listId?: string;
    page?: number;
    limit?: number;
}

export class ActionService {
 // ============================================
 // CREATE ACTION WITH TRANSACTION
 // ============================================
 async createAction(
 input: CreateActionInput,
 statusDef?: EffectiveStatusDefinition | null
 ): Promise<any> {
        // IMPORTANT: Action.result must always be a valid ActionResult enum code.
        // statusDef.resultCategoryCode is for reporting grouping (ResultCategory),
        // and may contain values like "OTHER" that are not ActionResult values.
        const resolvedResult = resolveActionResult(input.result, statusDef);
        // Same rule as the Rappels page: flagged, or a default callback code (RELANCE,
        // RAPPEL…) — otherwise a RELANCE without the flag lands there undated.
        const triggersCallback = statusDef?.triggersCallback === true
            || (DEFAULT_CALLBACK_CODES as readonly string[]).includes(resolvedResult);
 const triggersOpportunity = statusDef?.triggersOpportunity ??
 (resolvedResult === 'MEETING_BOOKED' || resolvedResult === 'INTERESTED');

        // A prospect reported absent and booked again: the absent RDV is moved
        // to the new slot instead of a second RDV being created (see absentRebook.ts).
        if (resolvedResult === 'MEETING_BOOKED' && input.callbackDate) {
            const rebooked = await rebookAbsentRdvInPlace({
                contactId: input.contactId,
                companyId: input.companyId,
                campaignId: input.campaignId,
                newCallbackDate: input.callbackDate,
                note: input.note,
                meetingType: input.meetingType,
                meetingCategory: input.meetingCategory,
                meetingAddress: input.meetingAddress,
                meetingJoinUrl: input.meetingJoinUrl,
                meetingPhone: input.meetingPhone,
                actorId: input.sdrId,
            });
            if (rebooked) {
                const record = await prisma.action.findUnique({
                    where: { id: rebooked.actionId },
                    include: { contact: { include: { company: true } }, company: true },
                });
                return { ...record, rebookedAbsent: true } as any;
            }
        }

        // The same RDV saved again (calendar, then « RDV pris »; or a second save): one row, updated.
        if (resolvedResult === 'MEETING_BOOKED' && !input.allowSameRdv) {
            const sameId = await mergeIntoSameRdv({
                sdrId: input.sdrId,
                campaignId: input.campaignId,
                contactId: input.contactId,
                companyId: input.companyId,
                note: input.note,
                callbackDate: input.callbackDate,
                meetingType: input.meetingType,
                meetingCategory: input.meetingCategory,
                meetingAddress: input.meetingAddress,
                meetingJoinUrl: input.meetingJoinUrl,
                meetingPhone: input.meetingPhone,
            });
            if (sameId) {
                const record = await prisma.action.findUnique({
                    where: { id: sameId },
                    include: { contact: { include: { company: true } }, company: true },
                });
                return { ...record, mergedIntoExisting: true } as any;
            }
        }

 // Use transaction to ensure atomicity
 const actionRecord = await prisma.$transaction(async (tx) => {
 // Validate that either contactId or companyId is provided
 if (!input.contactId && !input.companyId) {
 throw new Error('Either contactId or companyId must be provided');
 }

            // Callback date: from calendar (callbackDate) or parsed from note
            let callbackDate: Date | null = null;
            let noteToStore = input.note;
            if (triggersCallback) {
                if (input.callbackDate) {
                    callbackDate = input.callbackDate;
                    // Keep note in sync with calendar so note and callbackDate don't diverge
                    // Europe/Paris: the server runs on UTC, the SDR and the prospect do not.
                    noteToStore = withScheduledText(input.note, callbackDate);
                } else {
                    // No date picked: read it from the note, else the next working day
                    // at 09:00 — an undated callback is never urgent and gets lost.
                    const parsed = parseDateFromNote(input.note);
                    callbackDate = parsed ?? defaultCallbackDate();
                    if (!parsed) noteToStore = withScheduledText(input.note, callbackDate, true);
                }
            } else if (input.callbackDate) {
                // For non-callback results (e.g. MEETING_BOOKED), store the provided date directement
                callbackDate = input.callbackDate;
            }

            // Auto-generate note label if none provided
            if (!noteToStore?.trim()) {
                const resultLabels: Record<string, string> = {
                    NO_RESPONSE: 'Pas de réponse',
                    BAD_CONTACT: 'Mauvais interlocuteur — pas la bonne personne',
                    BARRAGE_STANDARD: 'Barrage standard ou secrétaire',
                    NUMERO_KO: 'Numéro invalide / hors service',
                    INTERESTED: 'Contact intéressé',
                    CALLBACK_REQUESTED: 'Rappel demandé',
                    MEETING_BOOKED: 'Rendez-vous planifié',
                    MEETING_CANCELLED: 'Rendez-vous annulé',
                    INVALIDE: 'Lead invalide',
                    DISQUALIFIED: 'Contact disqualifié',
                    ENVOIE_MAIL: 'Email à envoyer',
                    MAIL_ENVOYE: 'Email envoyé',
                    CONNECTION_SENT: 'Demande de connexion envoyée',
                    MESSAGE_SENT: 'Message envoyé',
                    REPLIED: 'Réponse reçue',
                    NOT_INTERESTED: 'Pas intéressé',
                };
                noteToStore = resultLabels[resolvedResult] ?? statusLabel(resolvedResult);
            }

            // 1. Create the action — prefer explicit category, fallback to auto-detection from note
            const autoCategory = (resolvedResult === 'MEETING_BOOKED')
                ? (input.meetingCategory || detectMeetingCategoryFromNote(noteToStore || input.note))
                : null;

            // Resolve companyId from contact if not explicitly provided
            let resolvedCompanyId = input.companyId || null;
            if (!resolvedCompanyId && input.contactId) {
                const contact = await tx.contact.findUnique({
                    where: { id: input.contactId },
                    select: { companyId: true },
                });
                if (contact?.companyId) {
                    resolvedCompanyId = contact.companyId;
                }
            }

            const action = await tx.action.create({
                data: {
                    contactId: input.contactId || null,
                    companyId: resolvedCompanyId,
                    sdrId: input.sdrId,
                    campaignId: input.campaignId,
                    channel: input.channel,
                    result: resolvedResult,
                    note: noteToStore,
                    callbackDate: callbackDate,
                    duration: input.duration,
                    meetingType: input.meetingType,
                    meetingCategory: autoCategory,
                    meetingAddress: input.meetingAddress,
                    meetingJoinUrl: input.meetingJoinUrl,
                    meetingPhone: input.meetingPhone,
                },
                include: {
                    contact: input.contactId ? {
                        include: { company: true },
                    } : undefined,
                    company: input.companyId ? true : undefined,
                },
            });

 // 2. Auto-create opportunity for positive outcomes (only for contacts)
 if (input.contactId && triggersOpportunity && input.note?.trim()) {
 const existing = await tx.opportunity.findFirst({
 where: { contactId: input.contactId },
 });
 if (!existing) {
 await this.createOpportunityFromAction(tx, action, input.note!);
 }
 }

            // 3. Data-cleaning side-effects (contacts only)
            if (input.contactId) {
                await this.applyResultSideEffects(tx, input.contactId, resolvedResult, input.note);
            }

 return action;
 });

        // An absent prospect is called back 5 times at most, then retired as
        // hors scope (see absentAttempts.ts). Never blocks the call being logged.
        if (actionRecord.result !== 'MEETING_BOOKED' && actionRecord.channel === 'CALL') {
            const retire = () => retireAbsenceIfCapped({
                contactId: actionRecord.contactId,
                companyId: actionRecord.companyId,
                campaignId: actionRecord.campaignId,
            }).then(() => undefined, (err) => console.error('retireAbsenceIfCapped failed:', err));
            // after() keeps the work alive past the response on serverless; outside
            // a request (scripts, workers) it throws, so run it inline there.
            try { after(retire); } catch { await retire(); }
        }

        // 4. Notify client portal (outside transaction)
        if (actionRecord.result === 'MEETING_BOOKED' || actionRecord.result === 'INTERESTED') {
            const campaign = await prisma.campaign.findUnique({
                where: { id: actionRecord.campaignId },
                select: { mission: { select: { clientId: true, name: true } } },
            });
            const clientId = campaign?.mission?.clientId;
            if (clientId) {
                if (actionRecord.result === 'MEETING_BOOKED') {
                    await createClientPortalNotification(clientId, {
                        title: 'Nouveau RDV réservé',
                        message: 'Un nouveau rendez-vous a été réservé pour une de vos missions.',
                        type: 'success',
                        link: '/client/portal/meetings',
                    });

                    const contactData = (actionRecord as any).contact as {
                        firstName?: string | null;
                        lastName?: string | null;
                        company?: { name?: string | null } | null;
                    } | null | undefined;

                    const anyRecord = actionRecord as any;
                    // A freshly booked RDV is PENDING: no automatic mail to the
                    // client yet. It goes out when the RDV is confirmed — from
                    // /manager/rdv, or by the 24h auto-confirm — which is where
                    // the send now lives.
                    if (canEmailClientAboutMeeting(anyRecord.confirmationStatus)) {
                        void sendNewRdvEmailNotification(clientId, {
                            contactFirstName: contactData?.firstName,
                            contactLastName: contactData?.lastName,
                            companyName: contactData?.company?.name,
                            missionName: campaign?.mission?.name,
                            scheduledAt: anyRecord.callbackDate ?? undefined,
                            meetingChannel: anyRecord.channel ?? "CALL",
                            meetingType: anyRecord.meetingType ?? undefined,
                            meetingJoinUrl: anyRecord.meetingJoinUrl ?? undefined,
                            meetingAddress: anyRecord.meetingAddress ?? undefined,
                            meetingPhone: anyRecord.meetingPhone ?? undefined,
                            interlocuteurId: anyRecord.interlocuteurId ?? undefined,
                        });
                    } else {
                        console.info(meetingEmailSkippedReason(actionRecord.id, anyRecord.confirmationStatus));
                    }
                } else {
                    await createClientPortalNotification(clientId, {
                        title: 'Nouvelle opportunité',
                        message: 'Un nouveau contact qualifié est disponible sur votre tableau de bord.',
                        type: 'info',
                        link: '/client/portal',
                    });
                }
            }
        }

        // 5. Auto-create reminder notification 24h before RDV for the SDR
        if (actionRecord.result === 'MEETING_BOOKED' && (actionRecord as any).callbackDate) {
            const rdvDate = new Date((actionRecord as any).callbackDate);
            const reminderDate = new Date(rdvDate.getTime() - 24 * 60 * 60 * 1000);
            const now = new Date();

            if (reminderDate > now) {
                const contactData = (actionRecord as any).contact as {
                    firstName?: string | null;
                    lastName?: string | null;
                    company?: { name?: string | null } | null;
                } | null | undefined;
                const contactName = [contactData?.firstName, contactData?.lastName].filter(Boolean).join(' ') || 'le prospect';
                const companyName = contactData?.company?.name;
                const dateStr = rdvDate.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

                void createNotification({
                    userId: input.sdrId,
                    title: 'Confirmer le RDV',
                    message: `Pensez à confirmer le RDV du ${dateStr} avec ${contactName}${companyName ? ` (${companyName})` : ''}`,
                    type: 'info',
                    link: '/manager/rdv',
                });
            }
        }

        return actionRecord as any;
    }

 // ============================================
 // OPPORTUNITY CREATION LOGIC
 // ============================================
 private shouldCreateOpportunity(result: string, note?: string): boolean {
 return (result === 'MEETING_BOOKED' || result === 'INTERESTED') && !!note;
 }

 private async createOpportunityFromAction(
 tx: Prisma.TransactionClient,
 action: any,
 note: string
 ): Promise<void> {
 // Check if opportunity already exists
 const existing = await tx.opportunity.findFirst({
 where: { contactId: action.contactId },
 });

 if (existing) return; // Don't create duplicate

 await tx.opportunity.create({
 data: {
 contactId: action.contactId,
 companyId: action.contact.companyId,
 needSummary: note,
 urgency: action.result === 'MEETING_BOOKED' ? 'SHORT' : 'MEDIUM',
 },
 });
 }

    // ============================================
    // BAD CONTACT / DATA CLEANING HANDLERS
    // ============================================

    /**
     * Data-cleaning side-effects for a (re)qualified action result.
     * Shared by createAction and PATCH /api/actions/[id] so editing an
     * existing action's result behaves the same as recording a new one.
     */
    async applyResultSideEffects(
        tx: Prisma.TransactionClient,
        contactId: string,
        resolvedResult: string,
        note?: string | null
    ): Promise<void> {
        if (resolvedResult === 'BAD_CONTACT') {
            await this.handleBadContact(tx, contactId, note ?? undefined);
        } else if (resolvedResult === 'NUMERO_KO' || resolvedResult === 'FAUX_NUMERO') {
            // Confirmed bad phone: clear it so the contact drops out of CALL queues
            await this.handleDeadPhone(tx, contactId);
        } else if (resolvedResult === 'DISQUALIFIED' || resolvedResult === 'HORS_CIBLE') {
            // Hard disqualification: downgrade completeness so reporting is accurate
            await tx.contact.update({
                where: { id: contactId },
                data: { status: 'INCOMPLETE' },
            });
            await this.propagateCompanyStatus(tx, contactId);
        }
    }

    private async handleBadContact(
        tx: Prisma.TransactionClient,
        contactId: string,
        note: string | undefined
    ): Promise<void> {
        const lower = (note ?? '').toLowerCase();
        // Person left the company or is otherwise unreachable
        const leftKeywords = [
            'quitté', 'a quitté', 'parti', 'n\'est plus', 'ne travaille plus',
            'plus dans', 'n est plus', 'retraite', 'décédé', 'licencié',
            'left', 'no longer', 'not there', 'wrong person', 'departed',
        ];
        if (leftKeywords.some((kw) => lower.includes(kw))) {
            await tx.contact.update({
                where: { id: contactId },
                data: { status: 'INCOMPLETE' },
            });
            await this.propagateCompanyStatus(tx, contactId);
        }
    }

    private async handleDeadPhone(
        tx: Prisma.TransactionClient,
        contactId: string
    ): Promise<void> {
        // Clear the confirmed-dead phone number so the contact exits CALL queues
        const contact = await tx.contact.findUnique({
            where: { id: contactId },
            select: { phone: true, email: true, linkedin: true, firstName: true, lastName: true, title: true },
        });
        if (!contact || !contact.phone) return;

        await tx.contact.update({
            where: { id: contactId },
            data: {
                phone: null,
                // Re-score without the dead phone
                status: this.computeStatusInline({
                    firstName: contact.firstName,
                    lastName: contact.lastName,
                    title: contact.title,
                    email: contact.email,
                    phone: null,
                    linkedin: contact.linkedin,
                }),
            },
        });
        await this.propagateCompanyStatus(tx, contactId);
    }

    private computeStatusInline(c: {
        firstName?: string | null; lastName?: string | null; title?: string | null;
        email?: string | null; phone?: string | null; linkedin?: string | null;
    }): 'INCOMPLETE' | 'PARTIAL' | 'ACTIONABLE' {
        const hasName = !!(c.firstName || c.lastName);
        const channels = [c.phone, c.email, c.linkedin].filter(Boolean);
        const hasChannel = channels.length > 0;
        if (hasName && (channels.length >= 2 || (!!c.title && hasChannel))) return 'ACTIONABLE';
        if (hasName || hasChannel) return 'PARTIAL';
        return 'INCOMPLETE';
    }

    private async propagateCompanyStatus(
        tx: Prisma.TransactionClient,
        contactId: string
    ): Promise<void> {
        const contact = await tx.contact.findUnique({
            where: { id: contactId },
            select: { companyId: true },
        });
        if (!contact) return;

        const siblings = await tx.contact.findMany({
            where: { companyId: contact.companyId },
            select: { status: true },
        });
        let companyStatus: 'INCOMPLETE' | 'PARTIAL' | 'ACTIONABLE' = 'INCOMPLETE';
        if (siblings.some((s) => s.status === 'ACTIONABLE')) companyStatus = 'ACTIONABLE';
        else if (siblings.some((s) => s.status === 'PARTIAL')) companyStatus = 'PARTIAL';

        await tx.company.update({
            where: { id: contact.companyId },
            data: { status: companyStatus },
        });
    }

 // ============================================
 // TEAM LEAD HELPERS
 // ============================================
 async isTeamLeadForMission(userId: string, missionId: string): Promise<boolean> {
 const mission = await prisma.mission.findUnique({
 where: { id: missionId },
 select: { teamLeadSdrId: true },
 });
 return mission?.teamLeadSdrId === userId;
 }

 // ============================================
 // GET ACTIONS WITH FILTERS
 // ============================================
 async getActions(filters: ActionFilters) {
 const { page = 1, limit = 20, includeTwins = false } = filters;
 const skip = (page - 1) * limit;
 const whereClause = await this.actionsWhere(filters);

 const [actions, total] = await Promise.all([
 prisma.action.findMany({
 where: whereClause,
 include: {
 // Twin entries come from other lists: name the list so the SDR can tell.
 company: includeTwins ? { include: { list: { select: { id: true, name: true } } } } : true,
 contact: {
 include: { company: includeTwins ? { include: { list: { select: { id: true, name: true } } } } : true },
 },
 sdr: {
 select: { id: true, name: true },
 },
 campaign: {
 select: { id: true, name: true, missionId: true },
 },
 },
 orderBy: { createdAt: 'desc' },
 skip,
 take: limit,
 }),
 prisma.action.count({ where: whereClause }),
 ]);

 return { actions, total, page, limit };
 }

 /**
 * Same filters as getActions, but only the columns the Prospection table reads:
 * the company is sent once, without its import data (see lib/actions/live-table).
 */
 async getActionsTable(filters: ActionFilters) {
 const rows = await prisma.action.findMany({
 where: await this.actionsWhere(filters),
 select: {
 id: true,
 contactId: true,
 companyId: true,
 channel: true,
 result: true,
 note: true,
 callSummary: true,
 callTranscription: true,
 duration: true,
 createdAt: true,
 callbackDate: true,
 sdr: { select: { id: true, name: true } },
 company: { select: { id: true, name: true, listId: true } },
 contact: {
 select: {
 id: true,
 firstName: true,
 lastName: true,
 company: { select: { id: true, name: true, listId: true } },
 },
 },
 },
 orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
 take: filters.limit ?? 20,
 });
 // The table reads the contact's company first: the action's own copy of it is dead weight.
 return rows.map((r) => (r.contact && r.company?.id === r.contact.company.id ? { ...r, company: null } : r));
 }

 private async actionsWhere(filters: ActionFilters) {
 const { includeTwins = false, ...where } = filters;
 const whereClause: any = {};

 if (where.sdrId) whereClause.sdrId = where.sdrId;
 if (where.result) whereClause.result = where.result;
 if (where.contactId) whereClause.contactId = where.contactId;
 if (where.companyId) {
 const companyIds = includeTwins
 ? [where.companyId, ...(await this.getTwinCompanyIds(where.companyId))]
 : [where.companyId];
 // Match the contact's company too: most contact actions were stored without
 // a companyId, yet they are that company's history all the same.
 whereClause.OR = [
 { companyId: { in: companyIds } },
 { contact: { companyId: { in: companyIds } } },
 ];
 }
 if (where.missionId) {
 whereClause.campaign = { missionId: where.missionId };
 }
 if (where.listId) {
 // AND-wrapped: companyId above may already own the top-level OR.
 whereClause.AND = [listScopeWhere(where.listId)];
 }
 if (where.from || where.to) {
 whereClause.createdAt = {};
 if (where.from) whereClause.createdAt.gte = where.from;
 if (where.to) whereClause.createdAt.lte = where.to;
 }
 return whereClause;
 }

 /**
 * Other rows of the same company. A company imported into several lists of a
 * mission gets one row per list, each with its own history. Twins are rows with
 * the same name in the same mission, normalized like the CSV import dedup
 * (normalizeCompanyName in lib/import/dedup.ts), plus rows joined by the
 * import's linkedFromId link. Best effort: on failure the history just falls
 * back to the company itself.
 */
 async getTwinCompanyIds(companyId: string): Promise<string[]> {
 try {
 const rows = await prisma.$queryRaw<{ id: string }[]>`
 SELECT c2.id
 FROM "Company" c1
 JOIN "List" l1 ON l1.id = c1."listId"
 JOIN "List" l2 ON l2."missionId" = l1."missionId"
 JOIN "Company" c2 ON c2."listId" = l2.id
 WHERE c1.id = ${companyId}
 AND c2.id <> c1.id
 AND btrim(regexp_replace(c1.name, '[[:space:]]+', ' ', 'g')) <> ''
 AND lower(btrim(regexp_replace(c2.name, '[[:space:]]+', ' ', 'g')))
 = lower(btrim(regexp_replace(c1.name, '[[:space:]]+', ' ', 'g')))
 UNION
 SELECT c.id
 FROM "Company" c
 WHERE c.id <> ${companyId}
 AND (c."linkedFromId" = ${companyId} OR c.id = (SELECT "linkedFromId" FROM "Company" WHERE id = ${companyId}))
 `;
 return rows.map((r) => r.id);
 } catch (error) {
 console.error('[ActionService.getTwinCompanyIds] failed:', error);
 return [];
 }
 }

 // ============================================
 // STATS CALCULATION
 // ============================================
 async getActionStats(filters: {
 sdrId?: string;
 missionId?: string;
 channel?: 'CALL' | 'EMAIL' | 'LINKEDIN';
 from?: Date;
 to?: Date;
 listId?: string;
 }) {
 const whereClause: any = {};

 if (filters.sdrId) whereClause.sdrId = filters.sdrId;
 if (filters.missionId) {
 whereClause.campaign = { missionId: filters.missionId };
 }
 if (filters.listId) Object.assign(whereClause, listScopeWhere(filters.listId));
 if (filters.channel) whereClause.channel = filters.channel;
 if (filters.from || filters.to) {
 whereClause.createdAt = {};
 if (filters.from) whereClause.createdAt.gte = filters.from;
 if (filters.to) whereClause.createdAt.lte = filters.to;
 }

 const [total, byResult, avgDuration] = await Promise.all([
 prisma.action.count({ where: whereClause }),
 prisma.action.groupBy({
 by: ['result'],
 where: whereClause,
 _count: true,
 }),
 prisma.action.aggregate({
 where: { ...whereClause, duration: { not: null } },
 _avg: { duration: true },
 }),
 ]);

 const resultBreakdown: Record<string, number> = {};
 byResult.forEach(item => {
 resultBreakdown[item.result] = item._count;
 });

 const conversionRate = total > 0
 ? ((resultBreakdown.MEETING_BOOKED ?? 0) / total * 100).toFixed(2)
 : '0.00';

 const sent = (resultBreakdown.MAIL_ENVOYE ?? 0) + (resultBreakdown.CONNECTION_SENT ?? 0) + (resultBreakdown.MESSAGE_SENT ?? 0);
 const replied = resultBreakdown.REPLIED ?? 0;
 const repliedRate = total > 0 ? ((replied / total) * 100).toFixed(2) : '0.00';

 return {
 total,
 resultBreakdown,
 avgDuration: Math.round(avgDuration._avg.duration || 0),
 conversionRate,
 sent,
 replied,
 repliedRate,
 };
 }
}

/** Get mission stats with optional channel filter. Reusable for Email + LinkedIn + Calls. */
export async function getMissionStats(missionId: string, channel?: 'CALL' | 'EMAIL' | 'LINKEDIN') {
 return actionService.getActionStats({ missionId, channel });
}

// Export singleton instance
export const actionService = new ActionService();
