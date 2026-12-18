import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { filterRdvList } from "@/lib/utils/meetingFilters";
import { loadAbsenceHistory } from "@/lib/meetings/feedbackHistory";
import { foldReplacedRdvs, isStaleNoShow, sortHistory, staleAbsenceEntry, type RdvHistoryEntry } from "@/lib/meetings/rdvHistory";
import { DateTime } from "luxon";
import { APP_TIMEZONE } from "@/lib/stats/metrics";
import { absenceState } from "@/app/sdr/meetings/_lib/absence";

/** A date parameter: an ISO instant as is, a bare yyyy-MM-dd as that Paris day. */
function parisBound(raw: string, edge: "start" | "end"): Date | null {
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        const day = DateTime.fromISO(raw, { zone: APP_TIMEZONE });
        if (!day.isValid) return null;
        return (edge === "start" ? day.startOf("day") : day.endOf("day")).toJSDate();
    }
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
}

// ============================================
// GET /api/sdr/meetings
// Fetch meetings booked by the current SDR with filtering by Mission and List
//
// dateField=createdAt&startDate&endDate: RDV booked in that window (exact
// instants). withUpcoming=1 adds every RDV still to come, whenever it was
// booked, so a month view never hides tomorrow's RDV taken last month.
// Each absence carries absenceState (app/sdr/meetings/_lib/absence.ts), the
// same rule as GET /api/sdr/absent-rdvs.
// ============================================

