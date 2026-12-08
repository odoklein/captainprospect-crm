"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ListReadiness } from "@/lib/lists/readiness";
import { toCsvChunks } from "@/lib/import/table";

const COUNTS = [
    "companiesCreated", "companiesUpdated", "companiesSkipped", "companiesSkippedBooked",
    "contactsCreated", "contactsUpdated", "contactsSkipped", "actionsCreated",
] as const;
type Counts = Record<(typeof COUNTS)[number], number>;

export interface ImportRequest {
    headers: string[];
    /** Only the lines worth sending: those without a company were set aside on screen. */
    rows: string[][];
    /** Form fields that stay the same for every part of the file. */
    fields: Record<string, string>;
    /** Where the prospects go: an existing list, or the mission and name of a new one. */
    target: Record<string, string>;
}

export interface ImportOutcome extends Counts {
    listId: string;
    replacedListId: string | null;
    excluded: number;
    exclusionsFailed: boolean;
    readiness: ListReadiness | null;
}

export type RunState =
    | { phase: "idle"; error?: string }
    | { phase: "running"; processed: number; total: number }
    /** Cut half-way: what was sent is in the list, the rest can follow. */
    | { phase: "stopped"; processed: number; total: number; error: string; listId: string; replacedListId: string | null }
    | { phase: "done"; total: number; outcome: ImportOutcome };

interface Progress {
    processed: number;
    listId: string | null;
    replacedListId: string | null;
    startedAt: string | null;
    counts: Counts;
    excluded: number;
    exclusionsFailed: boolean;
    readiness: ListReadiness | null;
}

interface Message {
    type: "list" | "progress" | "done" | "error";
    listId?: string;
    replacedListId?: string | null;
    startedAt?: string;
    processed?: number;
    error?: string;
    data?: Partial<Counts> & {
        exclusionsApplied?: { companies: number; contacts: number };
        exclusionsFailed?: boolean;
        readiness?: ListReadiness | null;
    };
}

/** Lines per request: short enough for hosts that cut long ones. */
const PART_ROWS = 5000;
const OFFLINE = "La connexion a été coupée.";

/**
 * Sends a file to the import API in parts, and picks up where it stopped: the
 * server says how many lines are fully written, the next attempt starts there,
 * in the same list.
 */
export function useImportRun() {
    const [state, setState] = useState<RunState>({ phase: "idle" });
    const request = useRef<ImportRequest | null>(null);
    const progress = useRef<Progress | null>(null);
    const busy = useRef(false);

    const running = state.phase === "running";
    useEffect(() => {
        if (!running) return;
        const warn = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [running]);

    const advance = useCallback(async () => {
        const req = request.current;
        const p = progress.current;
        if (!req || !p || busy.current) return;
        busy.current = true;
        const total = req.rows.length;
        setState({ phase: "running", processed: p.processed, total });

        const fail = (error: string) => {
            busy.current = false;
            setState(p.listId ? { phase: "stopped", processed: p.processed, total, error, listId: p.listId, replacedListId: p.replacedListId } : { phase: "idle", error });
        };

        /** Sends one part; null when it went through, else what went wrong. */
        const sendPart = async (csv: string): Promise<string | null> => {
            const before = p.processed;
            const form = new FormData();
            form.append("file", new File([csv], "import.csv", { type: "text/csv" }));
            for (const [k, v] of Object.entries(req.fields)) form.append(k, v);
            // Only the first part creates (or replaces) a list; the others follow it.
            for (const [k, v] of Object.entries(p.listId ? { listId: p.listId } : req.target)) form.append(k, v);
            if (p.startedAt) form.append("startedAt", p.startedAt);

            let error: string | null = OFFLINE;
            try {
                const res = await fetch("/api/lists/import", { method: "POST", body: form });
                if (!res.ok || !res.body) {
                    const json = (await res.json().catch(() => null)) as { error?: string } | null;
                    return json?.error ?? (res.status === 401 ? "Votre session a expiré. Reconnectez-vous, puis relancez l'import." : "Le serveur a refusé le fichier.");
                }
                const add = (data?: Message["data"]) => {
                    for (const k of COUNTS) p.counts[k] += data?.[k] ?? 0;
                };
                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let buffer = "";
                for (;;) {
                    const { done, value } = await reader.read();
                    buffer += done ? "\n" : decoder.decode(value, { stream: true });
                    const lines = buffer.split("\n");
                    buffer = lines.pop() ?? "";
                    for (const line of lines) {
                        if (!line.trim()) continue;
                        const m = JSON.parse(line) as Message;
                        if (m.type === "list") {
                            p.listId = m.listId ?? p.listId;
                            p.replacedListId = p.replacedListId ?? m.replacedListId ?? null;
                            p.startedAt = m.startedAt ?? p.startedAt;
                        } else if (m.type === "progress") {
                            p.processed = before + (m.processed ?? 0);
                            setState({ phase: "running", processed: p.processed, total });
                        } else if (m.type === "done") {
                            add(m.data);
                            p.excluded += (m.data?.exclusionsApplied?.companies ?? 0) + (m.data?.exclusionsApplied?.contacts ?? 0);
                            p.exclusionsFailed ||= m.data?.exclusionsFailed ?? false;
                            p.readiness = m.data?.readiness ?? p.readiness;
                            error = null;
                        } else if (m.type === "error") {
                            add(m.data);
                            error = m.error ?? "L'import s'est arrêté.";
                        }
                    }
                    if (done) break;
                }
            } catch {
                error ??= OFFLINE;
            }
            return error;
        };

        while (p.processed < total) {
            const from = p.processed;
            const [part] = toCsvChunks(req.headers, req.rows.slice(from, from + PART_ROWS));
            const error = await sendPart(part.csv);
            if (!error) {
                p.processed = from + part.rows;
                setState({ phase: "running", processed: p.processed, total });
                continue;
            }
            // A host that cuts long requests: what was written counts, go on with the rest.
            if (error === OFFLINE && p.processed > from && navigator.onLine) continue;
            return fail(error);
        }

        busy.current = false;
        setState({
            phase: "done",
            total,
            outcome: { ...p.counts, listId: p.listId!, replacedListId: p.replacedListId, excluded: p.excluded, exclusionsFailed: p.exclusionsFailed, readiness: p.readiness },
        });
    }, []);

    const start = useCallback(
        (req: ImportRequest) => {
            if (busy.current) return;
            request.current = req;
            progress.current = {
                processed: 0, listId: null, replacedListId: null, startedAt: null, excluded: 0, exclusionsFailed: false, readiness: null,
                counts: Object.fromEntries(COUNTS.map((k) => [k, 0])) as Counts,
            };
            void advance();
        },
        [advance],
    );
    const reset = useCallback(() => {
        if (!busy.current) setState({ phase: "idle" });
    }, []);

    return { state, start, resume: advance, reset };
}
