// The brief's reads: the day's CRM figures (code only, the brief's only
// numbers), the SDRs' « Retour journée », and the call vault (listing, full
// transcripts, coverage). Every read is bounded.

import { prisma } from "@/lib/prisma";
import { isVaultConfigured, vaultReader, type VaultSearchItem } from "@/lib/call-vault-client";
import { MAIN_BLOCKER_LABELS, PROSPECT_RETURN_LABELS } from "@/lib/sdr-daily-report/options";
import { addCalls, emptyTally } from "../dictionary";
import { crmTranscriptText, eligible, MAX_CALLS, MIN_TALK_SEC, prioritise, renderTranscript, type ReadCall } from "./select";
import type { BriefVaultGap, Figures } from "./types";
import type { BriefWindow } from "./window";

const VAULT_PAGE = 100;
const VAULT_MAX_LISTED = 3_000;
const FETCH_CONCURRENCY = 4;

export const emptyFigures = (): Figures => ({ calls: 0, reached: 0, meetings: 0, callbacks: 0, refusals: 0, conversations: 0 });

export interface MissionInfo {
    id: string;
    name: string;
    client: string | null;
    pitch: string | null;
}

export interface DayFigures {
    team: Figures;
    missions: Map<string, Figures>;
    sdrs: Map<string, Figures>;
    missionInfo: Map<string, MissionInfo>;
    sdrNames: Map<string, string>;
}

export async function collectFigures(win: BriefWindow): Promise<DayFigures> {
    const groups = await prisma.action.groupBy({
        by: ["campaignId", "sdrId", "channel", "result"],
        where: { createdAt: { gte: win.from, lt: win.to } },
        _count: { _all: true },
    });
    const campaignIds = [...new Set(groups.map((g) => g.campaignId))];
    const sdrIds = [...new Set(groups.map((g) => g.sdrId))];
    const [campaigns, users] = await Promise.all([
        campaignIds.length
            ? prisma.campaign.findMany({
                  where: { id: { in: campaignIds } },
                  select: { id: true, pitch: true, mission: { select: { id: true, name: true, client: { select: { name: true } } } } },
              })
            : [],
        sdrIds.length ? prisma.user.findMany({ where: { id: { in: sdrIds } }, select: { id: true, name: true } }) : [],
    ]);
    const missionOf = new Map<string, string>();
    const missionInfo = new Map<string, MissionInfo>();
    for (const c of campaigns) {
        if (!c.mission) continue;
        missionOf.set(c.id, c.mission.id);
        const cur = missionInfo.get(c.mission.id);
        if (!cur) missionInfo.set(c.mission.id, { id: c.mission.id, name: c.mission.name, client: c.mission.client?.name ?? null, pitch: c.pitch || null });
    }

    const team = emptyFigures();
    const missions = new Map<string, Figures>();
    const sdrs = new Map<string, Figures>();
    const bump = (f: Figures, channel: string, result: string, n: number) => {
        if (result === "MEETING_BOOKED") f.meetings += n;
        if (result === "CALLBACK_REQUESTED") f.callbacks += n;
        if (channel !== "CALL") return;
        const t = addCalls(emptyTally(), result, null, n);
        f.calls += t.calls;
        f.reached += t.reached;
        f.refusals += t.refusals;
    };
    for (const g of groups) {
        const n = g._count._all;
        bump(team, g.channel, g.result, n);
        const m = missionOf.get(g.campaignId);
        if (m) {
            const f = missions.get(m) ?? emptyFigures();
            bump(f, g.channel, g.result, n);
            missions.set(m, f);
        }
        const s = sdrs.get(g.sdrId) ?? emptyFigures();
        bump(s, g.channel, g.result, n);
        sdrs.set(g.sdrId, s);
    }
    return { team, missions, sdrs, missionInfo, sdrNames: new Map(users.map((u) => [u.id, u.name])) };
}

export interface FeedbackDigest {
    received: number;
    expected: number;
    blockers: { label: string; count: number }[];
    /** One line per report, for the model (no figures). */
    lines: string[];
}

