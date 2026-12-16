// ============================================
// SALLE DE PILOTAGE — « En direct »: who is really working, right now.
//
// Strongest signal wins (docs/plans/2026-12-16-pilotage-live-morning-brief-design.md):
//
//   en appel        a TelephonyCall ringing or in conversation, not ended,
//                   started less than STUCK_CALL_MS ago (older = a stuck row)
//   actif           an action less than 15 min ago (TeamMember « online »)
//   CRM ouvert      a signed-in session seen less than CRM_OPEN_MS ago
//                   (UserSession.lastSeenAt, refreshed at most every 2 min)
//   then the planning states of lib/manager-pilotage/team.ts (silent in a
//   block, break, before, done, absent, unplanned).
//
// Pure: the reads are in live-server.ts.
// ============================================

import { addCalls, emptyTally } from "./dictionary";
import type { TeamMember, TeamStatus } from "./team";

export const STUCK_CALL_MS = 2 * 3_600_000;
/** The session heartbeat is throttled to 2 min: 4 min leaves one missed beat. */
export const CRM_OPEN_MS = 4 * 60_000;
/** A mission acted on in this window counts as being worked now. */
export const MISSION_RECENT_MS = 30 * 60_000;
export const HOUR_MS = 3_600_000;
export const FEED_SIZE = 20;

export type LivePresence = "on_call" | "active" | "crm_open" | Exclude<TeamStatus, "online">;

export interface OpenCall {
    sdrId: string;
    status: "INITIATED" | "RINGING" | "IN_PROGRESS";
    startedAt: Date;
    answeredAt: Date | null;
    /** Company (or contact) on the line, when the CRM knows it. */
    label: string | null;
}

export interface LiveMember {
    id: string;
    name: string;
    presence: LivePresence;
    /** Seconds of conversation (or ringing) of the open call. */
    callSeconds: number | null;
    ringing: boolean;
    callLabel: string | null;
    /** Minutes without a sign of work inside the current block (from TeamMember). */
    silentMinutes: number | null;
    sessionSeenAt: string | null;
    mission: TeamMember["mission"];
    nextStart: number | null;
    calls: number;
    expected: number | null;
    dayQuota: number | null;
    meetings: number;
}

/** The SDR's open call, if one is genuinely live (latest first). */
export function liveCallOf(calls: OpenCall[], sdrId: string, now: Date): OpenCall | null {
    let best: OpenCall | null = null;
    for (const c of calls) {
        if (c.sdrId !== sdrId) continue;
        if (now.getTime() - c.startedAt.getTime() > STUCK_CALL_MS) continue;
        if (!best || c.startedAt > best.startedAt) best = c;
    }
    return best;
}

export function presenceOf(input: { member: TeamMember; call: OpenCall | null; sessionSeenAt: Date | null; now: Date }): LiveMember {
    const { member, call, sessionSeenAt, now } = input;
    const crmOpen = sessionSeenAt !== null && now.getTime() - sessionSeenAt.getTime() < CRM_OPEN_MS;
    let presence: LivePresence;
    if (call) presence = "on_call";
    else if (member.status === "online") presence = "active";
    else if (crmOpen && member.status !== "absent") presence = "crm_open";
    else presence = member.status as Exclude<TeamStatus, "online">;

    const since = call ? (call.answeredAt ?? call.startedAt) : null;
    return {
        id: member.id,
        name: member.name,
        presence,
        callSeconds: since ? Math.max(0, Math.floor((now.getTime() - since.getTime()) / 1000)) : null,
        ringing: call ? call.status !== "IN_PROGRESS" : false,
        callLabel: call?.label ?? null,
        silentMinutes: presence === "silent" ? member.silentMinutes : null,
        sessionSeenAt: sessionSeenAt ? sessionSeenAt.toISOString() : null,
        mission: member.mission,
        nextStart: member.nextStart,
        calls: member.calls,
        expected: member.expected,
        dayQuota: member.dayQuota,
        meetings: member.meetings,
    };
}

/** Who needs a look first: silent in a block, then the working ones, then the rest. */
const ORDER: Record<LivePresence, number> = {
    silent: 0,
    on_call: 1,
    active: 2,
    crm_open: 3,
    starting: 4,
    break: 5,
    before: 6,
    unplanned: 7,
    done: 8,
    absent: 9,
};

export function sortLive(team: LiveMember[]): LiveMember[] {
    return [...team].sort(
        (a, b) => ORDER[a.presence] - ORDER[b.presence] || (b.silentMinutes ?? 0) - (a.silentMinutes ?? 0) || (b.callSeconds ?? 0) - (a.callSeconds ?? 0) || a.name.localeCompare(b.name, "fr"),
    );
}

export type PresenceCounts = Record<LivePresence, number>;

export function presenceCounts(team: LiveMember[]): PresenceCounts {
    const out = Object.fromEntries(Object.keys(ORDER).map((k) => [k, 0])) as PresenceCounts;
    for (const m of team) out[m.presence] += 1;
    return out;
}

/** Working right now: on a call, active, or CRM open. */
export const isWorking = (p: LivePresence) => p === "on_call" || p === "active" || p === "crm_open";

// ── Missions being worked ────────────────────────────────────────────────

export interface DayAction {
    sdrId: string;
    missionId: string | null;
    channel: string;
    result: string;
    at: Date;
}

