// ============================================
// SALLE DE PILOTAGE — the reads behind GET /api/manager/pilotage/live.
// Polled every 15 s, so only today, every read bounded and indexed:
// Action [createdAt], TelephonyCall [sdrId, createdAt], UserSession
// [lastSeenAt], EmailEvent [at]. The logic is in live.ts (pure).
// ============================================

import { prisma } from "@/lib/prisma";
import { getPaceConfig } from "@/lib/sdr-pace/config";
import { addDaysToKey, keyToUtcDate, utcDateToKey } from "@/lib/planning/board-shared";
import { hhmmToMinute, isWorkingDay, parisKey, parisMidnight, parisMinute } from "./calendar";
import { callingIntervals, teamMember, type TeamBlock } from "./team";
import {
    CRM_OPEN_MS,
    STUCK_CALL_MS,
    liveCallOf,
    liveMissions,
    mergeFeed,
    presenceCounts,
    presenceOf,
    sortLive,
    tallyActions,
    type DayAction,
    type FeedEvent,
    type OpenCall,
    type PilotageLivePayload,
} from "./live";

const SDR_ROLES = ["SDR", "BUSINESS_DEVELOPER"] as const;
const FEED_TAKE = 20;
const CONVERSATION_MIN_SEC = 120;

type Names = { firstName?: string | null; lastName?: string | null; company?: { name: string } | null } | null;

function prospectLabel(contact: Names, company: { name: string } | null | undefined): string {
    return contact?.company?.name ?? company?.name ?? ([contact?.firstName, contact?.lastName].filter(Boolean).join(" ") || "Prospect");
}

/** The working day before `todayKey`, looking back at most 10 days. */
function previousWorkingDay(todayKey: string, holidays: ReadonlySet<string>): string | null {
    for (let i = 1; i <= 10; i++) {
        const k = addDaysToKey(todayKey, -i);
        if (isWorkingDay(k, holidays)) return k;
    }
    return null;
}

