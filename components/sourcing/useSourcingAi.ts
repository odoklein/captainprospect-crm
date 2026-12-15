"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_AI_BUDGET, allSignals, applyContacts, querySummary } from "@/lib/sourcing/intel";
import type { AiCell, AiColumn, FitScore, LeadIntel, LeadSignal, SignalId, SourcedContact, SourcedLead, SourcingQuery } from "@/lib/sourcing/types";

// ============================================
// The AI layer of a sourcing session: the target (sentence, mission), fit
// scores, AI columns, contact waterfall and web signals. Work is a queue of
// small requests run two at a time; every web search counts against the
// search's cap, and the queue pauses (never drops) when the cap is reached.
// Kept in sessionStorage beside the results, so leaving the page pauses the
// work and coming back resumes it.
// ============================================

type TaskKind = "column" | "contacts" | "signals" | "fit";

interface Task {
    key: string;
    kind: TaskKind;
    colId?: string;
    leadIds: string[];
}

export interface Brief {
    sentence: string;
    missionId: string | null;
    missionName: string | null;
    signalsWanted: SignalId[];
    excludeKnown: boolean;
    notes: string[];
    traits?: string[];
    references?: string[];
}

interface AiState extends Brief {
    ranAt?: number;
    budget: number;
    used: number;
    columns: AiColumn[];
    intel: Record<string, LeadIntel>;
    queue: Task[];
    /** Web tasks waiting for a higher cap (or a fixed key). */
    held: Task[];
    /** Lead ids asked for each job ("col:<id>", "contacts", "signals"), for progress. */
    asked: Record<string, string[]>;
    notice: string | null;
    autoFit: boolean;
    /** Filters only (no sentence, no mission): fit waits for « Noter le fit ». */
    fitRequested: boolean;
}

const EMPTY_BRIEF: Brief = { sentence: "", missionId: null, missionName: null, signalsWanted: [], excludeKnown: false, notes: [] };
const INITIAL: AiState = { ...EMPTY_BRIEF, budget: DEFAULT_AI_BUDGET, used: 0, columns: [], intel: {}, queue: [], held: [], asked: {}, notice: null, autoFit: true, fitRequested: false };

const STORAGE_KEY = "sourcing:ai:v1";
const CONCURRENCY = 2;
const CHUNK: Record<TaskKind | "known", number> = { column: 4, known: 20, contacts: 4, signals: 4, fit: 40 };

function load(): AiState | null {
    try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        return raw ? { ...INITIAL, ...(JSON.parse(raw) as AiState) } : null;
    } catch {
        return null;
    }
}

function save(state: AiState) {
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // Quota: the AI answers simply won't survive a reload.
    }
}

class StopAll extends Error {}

async function post<T>(url: string, body: unknown): Promise<T> {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
        const msg = json.error || `Erreur ${res.status}`;
        // Empty balance or missing key: nothing else will work either.
        if (res.status === 402 || res.status === 503) throw new StopAll(msg);
        throw new Error(msg);
    }
    return json.data as T;
}

