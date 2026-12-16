// ============================================
// « Brief du matin » — start, lock and run.
//
// startMorningBrief() is called by the morning-brief cron (every 15 min from
// 06:00 UTC on weekdays; acts from 08:00 Paris) and by « Régénérer ». The
// day's ManagerMorningBrief row is the lock: inserted RUNNING (unique
// briefDate), refreshed every 30 s; a RUNNING row silent for STALE_MS is
// taken over. The work then runs in the background of this CRM process (no
// agent worker is deployed) and the request returns at once.
//
//   collect figures → read the vault → one model read per mission batch →
//   one write-up → compile (quotes and figures checked) → store → Slack
//   (team level, SDR names removed) + one notification per manager.
// ============================================

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { getAssistantModelConfig } from "@/lib/ai/agent/models";
import { runtimeAppUrl } from "@/lib/runtime-config/env";
import { addDaysToKey, keyToUtcDate, utcDateToKey } from "@/lib/planning/board-shared";
import { parisKey, parisMidnight } from "../calendar";
import { BRIEF_MINUTE, briefWindowFor, dayLabel, isBriefTime, type BriefWindow } from "./window";
import { batchByMission, capByChars, type ReadCall } from "./select";
import { callCompanies, collectFeedback, collectFigures, emptyFigures, readCalls, vaultGaps } from "./collect";
import { allowedNumbers, assemble, mergeReads, newCounter, parseFinal, parseMissionRead, slackText, unalias, type FinalTexts } from "./compile";
import { briefChatJsonWithFallback, briefGateway, emptyModelUsage, reportOutcome } from "./model";
import { FINAL_SYSTEM, MISSION_SYSTEM, figuresLine, missionUser } from "./prompts";
import type { BriefSections, BriefStats, Figures, MissionRead } from "./types";

export const ENABLED_KEY = "pilotage.brief.enabled";
export const STALE_MS = 20 * 60_000;
export const MAX_ATTEMPTS = 3;
const HEARTBEAT_MS = 30_000;
const MODEL_CONCURRENCY = 3;
export const PILOTAGE_PATH = "/manager/pilotage";

export function slackWebhookUrl(): string | null {
    return process.env.SLACK_PILOTAGE_WEBHOOK_URL?.trim() || null;
}

export async function briefEnabled(): Promise<boolean> {
    const row = await prisma.systemConfig.findUnique({ where: { key: ENABLED_KEY }, select: { value: true } }).catch(() => null);
    return row?.value?.trim().toLowerCase() !== "false";
}

async function holidays(now: Date): Promise<Set<string>> {
    const today = parisKey(now);
    const rows = await prisma.planningHoliday.findMany({
        where: { scope: "GLOBAL", date: { gte: keyToUtcDate(addDaysToKey(today, -20)), lte: keyToUtcDate(today) } },
        select: { date: true },
        take: 60,
    });
    return new Set(rows.map((r) => utcDateToKey(r.date)));
}

export type StartResult = { started: true; briefDate: string } | { started: false; reason: string; briefDate?: string };

/** 08:00 Paris on that day (the moment its brief is due). */
function briefMomentOf(briefDate: string): Date {
    return new Date(parisMidnight(briefDate).getTime() + BRIEF_MINUTE * 60_000);
}

/**
 * `briefDate` (manual only): rewrite that morning's brief instead of today's —
 * « Régénérer » on a day picked in Pilotage. Never a future day.
 */
