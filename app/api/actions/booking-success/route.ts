// ============================================
// BOOKING SUCCESS API
// Handles successful booking events from whichever tool the client uses
// (Cal.com, Calendly, HubSpot Meetings, Microsoft Bookings, in-house pages…).
// Meeting formats: VISIO (meetingJoinUrl), PHYSIQUE (meetingAddress), TELEPHONIQUE (meetingPhone/contact fallback).
// Regression: (1) Book with each format from UnifiedActionDrawer (2) Confirm CTAs in SDR, client portal, manager client (3) Cancel/reschedule/feedback unchanged.
// ============================================

import { NextRequest, NextResponse, after } from 'next/server';
import { ownershipRefusal, syncOwnershipAfterAction } from '@/lib/ownership/service';
import { prisma } from '@/lib/prisma';
import { requireRole, withErrorHandler, validateRequest } from '@/lib/api-utils';
import { rdvDateProblem } from '@/lib/services/ActionService';
import { actorOf, recordMeetingChange } from '@/lib/meetings/lifecycle';
import { z } from 'zod';
import { autoEnrichAction } from '@/lib/call-enrichment/auto-enrichment';
import { rebookAbsentRdvInPlace } from '@/lib/meetings/absentRebook';
import { mergeIntoSameRdv } from '@/lib/meetings/sameRdv';
import { linkCallToAction } from '@/lib/telephony/service';
import { fillRdvFicheIfEmpty } from '@/lib/call-enrichment/rdv-fiche';

// ============================================
// SCHEMAS
// ============================================

const bookingSuccessSchema = z.object({
    contactId: z.string().min(1).optional(),
    companyId: z.string().min(1).optional(),
    eventData: z.record(z.string(), z.any()).optional(),
    rdvDate: z.string().optional(),
    meetingType: z.enum(['VISIO', 'PHYSIQUE', 'TELEPHONIQUE']).optional(),
    meetingCategory: z.enum(['EXPLORATOIRE', 'BESOIN']).optional(),
    meetingAddress: z.string().max(500).optional(),
    meetingJoinUrl: z.string().url('Lien de rejoindre invalide').max(2000).optional(),
    meetingPhone: z.string().max(50).optional(),
    interlocuteurId: z.string().min(1).optional(),
    interlocuteurName: z.string().max(200).optional(),
    /** What the SDR typed about the RDV in the qualification drawer. */
    note: z.string().max(5000).optional(),
    /** The softphone call being qualified, when the RDV was booked from (or right after) it. */
    telephonyCallId: z.string().min(1).max(100).optional(),
})
    .refine((data) => !!data.contactId || !!data.companyId, {
        message: 'Contact ou société requis',
        path: ['contactId'],
    })
    .refine(
        (data) => {
            if (!data.meetingType) return true;
            if (data.meetingType === 'PHYSIQUE') return !!data.meetingAddress?.trim();
            return true;
        },
        { message: 'PHYSIQUE requiert une adresse.', path: ['meetingType'] }
    );

function normalizeUrlCandidate(value: string | null | undefined): string | null {
    const raw = value?.trim();
    if (!raw) return null;

    try {
        const url = new URL(raw);
        if (!['http:', 'https:'].includes(url.protocol)) return null;
        return url.toString();
    } catch {
        return null;
    }
}

function isLikelyJoinLink(value: string): boolean {
    const candidate = normalizeUrlCandidate(value);
    if (!candidate) return false;

    const url = new URL(candidate);
    const host = url.hostname.toLowerCase();
    const full = candidate.toLowerCase();

    // A booking-tool URL is the scheduling page, never the join link — and several of
    // them ("meetings.hubspot.com", "meet.…") would otherwise match the keyword test below.
    const BOOKING_TOOL_HOSTS = [
        'calendly.com', 'cal.com', 'hubspot.com', 'tidycal.com', 'savvycal.com',
        'youcanbook.me', 'zcal.co', 'zoho.com', 'acuityscheduling.com', 'squarespace-scheduling.com',
        'bookings.microsoft.com', 'outlook.office.com', 'setmore.com', 'simplybook.me', 'koalendar.com',
    ];
    if (BOOKING_TOOL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
        return false;
    }

    return /(zoom|meet|teams|webex|whereby|jitsi|hangout|video|conference|join)/i.test(full);
}

