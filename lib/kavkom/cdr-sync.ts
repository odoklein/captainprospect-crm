// ============================================
// KAVKOM — the call log read back into the CRM (server-only).
//
// Kavkom's webhooks are the fast path, but none had reached Suzalink by 2026-12-11 and
// active_call/call can outlive « Appeler ». The CDR list is the final word on every call,
// so the CRM reads it back: each finished call goes through the same applyKavkomEvent()
// as a webhook (same row matching, recording, AI summary), and a call already settled from
// its CDR is skipped.
//
//   syncKavkomCdr()      one pass over the last minutes of cdr/list
//   syncKavkomCdrSoon()  the same, at most once per SOON_EVERY_MS per process, never awaited:
//                        called when a Kavkom call is read or hung up, and by the cron job
// ============================================

import { prisma } from "@/lib/prisma";
import { isFinalStatus } from "@/lib/telephony/status";
import { summarizeCall } from "@/lib/telephony/summary";
import { watchCdr } from "./cdr-watch";
import { getKavkomConfig, kavkomClient } from "./config";
import { applyKavkomEvent } from "./service";
import { KAVKOM_PROVIDER, parseKavkomEvent } from "./webhook";

const SOON_EVERY_MS = 8_000;
const MAX_PAGES = 5;
const PAGE_SIZE = 100;

/** "YYYY-MM-DD HH:MM:SS" in Paris time, the form cdr/list's date filters take. */
export function kavkomStamp(d: Date): string {
    return new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Europe/Paris",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
    })
        .format(d)
        .replace("T", " ");
}

export type KavkomSyncReport = { skipped?: string; seen: number; applied: number; matched: number; failed: number };

export async function syncKavkomCdr(opts: { minutes?: number; now?: Date } = {}): Promise<KavkomSyncReport> {
    const config = getKavkomConfig();
    if (!config) return { skipped: "kavkom not configured", seen: 0, applied: 0, matched: 0, failed: 0 };
    const client = kavkomClient(config)!;
    const now = opts.now ?? new Date();
    const from = kavkomStamp(new Date(now.getTime() - (opts.minutes ?? 30) * 60_000));
    const to = kavkomStamp(new Date(now.getTime() + 5 * 60_000));

    const rows: Record<string, unknown>[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
        const batch = await client.listCdr({ from, to, page, limit: PAGE_SIZE });
        rows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
    }

    // Calls inside the PBX (SDR to SDR, voicemail checks) are not prospect calls.
    const outside = rows.filter((r) => String(r.direction ?? "").toLowerCase() !== "local" && typeof r.uuid === "string");
    const settled = new Set(
        (
            await prisma.telephonyCall.findMany({
                where: { provider: KAVKOM_PROVIDER, childCallSid: { in: outside.map((r) => `kavkom-cdr:${r.uuid as string}`) } },
                select: { childCallSid: true, status: true },
            })
        )
            .filter((c) => isFinalStatus(c.status))
            .map((c) => c.childCallSid!.slice("kavkom-cdr:".length)),
    );

    const report: KavkomSyncReport = { seen: rows.length, applied: 0, matched: 0, failed: 0 };
    for (const row of outside) {
        if (settled.has(row.uuid as string)) continue;
        const event = parseKavkomEvent(row, now);
        if (!event || event.kind !== "cdr") continue;
        try {
            const result = await applyKavkomEvent(event);
            report.applied++;
            if (result.callId) report.matched++;
            if (result.callId && result.summarize) void summarizeCall(result.callId).catch((e) => console.error("[kavkom] cdr sync summary", e));
        } catch (err) {
            report.failed++;
            console.error("[kavkom] cdr sync: storing", row.uuid, "failed", err);
        }
    }
    return report;
}

const watching = new Map<string, Promise<void>>();

/**
 * Follows one call that just ended until its CDR is in the CRM (which starts the AI summary).
 * The tab's report and « Raccrocher » both ask for it: the second joins the first. Never throws.
 */
export function watchKavkomCdr(callId: string): Promise<void> {
    const running = watching.get(callId);
    if (running) return running;
    const run = watchCdr({
        now: Date.now,
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        read: async () => {
            const call = await prisma.telephonyCall.findUnique({ where: { id: callId }, select: { childCallSid: true, answeredAt: true } });
            return call ? { settled: Boolean(call.childCallSid), answered: Boolean(call.answeredAt) } : null;
        },
        sync: () => syncKavkomCdr({ minutes: 20 }),
    })
        .catch((e) => console.error("[kavkom] cdr watch", callId, e))
        .finally(() => watching.delete(callId));
    watching.set(callId, run);
    return run;
}

const g = globalThis as typeof globalThis & { __kavkomCdrSync?: { last: number; running: Promise<unknown> | null } };
const soon = (g.__kavkomCdrSync ??= { last: 0, running: null });

/** A pass over the call log, unless one ran in the last few seconds. Never throws. */
export function syncKavkomCdrSoon(): void {
    if (soon.running || Date.now() - soon.last < SOON_EVERY_MS) return;
    soon.last = Date.now();
    soon.running = syncKavkomCdr()
        .catch((e) => console.error("[kavkom] cdr sync", e))
        .finally(() => {
            soon.running = null;
        });
}