export async function startMorningBrief(input: {
    trigger: "cron" | "manual";
    now?: Date;
    actorId?: string | null;
    briefDate?: string | null;
    /** Scripts only: resolve once the brief is written (the routes never wait). */
    wait?: boolean;
}): Promise<StartResult> {
    const real = input.now ?? new Date();
    let now = real;
    if (input.trigger === "manual" && input.briefDate) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.briefDate) || input.briefDate > parisKey(real)) return { started: false, reason: "jour invalide" };
        if (input.briefDate < parisKey(real)) now = briefMomentOf(input.briefDate);
    }
    if (input.trigger === "cron" && !(await briefEnabled())) return { started: false, reason: "désactivé (SystemConfig pilotage.brief.enabled)" };
    const hol = await holidays(now);
    if (input.trigger === "cron" && !isBriefTime(now, hol)) return { started: false, reason: "pas encore l’heure, ou jour non ouvré" };
    const win = briefWindowFor(now, hol);
    if (!win) return { started: false, reason: "pas de brief un jour non ouvré" };

    const id = await takeLock(win, input.trigger, input.actorId ?? null, real);
    if (typeof id !== "string") return { started: false, reason: id.reason, briefDate: win.briefDate };

    // A past morning rewritten from the day picker is stored, not announced again.
    const announce = win.briefDate === parisKey(real);
    const done = runBrief(id, win, announce).catch((error) => console.error("[pilotage.brief] run crashed", error));
    if (input.wait) await done;
    return { started: true, briefDate: win.briefDate };
}

async function takeLock(win: BriefWindow, trigger: "cron" | "manual", actorId: string | null, now: Date): Promise<string | { reason: string }> {
    try {
        const row = await prisma.managerMorningBrief.create({
            data: { briefDate: win.briefDate, readDay: win.readDay, readFrom: win.from, readTo: win.to, status: "RUNNING", trigger, requestedById: actorId, heartbeatAt: now, startedAt: now },
            select: { id: true },
        });
        return row.id;
    } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
    }
    const cur = await prisma.managerMorningBrief.findUnique({ where: { briefDate: win.briefDate }, select: { id: true, status: true, attempts: true, heartbeatAt: true, updatedAt: true } });
    if (!cur) return { reason: "verrou introuvable" };
    const stale = now.getTime() - cur.heartbeatAt.getTime() > STALE_MS;
    if (cur.status === "RUNNING" && !stale) return { reason: "brief déjà en cours d’écriture" };
    if (trigger === "cron") {
        if (cur.status === "DONE" || cur.status === "EMPTY") return { reason: "brief du jour déjà écrit" };
        if (cur.attempts >= MAX_ATTEMPTS) return { reason: `abandonné après ${MAX_ATTEMPTS} essais` };
    }
    // Optimistic takeover: only one caller moves the row from the state it read.
    const taken = await prisma.managerMorningBrief.updateMany({
        where: { id: cur.id, updatedAt: cur.updatedAt },
        data: {
            status: "RUNNING",
            attempts: trigger === "manual" ? 1 : { increment: 1 },
            trigger,
            requestedById: actorId,
            heartbeatAt: now,
            startedAt: now,
            finishedAt: null,
            error: null,
            readDay: win.readDay,
            readFrom: win.from,
            readTo: win.to,
        },
    });
    return taken.count === 1 ? cur.id : { reason: "un autre déclenchement a pris la main" };
}

// ── The run ───────────────────────────────────────────────────────────────

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
        while (next < items.length) await fn(items[next++]);
    }));
}

const EMPTY_FINAL: FinalTexts = { headline: "", decisions: [], missions: new Map(), sdrs: new Map() };