function collectNestedUrls(input: unknown, seen = new Set<unknown>(), depth = 0): string[] {
    if (input == null || depth > 6 || seen.has(input)) return [];
    if (typeof input === 'string') {
        return isLikelyJoinLink(input) ? [input] : [];
    }

    if (typeof input !== 'object') return [];
    seen.add(input);

    if (Array.isArray(input)) {
        return input.flatMap((item) => collectNestedUrls(item, seen, depth + 1));
    }

    return Object.entries(input as Record<string, unknown>).flatMap(([key, value]) => {
        const matchesKey = /(join|meeting|conference|meet|zoom|teams|webex|whereby|jitsi|hangout|video|url|location)/i.test(key);
        if (typeof value === 'string' && matchesKey && isLikelyJoinLink(value)) {
            return [value];
        }
        return collectNestedUrls(value, seen, depth + 1);
    });
}

// Clients bring their own booking tool, so the payload shape is unknown: score keys
// rather than matching a fixed list of field paths. Mirrors the client-side helper
// in components/sdr/BookingDrawer.tsx.
const START_KEY_RE = /^(invitee_)?(start|starts?_?(time|at|date)|scheduled_?start|from|begin(s|ning)?)$/i;
const WEAK_DATE_KEY_RE = /^(date|when|slot|datetime|date_?time|scheduled_?(at|time|for)|meeting_?(date|time)|booking_?(date|time)|appointment_?(date|time))$/i;
const REJECT_DATE_KEY_RE = /(^|_)(end|ends|created|updated|modified|expires?|cancel|deleted|booked_?at|paid|reminder|birth|timezone|tz)/i;

/** Accept only dates a real RDV could plausibly fall on (filters out createdAt, epoch 0, …). */
function toPlausibleRdvDate(value: unknown): Date | null {
    let d: Date | null = null;
    if (value instanceof Date) {
        d = value;
    } else if (typeof value === 'string') {
        const trimmed = value.trim();
        if (/^\d{10}$/.test(trimmed)) d = new Date(Number(trimmed) * 1000);
        else if (/^\d{13}$/.test(trimmed)) d = new Date(Number(trimmed));
        else if (trimmed) d = new Date(trimmed);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
        d = value > 1e12 ? new Date(value) : new Date(value * 1000);
    }
    if (!d || Number.isNaN(d.getTime())) return null;

    const now = Date.now();
    if (d.getTime() < now - 7 * 24 * 3600 * 1000) return null;
    if (d.getTime() > now + 2 * 365 * 24 * 3600 * 1000) return null;
    return d;
}

function extractScheduledStartTime(eventData: Record<string, unknown> | undefined): Date | null {
    if (!eventData) return null;

    // Object holder rather than a `let`: TypeScript keeps the initial narrowing for
    // primitives assigned only inside the closure below.
    const best: { score: number; date: Date | null } = { score: 0, date: null };
    const seen = new Set<unknown>();

    const walk = (node: unknown, depth: number) => {
        if (node == null || depth > 6 || typeof node !== 'object' || seen.has(node)) return;
        seen.add(node);

        if (Array.isArray(node)) {
            node.forEach((item) => walk(item, depth + 1));
            return;
        }

        for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
            if (value && typeof value === 'object' && !(value instanceof Date)) {
                walk(value, depth + 1);
                continue;
            }
            if (REJECT_DATE_KEY_RE.test(key)) continue;

            const score = START_KEY_RE.test(key) ? 2 : WEAK_DATE_KEY_RE.test(key) ? 1 : 0;
            if (score === 0) continue;

            const date = toPlausibleRdvDate(value);
            if (!date) continue;
            if (!best.date || score > best.score) {
                best.score = score;
                best.date = date;
            }
        }
    };

    walk(eventData, 0);
    return best.date;
}