export async function loadPilotageLive(now: Date = new Date()): Promise<PilotageLivePayload> {
    const todayKey = parisKey(now);
    const nowMinute = parisMinute(now);
    const dayStart = parisMidnight(todayKey);

    const [config, sdrUsers, missionRows, holidayRows] = await Promise.all([
        getPaceConfig(),
        prisma.user.findMany({ where: { role: { in: [...SDR_ROLES] }, isActive: true }, select: { id: true, name: true }, take: 500 }),
        prisma.mission.findMany({
            where: { status: "ACTIVE" },
            take: 300,
            select: { id: true, name: true, client: { select: { name: true } }, campaigns: { select: { id: true } } },
        }),
        prisma.planningHoliday.findMany({
            where: { scope: "GLOBAL", date: { gte: keyToUtcDate(addDaysToKey(todayKey, -14)), lte: keyToUtcDate(todayKey) } },
            select: { date: true },
            take: 50,
        }),
    ]);
    const holidays = new Set(holidayRows.map((h) => utcDateToKey(h.date)));
    const prevDay = previousWorkingDay(todayKey, holidays);
    const missionOfCampaign = new Map<string, string>();
    for (const m of missionRows) for (const c of m.campaigns) missionOfCampaign.set(c.id, m.id);
    const missions = new Map(missionRows.map((m) => [m.id, { name: m.name, client: m.client?.name ?? null }]));
    const sdrIds = sdrUsers.map((u) => u.id);
    const nameOf = new Map(sdrUsers.map((u) => [u.id, u.name]));

    const [blockRows, absenceRows, actionRows, openCalls, sessions, prevRows, meetings, callbacks, conversations, opens] = await Promise.all([
        prisma.scheduleBlock.findMany({
            where: { date: keyToUtcDate(todayKey), status: { not: "CANCELLED" }, OR: [{ suggestionStatus: null }, { suggestionStatus: "CONFIRMED" }] },
            select: { sdrId: true, missionId: true, startTime: true, endTime: true, mission: { select: { name: true } } },
            take: 2_000,
        }),
        prisma.sdrAbsence.findMany({
            where: { impactsPlanning: true, startDate: { lte: keyToUtcDate(todayKey) }, endDate: { gte: keyToUtcDate(todayKey) } },
            select: { sdrId: true },
            take: 500,
        }),
        prisma.action.findMany({
            where: { createdAt: { gte: dayStart } },
            select: { sdrId: true, campaignId: true, channel: true, result: true, createdAt: true },
            take: 30_000,
        }),
        prisma.telephonyCall.findMany({
            where: { status: { in: ["INITIATED", "RINGING", "IN_PROGRESS"] }, endedAt: null, startedAt: { gte: new Date(now.getTime() - STUCK_CALL_MS) } },
            select: { sdrId: true, status: true, startedAt: true, answeredAt: true, contactId: true, companyId: true },
            take: 200,
        }),
        sdrIds.length
            ? prisma.userSession.groupBy({
                  by: ["userId"],
                  where: { userId: { in: sdrIds }, revokedAt: null, lastSeenAt: { gte: new Date(now.getTime() - 2 * CRM_OPEN_MS) } },
                  _max: { lastSeenAt: true },
              })
            : [],
        prevDay
            ? prisma.action.findMany({
                  where: { createdAt: { gte: parisMidnight(prevDay), lt: new Date(parisMidnight(prevDay).getTime() + nowMinute * 60_000) } },
                  select: { channel: true, result: true },
                  take: 30_000,
              })
            : [],
        prisma.action.findMany({
            where: { result: "MEETING_BOOKED", createdAt: { gte: dayStart } },
            orderBy: { createdAt: "desc" },
            take: FEED_TAKE,
            select: { id: true, createdAt: true, sdrId: true, campaignId: true, contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } }, company: { select: { name: true } } },
        }),
        prisma.action.findMany({
            where: { result: "CALLBACK_REQUESTED", createdAt: { gte: dayStart } },
            orderBy: { createdAt: "desc" },
            take: FEED_TAKE,
            select: { id: true, createdAt: true, sdrId: true, campaignId: true, contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } }, company: { select: { name: true } } },
        }),
        prisma.telephonyCall.findMany({
            where: { status: "COMPLETED", endedAt: { gte: dayStart }, durationSec: { gte: CONVERSATION_MIN_SEC } },
            orderBy: { endedAt: "desc" },
            take: FEED_TAKE,
            select: { id: true, sdrId: true, endedAt: true, durationSec: true, contactId: true, companyId: true, campaignId: true },
        }),
        prisma.emailEvent.findMany({
            where: { type: "OPEN", isMachine: false, at: { gte: dayStart }, email: { direction: "OUTBOUND" } },
            orderBy: { at: "desc" },
            take: FEED_TAKE,
            select: { id: true, at: true, email: { select: { sentById: true, missionId: true, contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } } } } },
        }),
    ]);

    // Companies of the open calls and conversations: one read.
    const companyIds = [...new Set([...openCalls, ...conversations].map((c) => c.companyId).filter((v): v is string => !!v))];
    const contactIds = [...new Set([...openCalls, ...conversations].filter((c) => !c.companyId).map((c) => c.contactId).filter((v): v is string => !!v))];
    const [companies, contacts] = await Promise.all([
        companyIds.length ? prisma.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true } }) : [],
        contactIds.length
            ? prisma.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, firstName: true, lastName: true, company: { select: { name: true } } } })
            : [],
    ]);
    const companyName = new Map(companies.map((c) => [c.id, c.name]));
    const contactName = new Map(contacts.map((c) => [c.id, prospectLabel(c, null)]));
    const lineLabel = (c: { companyId: string | null; contactId: string | null }) =>
        (c.companyId && companyName.get(c.companyId)) || (c.contactId && contactName.get(c.contactId)) || null;

    // ── Team ──────────────────────────────────────────────────────────────
    const blocks = new Map<string, TeamBlock[]>();
    for (const b of blockRows) {
        const start = hhmmToMinute(b.startTime);
        const end = hhmmToMinute(b.endTime);
        if (start === null || end === null || end <= start) continue;
        blocks.set(b.sdrId, [...(blocks.get(b.sdrId) ?? []), { start, end, missionId: b.missionId, mission: b.mission.name }]);
    }
    const absent = new Set(absenceRows.map((a) => a.sdrId));
    const isSdr = new Set(sdrIds);
    const lastAt = new Map<string, Date>();
    const callMinutes = new Map<string, number[]>();
    const meetingsOf = new Map<string, number>();
    const dayActions: DayAction[] = [];
    for (const a of actionRows) {
        const prev = lastAt.get(a.sdrId);
        if (!prev || a.createdAt > prev) lastAt.set(a.sdrId, a.createdAt);
        if (a.channel === "CALL") callMinutes.set(a.sdrId, [...(callMinutes.get(a.sdrId) ?? []), parisMinute(a.createdAt)]);
        if (a.result === "MEETING_BOOKED") meetingsOf.set(a.sdrId, (meetingsOf.get(a.sdrId) ?? 0) + 1);
        dayActions.push({ sdrId: a.sdrId, missionId: missionOfCampaign.get(a.campaignId) ?? null, channel: a.channel, result: a.result, at: a.createdAt });
    }
    const calls: OpenCall[] = openCalls.map((c) => ({ sdrId: c.sdrId, status: c.status as OpenCall["status"], startedAt: c.startedAt, answeredAt: c.answeredAt, label: lineLabel(c) }));
    const seenAt = new Map(sessions.map((s) => [s.userId, s._max.lastSeenAt]));

    const teamIds = new Set<string>([
        ...blocks.keys(),
        ...[...absent].filter((id) => isSdr.has(id)),
        ...[...lastAt.keys()].filter((id) => isSdr.has(id)),
        ...calls.map((c) => c.sdrId).filter((id) => isSdr.has(id)),
        ...[...seenAt.keys()],
    ]);
    const inBlockNow = new Map<string, string>();
    const team = sortLive(
        [...teamIds].map((id) => {
            const own = (blocks.get(id) ?? []).sort((a, b) => a.start - b.start);
            const current = callingIntervals(own).find((i) => nowMinute >= i.start && nowMinute < i.end);
            const block = current ? own.find((b) => current.start >= b.start && current.start < b.end) : undefined;
            if (block && !absent.has(id)) inBlockNow.set(id, block.missionId);
            const last = lastAt.get(id);
            const m = teamMember({
                id,
                name: nameOf.get(id) ?? "SDR",
                nowMinute,
                blocks: own,
                absent: absent.has(id),
                lastActionMinute: last ? parisMinute(last) : null,
                callMinutes: callMinutes.get(id) ?? [],
                meetings: meetingsOf.get(id) ?? 0,
                quota: config.dailyQuota,
                targetHours: config.targetHours,
            });
            return presenceOf({ member: m, call: liveCallOf(calls, id, now), sessionSeenAt: seenAt.get(id) ?? null, now });
        }),
    );

    // ── Feed ──────────────────────────────────────────────────────────────
    const sdrName = (id: string | null | undefined) => (id ? (nameOf.get(id) ?? null) : null);
    const missionHref = (campaignId: string | null | undefined) => {
        const m = campaignId ? missionOfCampaign.get(campaignId) : undefined;
        return m ? `/manager/missions/${m}` : null;
    };
    const feed: FeedEvent[] = mergeFeed(
        meetings.map((a) => ({ id: `rdv:${a.id}`, kind: "meeting" as const, at: a.createdAt.toISOString(), sdr: sdrName(a.sdrId), label: prospectLabel(a.contact, a.company), href: "/manager/rdv" })),
        callbacks.map((a) => ({ id: `cb:${a.id}`, kind: "callback" as const, at: a.createdAt.toISOString(), sdr: sdrName(a.sdrId), label: prospectLabel(a.contact, a.company), href: missionHref(a.campaignId) })),
        conversations
            .filter((c) => c.endedAt)
            .map((c) => ({ id: `conv:${c.id}`, kind: "conversation" as const, at: c.endedAt!.toISOString(), sdr: sdrName(c.sdrId), label: lineLabel(c) ?? "Prospect", seconds: c.durationSec ?? undefined, href: "/manager/appels" })),
        opens.map((e) => ({
            id: `open:${e.id}`,
            kind: "email_open" as const,
            at: e.at.toISOString(),
            sdr: sdrName(e.email.sentById),
            label: prospectLabel(e.email.contact, null),
            href: e.email.missionId ? `/manager/missions/${e.email.missionId}` : null,
        })),
    );

    const todayPulse = tallyActions(actionRows);
    return {
        generatedAt: now.toISOString(),
        today: { key: todayKey, minute: nowMinute },
        team,
        counts: presenceCounts(team),
        missions: liveMissions({ team, inBlockNow, actions: dayActions, missions, now }),
        pulse: { ...todayPulse, before: prevDay ? { day: prevDay, ...tallyActions(prevRows) } : null },
        feed,
    };
}