export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions);

        if (!session?.user?.id) {
            return NextResponse.json(
                { success: false, error: "Non autorisé" },
                { status: 401 }
            );
        }

        const { searchParams } = new URL(request.url);
        const missionId = searchParams.get("missionId");
        const listId = searchParams.get("listId");
        const search = searchParams.get("search")?.trim() || null;
        const startDateParam = searchParams.get("startDate")?.trim() || null;
        const endDateParam = searchParams.get("endDate")?.trim() || null;

        // Managers can read a given SDR's meetings (user page "Rendez-vous" tab);
        // everyone else only ever sees their own.
        const requestedSdrId = searchParams.get("sdrId")?.trim() || null;
        const targetSdrId = requestedSdrId && session.user.role === "MANAGER" ? requestedSdrId : session.user.id;

        // Build where clause with filters (include MEETING_BOOKED and MEETING_CANCELLED)
        const where: any = {
            sdrId: targetSdrId,
            result: { in: ["MEETING_BOOKED", "MEETING_CANCELLED"] },
        };
        // dateField=createdAt: filter on the day the SDR booked the RDV (monthly bonus
        // tracking), with exact instants from the browser — no server-timezone rounding.
        const dateField = searchParams.get("dateField");
        if (dateField === "createdAt" && (startDateParam || endDateParam)) {
            const createdAt: { gte?: Date; lt?: Date } = {};
            if (startDateParam) createdAt.gte = new Date(startDateParam);
            if (endDateParam) createdAt.lt = new Date(endDateParam);
            if ((createdAt.gte && isNaN(createdAt.gte.getTime())) || (createdAt.lt && isNaN(createdAt.lt.getTime()))) {
                return NextResponse.json({ success: false, error: "Dates invalides" }, { status: 400 });
            }
            if (searchParams.get("withUpcoming") === "1") {
                where.OR = [
                    { createdAt },
                    { result: "MEETING_BOOKED", callbackDate: { gte: new Date() } },
                ];
            } else {
                where.createdAt = createdAt;
            }
        } else if (startDateParam || endDateParam) {
            // Day boundaries in Europe/Paris, not in the server's own time zone.
            const dateFilter: { gte?: Date; lte?: Date } = {};
            if (startDateParam) {
                const from = parisBound(startDateParam, "start");
                if (!from) return NextResponse.json({ success: false, error: "Date de début invalide." }, { status: 400 });
                dateFilter.gte = from;
            }
            if (endDateParam) {
                const to = parisBound(endDateParam, "end");
                if (!to) return NextResponse.json({ success: false, error: "Date de fin invalide." }, { status: 400 });
                dateFilter.lte = to;
            }
            where.OR = [
                { callbackDate: dateFilter },
                { createdAt: dateFilter },
            ];
        }

        // Filter by Mission (via Campaign -> Mission)
        if (missionId) {
            where.campaign = {
                missionId: missionId,
            };
        }

        // Filter by List and/or search (Contact)
        const contactConditions: any[] = [];
        if (listId) {
            contactConditions.push({ company: { listId } });
        }
        if (search) {
            contactConditions.push({
                OR: [
                    { firstName: { contains: search, mode: "insensitive" as const } },
                    { lastName: { contains: search, mode: "insensitive" as const } },
                    { company: { name: { contains: search, mode: "insensitive" as const } } },
                ],
            });
        }
        if (contactConditions.length > 0) {
            where.contact = contactConditions.length === 1 ? contactConditions[0] : { AND: contactConditions };
        }

        const rawMeetings = await prisma.action.findMany({
            where,
            include: {
                contact: {
                    select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        title: true,
                        email: true,
                        phone: true,
                        linkedin: true,
                        company: {
                            select: {
                                id: true,
                                name: true,
                                country: true,
                                industry: true,
                                website: true,
                                size: true,
                                list: {
                                    select: {
                                        id: true,
                                        name: true,
                                    },
                                },
                            },
                        },
                    },
                },
                // RDV booked on a company with no contact: the card is built from it.
                company: {
                    select: {
                        id: true,
                        name: true,
                        phone: true,
                        country: true,
                        industry: true,
                        website: true,
                        size: true,
                        list: { select: { id: true, name: true } },
                    },
                },
                campaign: {
                    select: {
                        id: true,
                        name: true,
                        mission: {
                            select: {
                                id: true,
                                name: true,
                                isActive: true,
                                client: {
                                    select: {
                                        id: true,
                                        name: true,
                                    },
                                },
                            },
                        },
                    },
                },
                meetingFeedback: {
                    select: {
                        id: true,
                        outcome: true,
                        recontactRequested: true,
                        clientNote: true,
                        createdAt: true,
                        standByAt: true,
                        standByReason: true,
                        outOfScopeAt: true,
                        outOfScopeReason: true,
                    },
                },
            },
            orderBy: {
                callbackDate: "desc",
            },
        });

        // Exclude RDV cancelled with less than 10 min before scheduled time
        const listed = filterRdvList(rawMeetings);

        // A RDV closed as "replaced" and re-booked is one RDV, not two: the old row
        // leaves the list and its trace (booking note, absence, client comment) is
        // folded into the new one. A RDV moved in place keeps its archived absences.
        const replacedContactIds = [...new Set(
            listed.filter((m) => m.cancellationReason === "replaced" && m.contactId).map((m) => m.contactId as string)
        )];
        const successors = replacedContactIds.length > 0
            ? await prisma.action.findMany({
                where: { contactId: { in: replacedContactIds }, result: "MEETING_BOOKED" },
                select: { id: true, contactId: true, createdAt: true, callbackDate: true },
            })
            : [];
        const { visible: meetings, historyByHead } = foldReplacedRdvs(listed, successors);
        const movedHistory = await loadAbsenceHistory(meetings.map((m) => m.id));

        // Absences: was anything logged on the prospect after the booking? Same
        // check as GET /api/sdr/absent-rdvs, so the banner and the list agree.
        const shownFeedback = (meeting: (typeof meetings)[number]) =>
            isStaleNoShow(meeting.meetingFeedback, meeting.callbackDate) ? null : (meeting.meetingFeedback ?? null);
        const noShows = meetings.filter((m) => shownFeedback(m)?.outcome === "NO_SHOW");
        const newer = noShows.length
            ? await prisma.action.findMany({
                where: {
                    OR: noShows.map((m) => ({
                        ...(m.contactId ? { contactId: m.contactId } : { companyId: m.companyId, contactId: null }),
                        createdAt: { gt: m.createdAt },
                    })),
                },
                select: { contactId: true, companyId: true, createdAt: true },
            })
            : [];
        const handledAfter = (m: (typeof meetings)[number]) =>
            newer.some((a) =>
                (m.contactId ? a.contactId === m.contactId : !a.contactId && a.companyId === m.companyId)
                && a.createdAt > m.createdAt
            );

        // Every card reads meeting.contact: a company-only RDV gets a stand-in
        // contact carrying its company (id null), instead of crashing the list.
        const contactOf = (meeting: (typeof meetings)[number]) =>
            meeting.contact ?? (meeting.company
                ? {
                      id: null,
                      firstName: null,
                      lastName: null,
                      title: null,
                      email: null,
                      phone: meeting.company.phone ?? null,
                      linkedin: null,
                      company: {
                          id: meeting.company.id,
                          name: meeting.company.name,
                          country: meeting.company.country,
                          industry: meeting.company.industry,
                          website: meeting.company.website,
                          size: meeting.company.size,
                          list: meeting.company.list,
                      },
                  }
                : null);

        const transformedMeetings = meetings.filter((meeting) => contactOf(meeting)).map((meeting) => ({
            id: meeting.id,
            createdAt: meeting.createdAt,
            result: meeting.result,
            note: meeting.note || undefined,
            callbackDate: meeting.callbackDate?.toISOString() ?? null,
            cancellationReason: meeting.cancellationReason ?? undefined,
            meetingType: meeting.meetingType ?? undefined,
            meetingCategory: meeting.meetingCategory ?? undefined,
            meetingAddress: meeting.meetingAddress ?? undefined,
            meetingJoinUrl: meeting.meetingJoinUrl ?? undefined,
            meetingPhone: meeting.meetingPhone ?? undefined,
            confirmationStatus: meeting.confirmationStatus,
            // An old absence on a RDV since moved to a future date is no longer an absence.
            meetingFeedback: shownFeedback(meeting),
            absenceState: absenceState({
                outcome: shownFeedback(meeting)?.outcome,
                recontactRequested: shownFeedback(meeting)?.recontactRequested,
                standByAt: shownFeedback(meeting)?.standByAt,
                outOfScopeAt: shownFeedback(meeting)?.outOfScopeAt,
                cancelled: meeting.result === "MEETING_CANCELLED" || meeting.confirmationStatus === "CANCELLED",
                missionActive: meeting.campaign?.mission?.isActive ?? false,
                handledAfter: shownFeedback(meeting)?.outcome === "NO_SHOW" ? handledAfter(meeting) : false,
            }),
            history: sortHistory([
                ...(historyByHead.get(meeting.id) ?? []),
                ...(isStaleNoShow(meeting.meetingFeedback, meeting.callbackDate) ? [staleAbsenceEntry(meeting)] : []),
                ...(movedHistory.get(meeting.id) ?? []).map((h): RdvHistoryEntry => ({
                    id: h.id,
                    kind: "rescheduled",
                    outcome: h.outcome,
                    rdvDate: h.previousCallbackDate?.toISOString() ?? null,
                    bookingNote: null,
                    clientNote: h.clientNote,
                    reportedAt: h.reportedAt.toISOString(),
                    replacedAt: h.replacedAt.toISOString(),
                    newDate: h.newCallbackDate.toISOString(),
                })),
            ]),
            contact: contactOf(meeting)!,
            mission: meeting.campaign?.mission
                ? {
                      id: meeting.campaign.mission.id,
                      isActive: meeting.campaign.mission.isActive,
                      name: meeting.campaign.mission.name,
                      client: meeting.campaign.mission.client,
                  }
                : null,
            list: contactOf(meeting)!.company.list
                ? {
                      id: contactOf(meeting)!.company.list!.id,
                      name: contactOf(meeting)!.company.list!.name,
                  }
                : null,
        }));

        return NextResponse.json({
            success: true,
            data: transformedMeetings,
        });

    } catch (error) {
        console.error("Error fetching SDR meetings:", error);
        return NextResponse.json(
            { success: false, error: "Vos RDV n'ont pas pu être chargés côté serveur. Réessayez dans un instant." },
            { status: 500 }
        );
    }
}