export interface LiveMission {
    id: string;
    name: string;
    client: string | null;
    sdrs: { id: string; name: string; presence: LivePresence }[];
    calls60: number;
    reached60: number;
    callsToday: number;
    meetingsToday: number;
    lastActionAt: string | null;
}

/**
 * A mission is « en cours » when an SDR is in one of its blocks now (and not
 * absent), or someone acted on it in the last MISSION_RECENT_MS.
 */
export function liveMissions(input: {
    team: LiveMember[];
    /** sdrId → mission of the block they are in now (only current blocks). */
    inBlockNow: Map<string, string>;
    actions: DayAction[];
    missions: Map<string, { name: string; client: string | null }>;
    now: Date;
}): LiveMission[] {
    const { team, inBlockNow, actions, missions, now } = input;
    const t = now.getTime();
    const memberOf = new Map(team.map((m) => [m.id, m]));
    const present = (sdrId: string) => {
        const m = memberOf.get(sdrId);
        return m && m.presence !== "absent" ? m : null;
    };

    // Pass 1: which missions are live, and who is on each.
    const sdrsOf = new Map<string, Set<string>>();
    const add = (missionId: string, sdrId: string | null) => {
        if (!missions.has(missionId)) return;
        const set = sdrsOf.get(missionId) ?? new Set<string>();
        if (sdrId && present(sdrId)) set.add(sdrId);
        sdrsOf.set(missionId, set);
    };
    for (const [sdrId, missionId] of inBlockNow) if (present(sdrId)) add(missionId, sdrId);
    for (const a of actions) if (a.missionId && t - a.at.getTime() < MISSION_RECENT_MS) add(a.missionId, a.sdrId);

    // Pass 2: the day's figures of the live missions.
    const out = new Map<string, LiveMission>();
    for (const [id, sdrIds] of sdrsOf) {
        const info = missions.get(id)!;
        out.set(id, {
            id,
            name: info.name,
            client: info.client,
            sdrs: [...sdrIds].map((s) => memberOf.get(s)!).map((m) => ({ id: m.id, name: m.name, presence: m.presence })),
            calls60: 0,
            reached60: 0,
            callsToday: 0,
            meetingsToday: 0,
            lastActionAt: null,
        });
    }
    for (const a of actions) {
        const m = a.missionId ? out.get(a.missionId) : undefined;
        if (!m) continue;
        const iso = a.at.toISOString();
        if (!m.lastActionAt || iso > m.lastActionAt) m.lastActionAt = iso;
        if (a.result === "MEETING_BOOKED") m.meetingsToday += 1;
        if (a.channel !== "CALL") continue;
        m.callsToday += 1;
        if (t - a.at.getTime() < HOUR_MS) {
            m.calls60 += 1;
            m.reached60 += addCalls(emptyTally(), a.result, null, 1).reached;
        }
    }
    return [...out.values()].sort((a, b) => b.sdrs.length - a.sdrs.length || b.calls60 - a.calls60 || a.name.localeCompare(b.name, "fr"));
}

// ── Pulse ────────────────────────────────────────────────────────────────

export interface Pulse {
    calls: number;
    reached: number;
    meetings: number;
    /** The previous working day, up to the same Paris minute. Null without one. */
    before: { day: string; calls: number; reached: number; meetings: number } | null;
}

export function tallyActions(actions: { channel: string; result: string }[]): { calls: number; reached: number; meetings: number } {
    const t = emptyTally();
    let meetings = 0;
    for (const a of actions) {
        if (a.result === "MEETING_BOOKED") meetings += 1;
        if (a.channel === "CALL") addCalls(t, a.result, null, 1);
    }
    return { calls: t.calls, reached: t.reached, meetings };
}

// ── Feed ─────────────────────────────────────────────────────────────────

export type FeedKind = "meeting" | "conversation" | "callback" | "email_open";

export interface FeedEvent {
    id: string;
    kind: FeedKind;
    at: string;
    sdr: string | null;
    label: string;
    /** Seconds of talk, for conversations. */
    seconds?: number;
    href: string | null;
}

/** Newest first, FEED_SIZE at most, one row per id. */
export function mergeFeed(...lists: FeedEvent[][]): FeedEvent[] {
    const seen = new Set<string>();
    const all = lists.flat().sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    const out: FeedEvent[] = [];
    for (const e of all) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        out.push(e);
        if (out.length >= FEED_SIZE) break;
    }
    return out;
}

export interface PilotageLivePayload {
    generatedAt: string;
    today: { key: string; minute: number };
    team: LiveMember[];
    counts: PresenceCounts;
    missions: LiveMission[];
    pulse: Pulse;
    feed: FeedEvent[];
}

// ── Copy ─────────────────────────────────────────────────────────────────

export function clock(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    const m = Math.floor(s / 60);
    return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m}:${String(s % 60).padStart(2, "0")}`;
}

export const PRESENCE_LABEL: Record<LivePresence, string> = {
    on_call: "En appel",
    active: "Actif",
    crm_open: "CRM ouvert",
    silent: "Inactif en créneau",
    starting: "Début de créneau",
    break: "Pause",
    before: "Pas encore en ligne",
    done: "Créneau terminé",
    absent: "Absent",
    unplanned: "Hors planning",
};