async function runBrief(id: string, win: BriefWindow, announce: boolean): Promise<void> {
    const started = Date.now();
    const beat = setInterval(() => {
        void prisma.managerMorningBrief.update({ where: { id }, data: { heartbeatAt: new Date() } }).catch(() => undefined);
    }, HEARTBEAT_MS);
    const gw = briefGateway();
    const usage = emptyModelUsage();
    const counter = newCounter();
    try {
        const figures = await collectFigures(win);
        const vault = await readCalls(win);
        const { kept, skipped: overChars } = capByChars(vault.read);
        const [feedback, gaps, companies] = await Promise.all([
            collectFeedback(win.readDay, [...figures.sdrs].filter(([, f]) => f.calls > 0).map(([sdrId]) => sdrId), figures.sdrNames),
            vaultGaps(win, figures.sdrNames),
            callCompanies(vault.refs, kept.map((c) => c.id)),
        ]);

        // Conversations read, per mission and per SDR, join the code figures.
        const team: Figures = { ...figures.team, conversations: kept.length };
        const missionFig = (m: string) => ({ ...(figures.missions.get(m) ?? emptyFigures()), conversations: kept.filter((c) => c.missionId === m).length });
        const sdrFig = (s: string) => ({ ...(figures.sdrs.get(s) ?? emptyFigures()), conversations: kept.filter((c) => c.sdrUserId === s).length });
        const missionIds = [...new Set([...figures.missions.keys(), ...kept.map((c) => c.missionId)])];
        const sdrIds = [...new Set([...figures.sdrs.keys(), ...kept.map((c) => c.sdrUserId).filter((v): v is string => !!v)])];
        const missing = sdrIds.filter((s) => !figures.sdrNames.has(s));
        if (missing.length) for (const u of await prisma.user.findMany({ where: { id: { in: missing } }, select: { id: true, name: true } })) figures.sdrNames.set(u.id, u.name);
        const missingMissions = missionIds.filter((m) => !figures.missionInfo.has(m));
        if (missingMissions.length) {
            for (const m of await prisma.mission.findMany({ where: { id: { in: missingMissions } }, select: { id: true, name: true, client: { select: { name: true } } } })) {
                figures.missionInfo.set(m.id, { id: m.id, name: m.name, client: m.client?.name ?? null, pitch: null });
            }
        }

        const sdrAlias = new Map(sdrIds.map((s, i) => [s, `S${i + 1}`]));
        const sdrByAlias = new Map(sdrIds.map((s, i) => [`S${i + 1}`, s]));
        const missionAlias = new Map(missionIds.map((m, i) => [m, `M${i + 1}`]));
        const missionByAlias = new Map(missionIds.map((m, i) => [`M${i + 1}`, m]));
        const readLabel = dayLabel(win.readDay);
        const briefLabel = dayLabel(win.briefDate);

        // ── Per mission ───────────────────────────────────────────────────
        const reads = new Map<string, MissionRead[]>();
        let batchesFailed = 0;
        let batchesTotal = 0;
        if (kept.length && gw) {
            const cfg = getAssistantModelConfig();
            const model = process.env.PILOTAGE_BRIEF_MODEL?.trim() || cfg.primary;
            const jobs: { missionId: string; batch: ReadCall[]; index: number; of: number }[] = [];
            for (const [missionId, batches] of batchByMission(kept)) batches.forEach((batch, i) => jobs.push({ missionId, batch, index: i + 1, of: batches.length }));
            batchesTotal = jobs.length;
            await pool(jobs, MODEL_CONCURRENCY, async (job) => {
                const info = figures.missionInfo.get(job.missionId);
                const calls = job.batch.map((call, i) => ({
                    alias: `A${i + 1}`,
                    call,
                    sdrAlias: (call.sdrUserId && sdrAlias.get(call.sdrUserId)) || "S?",
                    sdrName: (call.sdrUserId && figures.sdrNames.get(call.sdrUserId)) || "SDR inconnu",
                    company: companies.get(call.id) ?? null,
                }));
                try {
                    const raw = await briefChatJsonWithFallback(
                        gw,
                        { model, tier: "standard", system: MISSION_SYSTEM, user: missionUser({ mission: { name: info?.name ?? "Mission", client: info?.client ?? null, pitch: info?.pitch ?? null }, calls, part: { index: job.index, of: job.of } }) },
                        usage,
                    );
                    const read = parseMissionRead(raw, { calls: new Map(calls.map((c) => [c.alias, c.call])), sdrs: sdrByAlias }, counter);
                    reads.set(job.missionId, [...(reads.get(job.missionId) ?? []), read]);
                } catch (error) {
                    batchesFailed += 1;
                    console.error("[pilotage.brief] mission read failed", job.missionId, error instanceof Error ? error.message : error);
                }
            });
        }

        const missionsIn = missionIds
            .filter((m) => figures.missionInfo.has(m))
            .map((m) => {
                const info = figures.missionInfo.get(m)!;
                const own = kept.filter((c) => c.missionId === m);
                return {
                    missionId: m,
                    name: info.name,
                    client: info.client,
                    figures: missionFig(m),
                    read: mergeReads(reads.get(m) ?? []),
                    callInfo: new Map(own.map((c) => [c.id, { company: companies.get(c.id) ?? null, sdrId: c.sdrUserId }])),
                };
            });
        const sdrsIn = sdrIds.map((s) => ({ sdrId: s, name: figures.sdrNames.get(s) ?? "SDR", figures: sdrFig(s) }));
        const allowed = allowedNumbers({ team, missions: missionsIn, sdrs: sdrsIn, labels: [readLabel, briefLabel] });

        // ── Write-up ──────────────────────────────────────────────────────
        let final = EMPTY_FINAL;
        const anyRead = reads.size > 0;
        if (anyRead && gw) {
            const cfg = getAssistantModelConfig();
            const model = process.env.PILOTAGE_BRIEF_DEEP_MODEL?.trim() || cfg.deepModel;
            try {
                const raw = await briefChatJsonWithFallback(gw, { model, tier: "deep", system: FINAL_SYSTEM, user: finalUser({ readLabel, team, missionsIn, sdrsIn, missionAlias, sdrAlias, feedback: feedback.lines }) }, usage);
                final = parseFinal(raw, { missions: missionByAlias, sdrs: sdrByAlias, allowed }, counter);
            } catch (error) {
                console.error("[pilotage.brief] write-up failed", error instanceof Error ? error.message : error);
            }
        }

        const aliasNames = new Map<string, string>([
            ...sdrIds.map((s): [string, string] => [sdrAlias.get(s)!, figures.sdrNames.get(s) ?? "le SDR"]),
            ...missionIds.map((m): [string, string] => [missionAlias.get(m)!, figures.missionInfo.get(m)?.name ?? "la mission"]),
        ]);
        const sections: BriefSections = unalias(assemble({
            readLabel,
            briefLabel,
            team,
            missions: missionsIn,
            sdrs: sdrsIn,
            final: { ...final, headline: final.headline || fallbackHeadline(team, kept.length, !!gw, anyRead) },
            vaultGaps: gaps,
            feedback: { received: feedback.received, expected: feedback.expected, blockers: feedback.blockers },
            allowed,
            counter,
        }), aliasNames);
        const stats: BriefStats = {
            listed: vault.listed,
            eligible: vault.eligible,
            read: kept.length,
            skipped: vault.skipped + overChars,
            quotesDropped: counter.quotesDropped,
            sentencesDropped: counter.sentencesDropped,
            modelCalls: usage.calls,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            costEurEstimate: Math.round(usage.costEur * 100) / 100,
            gateway: gw?.kind ?? "openai",
            fallbacks: usage.fallbacks,
            durationMs: Date.now() - started,
        };

        const failed = kept.length > 0 && (!gw || (batchesTotal > 0 && batchesFailed === batchesTotal));
        const status = failed ? "FAILED" : anyRead ? "DONE" : "EMPTY";
        const link = runtimeAppUrl() ? `${runtimeAppUrl()}${PILOTAGE_PATH}` : null;
        const slack = slackText(sections, [...figures.sdrNames.values()], link);
        await prisma.managerMorningBrief.update({
            where: { id },
            data: {
                status,
                sections: sections as unknown as Prisma.InputJsonValue,
                stats: stats as unknown as Prisma.InputJsonValue,
                slackText: slack,
                model: getAssistantModelConfig().deepModel,
                taileeRunId: gw?.runId ?? null,
                error: failed ? (gw ? `Aucune lecture de mission n’a abouti (${batchesFailed} sur ${batchesTotal}).` : "Aucune clé IA : TAILEE_API_KEY ou OPENAI_API_KEY.") : batchesFailed ? `${batchesFailed} lot(s) sur ${batchesTotal} non lus.` : null,
                finishedAt: new Date(),
                heartbeatAt: new Date(),
            },
        });
        if (gw) reportOutcome(gw, status === "DONE");
        if (status === "DONE" && announce) await deliver(id, sections, slack);
    } catch (error) {
        console.error("[pilotage.brief] failed", error);
        if (gw) reportOutcome(gw, false);
        await prisma.managerMorningBrief
            .update({ where: { id }, data: { status: "FAILED", error: (error instanceof Error ? error.message : String(error)).slice(0, 1000), finishedAt: new Date() } })
            .catch(() => undefined);
    } finally {
        clearInterval(beat);
    }
}