export async function collectFeedback(readDay: string, sdrsWhoCalled: string[], sdrNames: Map<string, string>): Promise<FeedbackDigest> {
    const rows = await prisma.sdrDailyFeedback.findMany({
        where: { reportDate: readDay },
        select: { sdrId: true, mainBlocker: true, prospectReturns: true, fieldComment: true, missions: { select: { mission: { select: { name: true } } } } },
        take: 200,
    });
    const blockers = new Map<string, number>();
    const lines: string[] = [];
    for (const r of rows) {
        const label = r.mainBlocker ? (MAIN_BLOCKER_LABELS as Record<string, string>)[r.mainBlocker] ?? r.mainBlocker : null;
        if (label) blockers.set(label, (blockers.get(label) ?? 0) + 1);
        const returns = r.prospectReturns.map((p) => (PROSPECT_RETURN_LABELS as Record<string, string>)[p] ?? p).join(", ");
        const missions = r.missions.map((m) => m.mission.name).join(", ");
        lines.push(
            `- ${sdrNames.get(r.sdrId) ?? "SDR"}${missions ? ` (${missions})` : ""} : ${[label ? `blocage principal « ${label} »` : null, returns ? `retours prospects : ${returns}` : null, r.fieldComment ? `commentaire : « ${r.fieldComment.replace(/\s+/g, " ").slice(0, 400)} »` : null].filter(Boolean).join(" ; ")}`,
        );
    }
    return {
        received: rows.length,
        expected: sdrsWhoCalled.length,
        blockers: [...blockers].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
        lines,
    };
}

// ── Vault ─────────────────────────────────────────────────────────────────

export async function listVaultCalls(win: BriefWindow): Promise<VaultSearchItem[]> {
    const out: VaultSearchItem[] = [];
    let cursor: string | undefined;
    do {
        const page = await vaultReader.searchCalls({ from: win.from.toISOString(), to: win.to.toISOString(), hasTranscript: true, limit: VAULT_PAGE, cursor });
        out.push(...page.items);
        cursor = page.nextCursor ?? undefined;
    } while (cursor && out.length < VAULT_MAX_LISTED);
    // The vault's `to` may be inclusive: keep the window strict.
    return out.filter((c) => {
        const t = Date.parse(c.startedAt);
        return t >= win.from.getTime() && t < win.to.getTime();
    });
}

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(size, items.length) }, async () => {
            while (next < items.length) {
                const i = next++;
                out[i] = await fn(items[i]);
            }
        }),
    );
    return out;
}

export interface VaultRead {
    listed: number;
    eligible: number;
    read: ReadCall[];
    /** Eligible calls beyond MAX_CALLS or whose transcript could not be fetched. */
    skipped: number;
    /** vault call id → company / contact ids, for names. */
    refs: Map<string, { contactId: string | null; companyId: string | null }>;
}

/** CRM transcripts below this many characters are not a conversation (voicemail, « allô ? »). */
export const MIN_CRM_TRANSCRIPT_CHARS = 300;

/**
 * The calls this CRM recorded and transcribed itself (Kavkom, Twilio, Onoff + call enrichment):
 * Action.callTranscription. On Suzalink this is the only source — the shared vault syncs with
 * one CRM and has no Kavkom provider. Ids are « action:<id> »; recordings play through
 * /api/actions/:id/recording.
 */
export async function readCrmTranscripts(win: BriefWindow, skipActionIds: Set<string>): Promise<{ eligible: number; read: ReadCall[]; refs: VaultRead["refs"] }> {
    const rows = await prisma.action.findMany({
        where: { channel: "CALL", createdAt: { gte: win.from, lt: win.to }, callTranscription: { not: null } },
        select: { id: true, sdrId: true, result: true, duration: true, contactId: true, companyId: true, callTranscription: true, campaign: { select: { missionId: true } } },
        orderBy: { createdAt: "asc" },
        take: 2_000,
    });
    const calls = rows
        .filter((r) => !skipActionIds.has(r.id) && r.campaign?.missionId && (r.callTranscription ?? "").length >= MIN_CRM_TRANSCRIPT_CHARS && (r.duration === null || r.duration >= MIN_TALK_SEC))
        .map((r) => ({
            id: `action:${r.id}`,
            missionId: r.campaign!.missionId,
            sdrUserId: r.sdrId,
            // No duration on some rows: rank by transcript length instead.
            durationSec: r.duration ?? Math.round((r.callTranscription ?? "").length / 15),
            result: r.result as string,
            actionId: r.id,
            text: renderTranscript(null, crmTranscriptText(r.callTranscription ?? "")),
            contactId: r.contactId,
            companyId: r.companyId,
        }));
    const ordered = prioritise(calls.map((c) => ({ ...c, hasTranscript: true })));
    return {
        eligible: ordered.length,
        read: ordered.slice(0, MAX_CALLS).map(({ contactId: _c, companyId: _co, hasTranscript: _h, ...c }) => c),
        refs: new Map(ordered.map((c) => [c.id, { contactId: c.contactId, companyId: c.companyId }])),
    };
}