function extractMeetingJoinUrl(eventData: Record<string, unknown> | undefined): string | null {
    if (!eventData) return null;

    const directCandidates = [
        eventData.join_url,
        eventData.joinUrl,
        eventData.meetingJoinUrl,
        eventData.meeting_join_url,
        eventData.meetingUrl,
        eventData.meeting_url,
        eventData.videoCallUrl,
        eventData.hangoutLink,
        eventData.location,
        (eventData.location as Record<string, unknown> | undefined)?.join_url,
        (eventData.location as Record<string, unknown> | undefined)?.joinUrl,
        (eventData.conferenceData as Record<string, unknown> | undefined)?.conferenceSolution,
        ((eventData.conferenceData as Record<string, unknown> | undefined)?.entryPoints as Array<Record<string, unknown>> | undefined)?.[0]?.uri,
        (eventData.event as Record<string, unknown> | undefined)?.location,
        ((eventData.event as Record<string, unknown> | undefined)?.location as Record<string, unknown> | undefined)?.join_url,
        ((eventData.event as Record<string, unknown> | undefined)?.location as Record<string, unknown> | undefined)?.joinUrl,
    ];

    for (const candidate of directCandidates) {
        if (typeof candidate === 'string' && isLikelyJoinLink(candidate)) {
            return normalizeUrlCandidate(candidate);
        }
    }

    const nestedCandidate = collectNestedUrls(eventData)[0];
    return normalizeUrlCandidate(nestedCandidate);
}

// ============================================
// CALL → RDV
// ============================================

/**
 * Brings the call the RDV was booked on into the RDV. A softphone (Twilio) call is
 * linked right away: its recording, transcript, AI summary and the fiche then
 * land on the RDV on their own as Twilio delivers them (lib/telephony). Otherwise
 * the call-source chain (Call Vault → Twilio → Allo) looks for it after the
 * response. Returns true when a softphone call was linked.
 */
async function attachCallToRdv(input: {
    actionId: string;
    sdrId: string;
    telephonyCallId?: string;
    contactId: string | null;
    companyId: string | null;
}): Promise<boolean> {
    let linked = false;
    try {
        linked = Boolean(await linkCallToAction({
            id: input.actionId,
            sdrId: input.sdrId,
            callId: input.telephonyCallId ?? null,
            contactId: input.contactId,
            companyId: input.companyId,
        }));
    } catch (err) {
        console.error('[booking-success] linking softphone call failed', err);
    }
    // Linked: the fiche is written from the transcript after the response (no-op while the call
    // is still running — the end-of-call summary fills it then). Not linked: search the sources.
    if (linked) after(() => fillRdvFicheIfEmpty(input.actionId).then(() => undefined));
    else after(() => autoEnrichAction(input.actionId).then(() => undefined));
    return linked;
}

// ============================================
// POST /api/actions/booking-success
// ============================================