function fallbackHeadline(team: Figures, read: number, hasModel: boolean, anyRead: boolean): string {
    if (!team.calls && !read) return "Aucun appel enregistré sur la journée.";
    if (!read) return "Aucune conversation enregistrée dans le coffre d’appels : chiffres du CRM seuls.";
    if (!hasModel) return "Pas de clé IA configurée : chiffres du CRM seuls.";
    if (!anyRead) return "La lecture des appels n’a pas abouti : chiffres du CRM seuls.";
    return `${team.calls} appels, ${team.reached} joints, ${team.meetings} RDV.`;
}

function finalUser(input: {
    readLabel: string;
    team: Figures;
    missionsIn: { missionId: string; name: string; client: string | null; figures: Figures; read: MissionRead }[];
    sdrsIn: { sdrId: string; name: string; figures: Figures }[];
    missionAlias: Map<string, string>;
    sdrAlias: Map<string, string>;
    feedback: string[];
}): string {
    const out: string[] = [`Journée analysée : ${input.readLabel}.`, `Équipe : ${figuresLine(input.team)}.`, ""];
    for (const m of input.missionsIn) {
        if (!m.figures.calls && !m.figures.conversations) continue;
        out.push(`## Mission ${input.missionAlias.get(m.missionId)} — ${m.name}${m.client ? ` (client : ${m.client})` : ""}`, `Chiffres : ${figuresLine(m.figures)}.`);
        if (m.read.summary) out.push(`Résumé : ${m.read.summary}`);
        for (const o of m.read.objections) out.push(`- Objection « ${o.label} » (${o.count} appels)${o.quotes[0] ? ` : « ${o.quotes[0].text} »` : ""}`);
        for (const s of m.read.signals) out.push(`- Signal : ${s.text}${s.quote ? ` « ${s.quote.text} »` : ""}`);
        for (const p of m.read.pitchWorks) out.push(`- Le pitch accroche : ${p.text}`);
        for (const p of m.read.pitchFails) out.push(`- Le pitch bloque : ${p.text}`);
        for (const r of m.read.rdvRisks) out.push(`- RDV à risque : ${r.reason}`);
        for (const s of m.read.sdrs) out.push(`- ${input.sdrAlias.get(s.sdrId)} : point fort « ${s.strength} », à corriger « ${s.fix} »`);
        out.push("");
    }
    out.push("## SDR");
    for (const s of input.sdrsIn) if (s.figures.calls) out.push(`- ${input.sdrAlias.get(s.sdrId)} = ${s.name} : ${figuresLine(s.figures)}`);
    if (input.feedback.length) out.push("", "## Retours journée des SDR (déclaratif)", ...input.feedback);
    return out.join("\n");
}

async function deliver(id: string, sections: BriefSections, slack: string): Promise<void> {
    const row = await prisma.managerMorningBrief.findUnique({ where: { id }, select: { slackPostedAt: true } });
    const url = slackWebhookUrl();
    if (url && !row?.slackPostedAt) {
        try {
            const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: slack }), signal: AbortSignal.timeout(8_000) });
            if (res.ok) await prisma.managerMorningBrief.update({ where: { id }, data: { slackPostedAt: new Date() } });
            else console.error("[pilotage.brief] Slack webhook refused", res.status);
        } catch (error) {
            console.error("[pilotage.brief] Slack webhook failed", error);
        }
    }
    const managers = await prisma.user.findMany({ where: { role: "MANAGER", isActive: true }, select: { id: true }, take: 100 });
    const first = sections.decisions[0];
    for (const m of managers) {
        await createNotification({
            userId: m.id,
            title: `Brief du matin : ${sections.readLabel.toLowerCase()}`.slice(0, 120),
            message: (first ? `${first.title}${first.why ? ` — ${first.why}` : ""}` : sections.headline).slice(0, 300),
            type: "info",
            link: PILOTAGE_PATH,
        });
    }
}