const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
let seq = 0;
const taskKey = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`;

const jobKey = (t: Task) => (t.kind === "column" ? `col:${t.colId}` : t.kind);

export const isWebTask = (t: Task, columns: AiColumn[]) =>
    t.kind === "contacts" || t.kind === "signals" || (t.kind === "column" && columns.find((c) => c.id === t.colId)?.where === "web");

export function useSourcingAi(params: {
    leads: SourcedLead[];
    ranAt?: number;
    ranQuery?: SourcingQuery;
    isRunning: boolean;
    hydrated: boolean;
    updateLeads: (byId: Record<string, SourcedLead>) => void;
}) {
    const { leads, ranAt, ranQuery, isRunning, hydrated, updateLeads } = params;
    const [state, setState] = useState<AiState>(INITIAL);
    const [ready, setReady] = useState(false);
    const [active, setActive] = useState(0);
    const [fitActive, setFitActive] = useState(0);
    const fitInFlight = useRef(new Set<string>());
    // Every change goes through commit(), which moves the ref with the state.
    const stateRef = useRef(state);
    const leadMap = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
    const leadsRef = useRef(leadMap);
    useEffect(() => {
        leadsRef.current = leadMap;
    }, [leadMap]);
    const activeRef = useRef(0);
    const stopRef = useRef(false);

    const commit = useCallback((fn: (s: AiState) => AiState) => {
        const next = fn(stateRef.current);
        stateRef.current = next;
        setState(next);
    }, []);

    // sessionStorage is read after mount, so the server render and the first client render match.
    useEffect(() => {
        const saved = load();
        if (saved) {
            stateRef.current = saved;
            // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from storage
            setState(saved);
        }
        setReady(true);
    }, []);
    useEffect(() => {
        if (ready) save(state);
    }, [state, ready]);

    // A fresh search starts the AI layer over (columns are kept, their cells are not).
    useEffect(() => {
        if (!ready || !hydrated) return;
        if (stateRef.current.ranAt !== ranAt) {
            commit((s) => ({ ...s, ranAt, intel: {}, queue: [], held: [], asked: {}, used: 0, notice: null }));
        }
    }, [ranAt, ready, hydrated, commit]);

    const target = useMemo(() => state.sentence.trim() || (ranQuery ? querySummary(ranQuery) : ""), [state.sentence, ranQuery]);

    const patchIntel = useCallback(
        (byId: Record<string, Partial<LeadIntel> | ((prev: LeadIntel) => LeadIntel)>) =>
            commit((s) => {
                const intel = { ...s.intel };
                for (const [id, patch] of Object.entries(byId)) {
                    const prev = intel[id] ?? { cells: {} };
                    intel[id] = typeof patch === "function" ? patch(prev) : { ...prev, ...patch };
                }
                return { ...s, intel };
            }),
        [commit],
    );

    const enqueue = useCallback(
        (tasks: Task[], askedKey?: string, ids?: string[]) =>
            commit((s) => ({
                ...s,
                notice: null,
                queue: [...s.queue, ...tasks],
                asked: askedKey && ids ? { ...s.asked, [askedKey]: Array.from(new Set([...(s.asked[askedKey] ?? []), ...ids])) } : s.asked,
            })),
        [commit],
    );

    // ── one task ──────────────────────────────────────────
    const runTask = useCallback(
        async (task: Task) => {
            const s = stateRef.current;
            const leadsOf = task.leadIds.map((id) => leadsRef.current.get(id)).filter((l): l is SourcedLead => !!l);
            if (leadsOf.length === 0) return;
            switch (task.kind) {
                case "fit": {
                    const res = await post<Record<string, FitScore>>("/api/prospects/sourcing/fit", {
                        missionId: s.missionId ?? undefined,
                        target: target || undefined,
                        leads: leadsOf,
                    });
                    patchIntel(Object.fromEntries(leadsOf.map((l) => [l.id, { fit: res[l.id] ?? { grade: "C", score: 0, reasons: ["Pas assez d'informations"] } }])));
                    return;
                }
                case "column": {
                    const column = s.columns.find((c) => c.id === task.colId);
                    if (!column) return;
                    const res = await post<Record<string, AiCell>>("/api/prospects/sourcing/ask", { column, leads: leadsOf });
                    patchIntel(
                        Object.fromEntries(
                            leadsOf.map((l) => [
                                l.id,
                                (prev: LeadIntel) => ({ ...prev, cells: { ...prev.cells, [column.id]: res[l.id] ?? { value: null, at: new Date().toISOString(), error: "Pas de réponse" } } }),
                            ]),
                        ),
                    );
                    return;
                }
                case "contacts": {
                    const res = await post<Record<string, { contacts: SourcedContact[]; companyEmail?: string; phone?: string; phoneSource?: "lookup"; note: string }>>(
                        "/api/prospects/sourcing/contacts",
                        { leads: leadsOf },
                    );
                    const updated: Record<string, SourcedLead> = {};
                    const intel: Record<string, Partial<LeadIntel>> = {};
                    for (const l of leadsOf) {
                        const r = res[l.id];
                        if (!r) continue;
                        updated[l.id] = applyContacts(l, r);
                        intel[l.id] = { contactsAt: new Date().toISOString(), contactsNote: r.note, ...(r.companyEmail ? { companyEmail: r.companyEmail } : {}) };
                    }
                    updateLeads(updated);
                    patchIntel(intel);
                    return;
                }
                case "signals": {
                    const res = await post<Record<string, { signals: LeadSignal[]; error?: string }>>("/api/prospects/sourcing/signals", { leads: leadsOf });
                    patchIntel(Object.fromEntries(leadsOf.map((l) => [l.id, { webSignals: res[l.id]?.signals ?? [], webSignalsAt: new Date().toISOString() }])));
                    return;
                }
            }
        },
        [patchIntel, target, updateLeads],
    );

    // ── the pump: two tasks at a time, web searches counted against the cap ──
    // A finished task restarts the pump through the ref (the callback cannot name itself).
    const pumpRef = useRef<() => void>(() => {});
    const pump = useCallback(() => {
        while (!stopRef.current && activeRef.current < CONCURRENCY && stateRef.current.queue.length > 0) {
            const s = stateRef.current;
            const [task, ...rest] = s.queue;
            const web = isWebTask(task, s.columns);
            if (web) {
                const left = s.budget - s.used;
                if (left <= 0) {
                    const webTasks = s.queue.filter((t) => isWebTask(t, s.columns));
                    const others = s.queue.filter((t) => !isWebTask(t, s.columns));
                    commit((x) => ({
                        ...x,
                        queue: others,
                        held: [...x.held, ...webTasks],
                        notice: `Plafond atteint : ${x.budget} recherches web pour cette recherche. Augmentez-le pour continuer.`,
                    }));
                    continue;
                }
                if (task.leadIds.length > left) {
                    // Spend what is left, hold the rest of this task.
                    const now = { ...task, leadIds: task.leadIds.slice(0, left) };
                    const later = { ...task, key: taskKey(), leadIds: task.leadIds.slice(left) };
                    commit((x) => ({ ...x, queue: [now, ...rest], held: [...x.held, later] }));
                    continue;
                }
                commit((x) => ({ ...x, queue: rest, used: x.used + task.leadIds.length }));
            } else {
                commit((x) => ({ ...x, queue: rest }));
            }
            activeRef.current++;
            setActive(activeRef.current);
            if (task.kind === "fit") {
                task.leadIds.forEach((id) => fitInFlight.current.add(id));
                setFitActive((n) => n + 1);
            }
            void runTask(task)
                .catch((e: unknown) => {
                    if (e instanceof StopAll) {
                        commit((x) => ({ ...x, held: [...x.held, task, ...x.queue], queue: [], notice: e.message }));
                        return;
                    }
                    // A failed batch is marked, not retried in a loop.
                    const msg = e instanceof Error ? e.message : "Échec";
                    if (task.kind === "column" && task.colId) {
                        const colId = task.colId;
                        patchIntel(
                            Object.fromEntries(
                                task.leadIds.map((id) => [id, (prev: LeadIntel) => ({ ...prev, cells: { ...prev.cells, [colId]: { value: null, at: new Date().toISOString(), error: msg } } })]),
                            ),
                        );
                    } else if (task.kind === "fit") {
                        commit((x) => ({ ...x, autoFit: false, notice: `Fit IA indisponible : ${msg}` }));
                    } else {
                        const at = new Date().toISOString();
                        const patch: Partial<LeadIntel> = task.kind === "contacts" ? { contactsAt: at, contactsNote: msg } : { webSignals: [], webSignalsAt: at };
                        patchIntel(Object.fromEntries(task.leadIds.map((id) => [id, patch])));
                        commit((x) => ({ ...x, notice: msg }));
                    }
                })
                .finally(() => {
                    activeRef.current--;
                    setActive(activeRef.current);
                    if (task.kind === "fit") {
                        task.leadIds.forEach((id) => fitInFlight.current.delete(id));
                        setFitActive((n) => n - 1);
                    }
                    pumpRef.current();
                });
        }
    }, [commit, patchIntel, runTask]);

    useEffect(() => {
        pumpRef.current = pump;
    }, [pump]);

    useEffect(() => {
        if (!ready || !hydrated) return;
        stopRef.current = false;
        pump();
    }, [state.queue.length, ready, hydrated, pump]);

    useEffect(
        () => () => {
            stopRef.current = true;
        },
        [],
    );

    // ── fit runs by itself once a search is done ──
    useEffect(() => {
        const hasBrief = !!(state.sentence.trim() || state.missionId);
        if (!ready || !hydrated || isRunning || !state.autoFit || !target || leads.length === 0 || !(hasBrief || state.fitRequested)) return;
        const queued = new Set([...stateRef.current.queue, ...stateRef.current.held].filter((t) => t.kind === "fit").flatMap((t) => t.leadIds));
        const missing = leads.filter((l) => !stateRef.current.intel[l.id]?.fit && !queued.has(l.id) && !fitInFlight.current.has(l.id)).map((l) => l.id);
        if (missing.length === 0) return;
        const t = setTimeout(() => {
            enqueue(chunks(missing, CHUNK.fit).map((ids) => ({ key: taskKey(), kind: "fit" as const, leadIds: ids })));
        }, 600);
        return () => clearTimeout(t);
    }, [ready, hydrated, isRunning, state.autoFit, state.sentence, state.missionId, state.fitRequested, target, leads, enqueue]);

    // ── public actions ──
    const runColumn = useCallback(
        (column: AiColumn, ids: string[], opts: { redo?: boolean } = {}) => {
            const todo = ids.filter((id) => opts.redo || !stateRef.current.intel[id]?.cells[column.id]);
            if (todo.length === 0) return 0;
            const n = column.where === "known" ? CHUNK.known : CHUNK.column;
            enqueue(chunks(todo, n).map((leadIds) => ({ key: taskKey(), kind: "column" as const, colId: column.id, leadIds })), `col:${column.id}`, todo);
            return todo.length;
        },
        [enqueue],
    );

    const addColumn = useCallback((column: AiColumn) => commit((s) => ({ ...s, columns: [...s.columns.filter((c) => c.id !== column.id), column] })), [commit]);

    const removeColumn = useCallback(
        (id: string) =>
            commit((s) => {
                const intel = Object.fromEntries(
                    Object.entries(s.intel).map(([k, v]) => {
                        const cells = { ...v.cells };
                        delete cells[id];
                        return [k, { ...v, cells }];
                    }),
                );
                const asked = { ...s.asked };
                delete asked[`col:${id}`];
                return {
                    ...s,
                    columns: s.columns.filter((c) => c.id !== id),
                    queue: s.queue.filter((t) => t.colId !== id),
                    held: s.held.filter((t) => t.colId !== id),
                    intel,
                    asked,
                };
            }),
        [commit],
    );

    const findContacts = useCallback(
        (ids: string[]) => {
            const todo = ids.filter((id) => !stateRef.current.intel[id]?.contactsAt);
            if (todo.length) enqueue(chunks(todo, CHUNK.contacts).map((leadIds) => ({ key: taskKey(), kind: "contacts" as const, leadIds })), "contacts", todo);
            return todo.length;
        },
        [enqueue],
    );

    const findSignals = useCallback(
        (ids: string[]) => {
            const todo = ids.filter((id) => !stateRef.current.intel[id]?.webSignalsAt);
            if (todo.length) enqueue(chunks(todo, CHUNK.signals).map((leadIds) => ({ key: taskKey(), kind: "signals" as const, leadIds })), "signals", todo);
            return todo.length;
        },
        [enqueue],
    );

    /** Try a column on a few companies now (the « Essai sur 10 » of the dialog). */
    const trialColumn = useCallback(
        async (column: AiColumn, ids: string[]): Promise<Record<string, AiCell>> => {
            const s = stateRef.current;
            const rows = ids.map((id) => leadsRef.current.get(id)).filter((l): l is SourcedLead => !!l);
            const left = column.where === "web" ? Math.max(0, s.budget - s.used) : rows.length;
            const picked = rows.slice(0, left);
            if (picked.length === 0) throw new Error(`Plafond atteint : ${s.budget} recherches web. Augmentez-le pour essayer.`);
            if (column.where === "web") commit((x) => ({ ...x, used: x.used + picked.length }));
            const out: Record<string, AiCell> = {};
            const parts = chunks(picked, column.where === "known" ? CHUNK.known : CHUNK.column);
            await Promise.all(
                [0, 1].map(async (lane) => {
                    for (let i = lane; i < parts.length; i += 2) {
                        const res = await post<Record<string, AiCell>>("/api/prospects/sourcing/ask", { column, leads: parts[i] });
                        Object.assign(out, res);
                    }
                }),
            );
            patchIntel(Object.fromEntries(Object.entries(out).map(([id, cell]) => [id, (prev: LeadIntel) => ({ ...prev, cells: { ...prev.cells, [column.id]: cell } })])));
            return out;
        },
        [commit, patchIntel],
    );

    const setBudget = useCallback(
        (budget: number) => commit((s) => ({ ...s, budget, notice: null, queue: budget > s.used ? [...s.held, ...s.queue] : s.queue, held: budget > s.used ? [] : s.held })),
        [commit],
    );

    const resume = useCallback(() => commit((s) => ({ ...s, notice: null, queue: [...s.held, ...s.queue], held: [] })), [commit]);

    const stop = useCallback(() => commit((s) => ({ ...s, held: [...s.held, ...s.queue.filter((t) => t.kind !== "fit")], queue: s.queue.filter((t) => t.kind === "fit") })), [commit]);

    const setBrief = useCallback((brief: Partial<Brief>) => commit((s) => ({ ...s, ...brief, autoFit: true, fitRequested: false })), [commit]);

    const clearNotice = useCallback(() => commit((s) => ({ ...s, notice: null })), [commit]);

    const rescore = useCallback(() => {
        commit((s) => ({
            ...s,
            autoFit: true,
            fitRequested: true,
            notice: null,
            queue: s.queue.filter((t) => t.kind !== "fit"),
            intel: Object.fromEntries(Object.entries(s.intel).map(([k, v]) => [k, { ...v, fit: undefined }])),
        }));
    }, [commit]);

    // ── import: answers written on the company ──
    const extrasFor = useCallback((lead: SourcedLead): Record<string, string | number> => {
        const s = stateRef.current;
        const i = s.intel[lead.id];
        const out: Record<string, string | number> = {};
        if (!i) {
            const free = allSignals(lead);
            if (free.length) out["Signaux"] = free.map((x) => (x.detail ? `${x.label} (${x.detail})` : x.label)).join(", ");
            return out;
        }
        if (i.fit) {
            out["Fit IA"] = `${i.fit.grade} ${i.fit.score}`;
            if (i.fit.reasons.length) out["Pourquoi appeler"] = i.fit.reasons.join(" ; ");
        }
        if (i.angle) out["Accroche"] = i.angle;
        const signals = allSignals(lead, i);
        if (signals.length) out["Signaux"] = signals.map((x) => (x.detail ? `${x.label} (${x.detail})` : x.label)).join(", ").slice(0, 600);
        for (const c of s.columns) {
            const cell = i.cells[c.id];
            if (cell?.value) out[c.label] = cell.source ? `${cell.value} (source : ${cell.source.url})`.slice(0, 1000) : cell.value;
        }
        if (i.companyEmail) out["email"] = i.companyEmail;
        return out;
    }, []);

    /** Before import: write the « Accroche » of every company that has something to say. */
    const prepareImport = useCallback(
        async (rows: SourcedLead[], onProgress?: (done: number, total: number) => void) => {
            const s = stateRef.current;
            const todo = rows.filter((l) => {
                const i = s.intel[l.id];
                return !i?.angle && (i?.fit || allSignals(l, i).length || Object.values(i?.cells ?? {}).some((c) => c.value));
            });
            if (todo.length === 0 || !target) return;
            let done = 0;
            for (const part of chunks(todo, 25)) {
                const items = part.map((lead) => {
                    const i = stateRef.current.intel[lead.id];
                    const answers: Record<string, string> = {};
                    for (const c of stateRef.current.columns) {
                        const v = i?.cells[c.id]?.value;
                        if (v) answers[c.label.slice(0, 80)] = v.slice(0, 400);
                    }
                    return {
                        lead,
                        reasons: i?.fit?.reasons,
                        signals: allSignals(lead, i).map((x) => (x.detail ? `${x.label} (${x.detail})` : x.label).slice(0, 200)).slice(0, 6),
                        answers,
                    };
                });
                try {
                    const res = await post<Record<string, string>>("/api/prospects/sourcing/angle", { missionId: s.missionId ?? undefined, target, items });
                    patchIntel(Object.fromEntries(Object.entries(res).map(([id, angle]) => [id, { angle }])));
                } catch {
                    // The import goes on without an opener; the SDR still gets fit and signals.
                    return;
                }
                done += part.length;
                onProgress?.(done, todo.length);
            }
        },
        [patchIntel, target],
    );

    const progress = useCallback(
        (key: string) => {
            const ids = state.asked[key] ?? [];
            const done =
                key === "contacts"
                    ? ids.filter((id) => state.intel[id]?.contactsAt).length
                    : key === "signals"
                      ? ids.filter((id) => state.intel[id]?.webSignalsAt).length
                      : ids.filter((id) => state.intel[id]?.cells[key.slice(4)]).length;
            return { done, total: ids.length };
        },
        [state.asked, state.intel],
    );

    // A lead is « en cours » for a job when it was asked, has no answer yet and is not held by the cap.
    const askedSets = useMemo(() => Object.fromEntries(Object.entries(state.asked).map(([k, ids]) => [k, new Set(ids)])), [state.asked]);
    const heldSet = useMemo(() => new Set(state.held.flatMap((t) => t.leadIds.map((id) => `${jobKey(t)}|${id}`))), [state.held]);
    const pendingFor = useCallback(
        (key: string, id: string) => {
            if (!askedSets[key]?.has(id) || heldSet.has(`${key}|${id}`)) return false;
            const i = state.intel[id];
            if (key === "contacts") return !i?.contactsAt;
            if (key === "signals") return !i?.webSignalsAt;
            return !i?.cells[key.slice(4)];
        },
        [askedSets, heldSet, state.intel],
    );

    const fitPending = fitActive > 0 || state.queue.some((t) => t.kind === "fit");
    const busy = active > 0 || state.queue.length > 0;

    return {
        ...state,
        target,
        busy,
        fitPending,
        heldCount: state.held.reduce((n, t) => n + t.leadIds.length, 0),
        queuedWeb: state.queue.filter((t) => isWebTask(t, state.columns)).reduce((n, t) => n + t.leadIds.length, 0),
        setBrief,
        addColumn,
        removeColumn,
        runColumn,
        trialColumn,
        findContacts,
        findSignals,
        setBudget,
        resume,
        stop,
        rescore,
        clearNotice,
        extrasFor,
        prepareImport,
        progress,
        pendingFor,
    };
}

export type SourcingAi = ReturnType<typeof useSourcingAi>;