export const POST = withErrorHandler(async (request: NextRequest) => {
    // BOOKER: the role whose job is booking RDVs (it was refused here).
    const session = await requireRole(['SDR', 'BUSINESS_DEVELOPER', 'BOOKER', 'MANAGER'], request);
    const { contactId, companyId, eventData, rdvDate, meetingType, meetingCategory, meetingAddress, meetingJoinUrl, meetingPhone, interlocuteurId, interlocuteurName, note, telephonyCallId } = await validateRequest(request, bookingSuccessSchema);

    const bookingSourceLabel = interlocuteurName?.trim()
        ? `RDV planifié via calendrier (${interlocuteurName.trim()})`
        : 'RDV planifié via calendrier';
    // On ne stocke plus le dump JSON de l'event : il finissait affiché tel quel
    // (ex. "RDV planifié via calendrier (X): {}") dans les portails client/commercial.
    // Ce que le SDR a écrit sur le RDV prime sur la trace machine (masquée à l'affichage).
    const bookingNote = note?.trim() || bookingSourceLabel;

    const scheduledAt = rdvDate
        ? new Date(rdvDate)
        : extractScheduledStartTime(eventData);
    // No RDV without its slot, nor one already over (same rule as ActionService).
    const dateProblem = rdvDateProblem(scheduledAt);
    if (dateProblem) return NextResponse.json({ success: false, error: dateProblem }, { status: 400 });

    const resolvedMeetingJoinUrl =
        meetingType === 'VISIO'
            ? normalizeUrlCandidate(meetingJoinUrl) ?? extractMeetingJoinUrl(eventData)
            : null;

    if (contactId) {
        // Classic: book with contact (and company via contact)
        const contact = await prisma.contact.findUnique({
            where: { id: contactId },
            include: {
                company: {
                    include: {
                        list: {
                            include: {
                                mission: {
                                    include: {
                                        campaigns: { where: { isActive: true }, take: 1 },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        });

        if (!contact) {
            return NextResponse.json(
                { success: false, error: 'Contact not found' },
                { status: 404 }
            );
        }

        const list = contact.company.list;
        const mission = list.mission;
        const campaign = mission.campaigns[0];
        if (!campaign) {
            return NextResponse.json(
                { success: false, error: 'No active campaign found for this contact' },
                { status: 400 }
            );
        }

        const resolvedInterlocuteurId =
            interlocuteurId
            ?? (list as any).commercialInterlocuteurId
            ?? (mission as any).defaultInterlocuteurId
            ?? null;

        // Prospect reported absent on this mission: the same RDV moves to the
        // new slot, back to "À venir", without a second row or a SAS check.
        const rebooked = await rebookAbsentRdvInPlace({
            contactId: contact.id,
            campaignId: campaign.id,
            newCallbackDate: scheduledAt,
            note: bookingNote,
            meetingType: meetingType ?? null,
            meetingCategory: meetingCategory ?? null,
            meetingAddress: meetingAddress ?? null,
            meetingJoinUrl: resolvedMeetingJoinUrl,
            meetingPhone: meetingPhone ?? null,
            interlocuteurId: resolvedInterlocuteurId,
            actorId: session.user.id,
        });
        if (rebooked) {
            return NextResponse.json({
                success: true,
                data: {
                    actionId: rebooked.actionId,
                    rebookedAbsent: true,
                    message: `RDV replanifié pour ${contact.firstName || ''} ${contact.lastName || ''}`.trim(),
                },
            });
        }

        // Already saved a few minutes ago (« RDV pris », or this calendar twice): the same RDV, updated.
        const sameId = await mergeIntoSameRdv({
            sdrId: session.user.id,
            campaignId: campaign.id,
            contactId: contact.id,
            companyId: contact.company.id,
            note: bookingNote,
            callbackDate: scheduledAt,
            meetingType: meetingType ?? null,
            meetingCategory: meetingCategory ?? null,
            meetingAddress: meetingAddress ?? null,
            meetingJoinUrl: resolvedMeetingJoinUrl,
            meetingPhone: meetingPhone ?? null,
            interlocuteurId: resolvedInterlocuteurId,
        });
        if (sameId) {
            return NextResponse.json({ success: true, data: { actionId: sameId, mergedIntoExisting: true, message: 'RDV mis à jour' } });
        }

        // Anti-doublon: no RDV on an HS company, nor on one another SDR owns or is working.
        const refusal = await ownershipRefusal({ id: session.user.id, role: session.user.role }, { contactId: contact.id }, 'MEETING_BOOKED');
        if (refusal) return NextResponse.json({ success: false, error: refusal }, { status: 409 });

        const action = await prisma.action.create({
            data: {
                contactId: contact.id,
                companyId: contact.company.id,
                sdrId: session.user.id,
                campaignId: campaign.id,
                channel: (mission as any).channel ?? 'CALL',
                result: 'MEETING_BOOKED',
                confirmationStatus: 'PENDING',
                note: bookingNote,
                callbackDate: scheduledAt ?? undefined,
                meetingType: meetingType ?? null,
                meetingCategory: meetingCategory ?? null,
                meetingAddress: meetingAddress ?? null,
                meetingJoinUrl: resolvedMeetingJoinUrl,
                meetingPhone: meetingPhone ?? null,
                interlocuteurId: resolvedInterlocuteurId ?? undefined,
            },
            include: {
                contact: { select: { id: true, firstName: true, lastName: true } },
            },
        });

        await syncOwnershipAfterAction({ id: session.user.id, role: session.user.role }, { id: action.id, contactId: contact.id, companyId: contact.company.id, result: 'MEETING_BOOKED', callbackDate: scheduledAt ?? null });

        await recordMeetingChange({ actionId: action.id, from: null, to: 'BOOKED', actor: actorOf(session.user), reason: 'calendrier', notify: false });

        const callLinked = await attachCallToRdv({
            actionId: action.id,
            sdrId: session.user.id,
            telephonyCallId,
            contactId: contact.id,
            companyId: contact.company.id,
        });

        return NextResponse.json({
            success: true,
            data: {
                actionId: action.id,
                callLinked,
                message: `Rendez-vous enregistré pour ${contact.firstName || ''} ${contact.lastName || ''}`.trim(),
            },
        });
    }

    // Company-only: book with company only (no contact)
    if (!companyId) {
        return NextResponse.json(
            { success: false, error: 'Contact ou société requis' },
            { status: 400 }
        );
    }

    const company = await prisma.company.findUnique({
        where: { id: companyId },
        include: {
            list: {
                include: {
                    mission: {
                        include: {
                            campaigns: { where: { isActive: true }, take: 1 },
                        },
                    },
                },
            },
        },
    });

    if (!company) {
        return NextResponse.json(
            { success: false, error: 'Société non trouvée' },
            { status: 404 }
        );
    }

    const mission = company.list.mission;
    const campaign = mission.campaigns[0];
    if (!campaign) {
        return NextResponse.json(
            { success: false, error: 'Aucune campagne active pour cette liste' },
            { status: 400 }
        );
    }

    const resolvedInterlocuteurId =
        interlocuteurId
        ?? (company.list as any).commercialInterlocuteurId
        ?? (mission as any).defaultInterlocuteurId
        ?? null;

    const rebooked = await rebookAbsentRdvInPlace({
        companyId: company.id,
        campaignId: campaign.id,
        newCallbackDate: scheduledAt,
        note: bookingNote,
        meetingType: meetingType ?? null,
        meetingCategory: meetingCategory ?? null,
        meetingAddress: meetingAddress ?? null,
        meetingJoinUrl: resolvedMeetingJoinUrl,
        meetingPhone: meetingPhone ?? null,
        interlocuteurId: resolvedInterlocuteurId,
        actorId: session.user.id,
    });
    if (rebooked) {
        return NextResponse.json({
            success: true,
            data: {
                actionId: rebooked.actionId,
                rebookedAbsent: true,
                message: `RDV replanifié pour la société ${company.name}`,
            },
        });
    }

    // Already saved a few minutes ago (« RDV pris », or this calendar twice): the same RDV, updated.
    const sameId = await mergeIntoSameRdv({
        sdrId: session.user.id,
        campaignId: campaign.id,
        companyId: company.id,
        note: bookingNote,
        callbackDate: scheduledAt,
        meetingType: meetingType ?? null,
        meetingCategory: meetingCategory ?? null,
        meetingAddress: meetingAddress ?? null,
        meetingJoinUrl: resolvedMeetingJoinUrl,
        meetingPhone: meetingPhone ?? null,
        interlocuteurId: resolvedInterlocuteurId,
    });
    if (sameId) {
        return NextResponse.json({ success: true, data: { actionId: sameId, mergedIntoExisting: true, message: 'RDV mis à jour' } });
    }

    const refusal = await ownershipRefusal({ id: session.user.id, role: session.user.role }, { companyId: company.id }, 'MEETING_BOOKED');
    if (refusal) return NextResponse.json({ success: false, error: refusal }, { status: 409 });

    const action = await prisma.action.create({
        data: {
            contactId: null,
            companyId: company.id,
            sdrId: session.user.id,
            campaignId: campaign.id,
            channel: (mission as any).channel ?? 'CALL',
            result: 'MEETING_BOOKED',
            confirmationStatus: 'PENDING',
            note: bookingNote,
            callbackDate: scheduledAt ?? undefined,
            meetingType: meetingType ?? null,
            meetingCategory: meetingCategory ?? null,
            meetingAddress: meetingAddress ?? null,
            meetingJoinUrl: resolvedMeetingJoinUrl,
            meetingPhone: meetingPhone ?? null,
            interlocuteurId: resolvedInterlocuteurId ?? undefined,
        },
    });

    await syncOwnershipAfterAction({ id: session.user.id, role: session.user.role }, { id: action.id, contactId: null, companyId: company.id, result: 'MEETING_BOOKED', callbackDate: scheduledAt ?? null });

    await recordMeetingChange({ actionId: action.id, from: null, to: 'BOOKED', actor: actorOf(session.user), reason: 'calendrier', notify: false });

    const callLinked = await attachCallToRdv({
        actionId: action.id,
        sdrId: session.user.id,
        telephonyCallId,
        contactId: null,
        companyId: company.id,
    });

    return NextResponse.json({
        success: true,
        data: {
            actionId: action.id,
            callLinked,
            message: `Rendez-vous enregistré pour la société ${company.name}`,
        },
    });
});
