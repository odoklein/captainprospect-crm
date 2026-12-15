import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { freshLeads, leadKeys } from "./intel";
import { mergeLeads } from "./merge";
import { runAllSources } from "./run.server";
import type { SourcedLead, SourceId, SourcingQuery, SourcingWatchView } from "./types";

// ============================================
// VEILLES (server only): a saved search re-run on its cadence. Each run keeps
// only companies never seen before (keys in intel.ts), adds them to the
// « nouvelles » the manager has not opened yet, and remembers every key.
// ============================================

const MAX_NEW = 500;
const MAX_KEYS = 40_000;
const DAY = 86_400_000;

type Row = Prisma.SourcingWatchGetPayload<object>;

const asArray = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export function toView(w: Row): SourcingWatchView {
    return {
        id: w.id,
        name: w.name,
        query: w.query as unknown as SourcingQuery,
        sources: w.sources as SourceId[],
        cadence: w.cadence === "monthly" ? "monthly" : "weekly",
        missionId: w.missionId,
        sentence: w.sentence,
        lastRunAt: w.lastRunAt?.toISOString() ?? null,
        newCount: w.newCount,
        lastError: w.lastError,
        createdAt: w.createdAt.toISOString(),
    };
}

export function isDue(w: Pick<Row, "cadence" | "lastRunAt" | "createdAt">, now = new Date()): boolean {
    const every = (w.cadence === "monthly" ? 30 : 7) * DAY;
    // An hour of slack so a daily cron that drifts a little still runs weekly.
    const last = (w.lastRunAt ?? w.createdAt).getTime();
    return now.getTime() - last >= every - 3_600_000;
}

/** Re-run one watch now; returns how many companies are new this time. */
export async function runWatch(id: string): Promise<{ added: number; view: SourcingWatchView }> {
    const w = await prisma.sourcingWatch.findUniqueOrThrow({ where: { id } });
    const query = w.query as unknown as SourcingQuery;
    try {
        const { leads, warnings } = await runAllSources(query, w.sources as SourceId[]);
        const known = new Set(asArray<string>(w.knownKeys));
        const fresh = freshLeads(known, leads);
        const pending = mergeLeads(asArray<SourcedLead>(w.newLeads), fresh).slice(-MAX_NEW);
        for (const l of leads) for (const k of leadKeys(l)) known.add(k);
        const keys = [...known].slice(-MAX_KEYS);
        const saved = await prisma.sourcingWatch.update({
            where: { id },
            data: {
                knownKeys: keys,
                newLeads: pending as unknown as Prisma.InputJsonValue,
                newCount: pending.length,
                lastRunAt: new Date(),
                lastError: leads.length === 0 && warnings.length ? warnings.slice(0, 3).join(" ; ").slice(0, 500) : null,
            },
        });
        return { added: fresh.length, view: toView(saved) };
    } catch (e) {
        const saved = await prisma.sourcingWatch.update({
            where: { id },
            data: { lastRunAt: new Date(), lastError: (e instanceof Error ? e.message : "Échec").slice(0, 500) },
        });
        return { added: 0, view: toView(saved) };
    }
}

/** Cron: every watch whose cadence is up, oldest first, a few per call (each can take minutes). */
export async function runDueWatches(limit = 5): Promise<{ ran: number; added: number; left: number }> {
    const all = await prisma.sourcingWatch.findMany({
        select: { id: true, cadence: true, lastRunAt: true, createdAt: true },
        orderBy: [{ lastRunAt: { sort: "asc", nulls: "first" } }],
    });
    const due = all.filter((w) => isDue(w));
    let added = 0;
    for (const w of due.slice(0, limit)) added += (await runWatch(w.id)).added;
    return { ran: Math.min(limit, due.length), added, left: Math.max(0, due.length - limit) };
}