/** Vault calls of this CRM's missions, then this CRM's own transcripts of the calls the vault does not hold. */
export async function readCalls(win: BriefWindow): Promise<VaultRead> {
    const vault = await readVault(win);
    const covered = new Set(vault.read.map((c) => c.actionId).filter((v): v is string => !!v));
    const crm = await readCrmTranscripts(win, covered);
    const room = Math.max(0, MAX_CALLS - vault.read.length);
    const read = prioritise([...vault.read.map((c) => ({ ...c, hasTranscript: true })), ...crm.read.slice(0, room).map((c) => ({ ...c, hasTranscript: true }))]).map(({ hasTranscript: _h, ...c }) => c);
    return {
        listed: vault.listed + crm.eligible,
        eligible: vault.eligible + crm.eligible,
        read,
        skipped: vault.skipped + Math.max(0, crm.read.length - room) + (crm.eligible - crm.read.length),
        refs: new Map([...vault.refs, ...crm.refs]),
    };
}

export async function readVault(win: BriefWindow): Promise<VaultRead> {
    if (!isVaultConfigured()) return { listed: 0, eligible: 0, read: [], skipped: 0, refs: new Map() };
    // The vault is shared by several agencies (one VAULT_API_URL, an operator key): keep only calls
    // linked to a mission of THIS CRM, so a brief never reads another agency's conversations.
    const all = await listVaultCalls(win);
    const linked = [...new Set(all.map((c) => c.missionId).filter((v): v is string => !!v))];
    const own = new Set(
        linked.length ? (await prisma.mission.findMany({ where: { id: { in: linked } }, select: { id: true } })).map((m) => m.id) : [],
    );
    const listed = all.filter((c) => c.missionId && own.has(c.missionId));
    const ok = prioritise(eligible(listed));
    const chosen = ok.slice(0, MAX_CALLS);
    const details = await pool(chosen, FETCH_CONCURRENCY, (c) => vaultReader.getCall(c.id, {}).catch(() => null));
    const read: ReadCall[] = [];
    chosen.forEach((c, i) => {
        const d = details[i];
        if (!d) return;
        const text = renderTranscript(d.transcriptSegments, d.transcription);
        if (!text.trim()) return;
        read.push({ id: c.id, missionId: c.missionId!, sdrUserId: d.sdrUserId ?? c.sdrUserId, durationSec: c.durationSec, result: d.link?.result ?? c.result, actionId: d.link?.actionId ?? c.actionId, text });
    });
    return {
        listed: listed.length,
        eligible: ok.length,
        read,
        skipped: ok.length - chosen.length + (chosen.length - read.length),
        refs: new Map(listed.map((c) => [c.id, { contactId: c.contactId, companyId: c.companyId }])),
    };
}

export async function vaultGaps(win: BriefWindow, sdrNames: Map<string, string>): Promise<BriefVaultGap[]> {
    if (!isVaultConfigured()) return [];
    try {
        const report = (await vaultReader.coverage(win.from.toISOString(), win.to.toISOString())) as { bySdr?: { sdrUserId: string; actions?: number; matched?: number; unmatched?: number }[] } | null;
        // Shared vault: only this CRM's users (sdrNames holds every user who acted here that day).
        return (report?.bySdr ?? [])
            .filter((r) => r.sdrUserId && sdrNames.has(r.sdrUserId) && (r.unmatched ?? 0) > 0)
            .map((r) => ({ sdrId: r.sdrUserId, sdr: sdrNames.get(r.sdrUserId) ?? "SDR", logged: r.actions ?? 0, inVault: r.matched ?? 0 }))
            .sort((a, b) => b.logged - b.inVault - (a.logged - a.inVault))
            .slice(0, 12);
    } catch {
        return [];
    }
}

/** Company (else contact) names of the calls read, from the CRM. */
export async function callCompanies(refs: Map<string, { contactId: string | null; companyId: string | null }>, ids: string[]): Promise<Map<string, string | null>> {
    const wanted = ids.map((id) => [id, refs.get(id)] as const).filter(([, r]) => r);
    const companyIds = [...new Set(wanted.map(([, r]) => r!.companyId).filter((v): v is string => !!v))];
    const contactIds = [...new Set(wanted.filter(([, r]) => !r!.companyId).map(([, r]) => r!.contactId).filter((v): v is string => !!v))];
    const [companies, contacts] = await Promise.all([
        companyIds.length ? prisma.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true } }) : [],
        contactIds.length ? prisma.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, company: { select: { name: true } } } }) : [],
    ]);
    const co = new Map(companies.map((c) => [c.id, c.name]));
    const ct = new Map(contacts.map((c) => [c.id, c.company?.name ?? null]));
    return new Map(wanted.map(([id, r]) => [id, (r!.companyId && co.get(r!.companyId)) || (r!.contactId && ct.get(r!.contactId)) || null]));
}
