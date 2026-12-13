"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Download, Sparkles } from "@/components/icons";
import { Button, Switch } from "@/components/ui";
import { BOARD_CARD, useCountUp } from "@/components/ui/board";
import { ViewTabs } from "@/components/workspace/Workspace";
import { detectColumns, detectHistory, guessResult, headerKey } from "@/lib/import/columns";
import { companiesKept, planImport, reachOf, type DuplicateChoice, type ImportPlan, type KnownCompanies } from "@/lib/import/plan";
import type { ColumnMapping } from "@/lib/import/rows";
import { BRIEF_MAX_COLUMNS, RESULT_WORDS_MAX, briefColumns, countChanges, mergeSmartColumns, readSmartHistory, readSmartResults, type SmartColumnsAnswer } from "@/lib/import/smart";
import { STATUS_FILTER_OPTIONS } from "@/lib/statuses/catalog";
import type { ImportTable } from "@/lib/import/table";
import { cn } from "@/lib/utils";
import { api, findKnown, type Destination, type ListOption, type MissionOption } from "./api";
import { ColumnList } from "./ColumnList";
import { DestinationSection } from "./DestinationSection";
import { DuplicatesSection } from "./DuplicatesSection";
import { HistoryDrawer } from "./HistoryDrawer";
import { NO_HISTORY, NOT_IMPORTED, summarizeHistory, withSuggestions, type HistorySettings } from "./history";
import { Choice, PanelSection, TEXT_ACTION } from "./parts";
import { ProspectPreview } from "./ProspectPreview";
import { downloadCsv, num, plural, suggestListName, type ImportSource } from "./source";
import type { ImportRequest } from "./useImportRun";

type View = "prospects" | "columns" | "rejected";
const SAMPLE = 200;
const PHONES = ["contact.phone", "contact.additionalPhones", "company.phone", "company.additionalPhones"];
const NO_PLAN: ImportPlan = { companies: [], rejected: [], mergedLines: 0, repairedPhones: 0 };
const RESULT_CODES: ReadonlySet<string> = new Set(STATUS_FILTER_OPTIONS.map((o) => o.value));

/** What the small model answers; `ai` is false when it could not be reached. */
type SmartReading = { ai: boolean } & Partial<SmartColumnsAnswer>;

interface Remembered {
    listName: string;
    importedAt: string | null;
    mappings: ColumnMapping[];
}

/** Show the prospects first, unless the file leaves a question only the manager can answer. */
function firstView(table: ImportTable): View {
    const found = detectColumns(table.headers, table.rows.slice(0, SAMPLE)).map((m) => m.targetField);
    return found.includes("company.name") && found.some((t) => PHONES.includes(t)) ? "prospects" : "columns";
}

/** The lines left out, as a file the manager can complete and import again. */
export function downloadRejected(table: ImportTable, plan: ImportPlan, fileName: string) {
    downloadCsv(`${suggestListName(fileName)} (lignes écartées).csv`, [
        ["Ligne", "Raison", ...table.headers],
        ...plan.rejected.map((r) => [String(r.line), r.reason, ...table.headers.map((_, i) => table.rows[r.index][i] ?? "")]),
    ]);
}

export interface ReviewResult {
    request: ImportRequest;
    table: ImportTable;
    plan: ImportPlan;
}

/**
 * Step 2, on one screen: what the file gives (left), where it goes (right).
 * Everything has an answer already; the manager corrects instead of filling in.
 */
export function ReviewStep({
    source,
    initialMissionId,
    initialListId,
    headingRef,
    error,
    onStart,
}: {
    source: ImportSource;
    initialMissionId: string;
    initialListId: string;
    headingRef?: Ref<HTMLHeadingElement>;
    error?: string;
    onStart: (result: ReviewResult) => void;
}) {
    // ── The file ─────────────────────────────────
    const [sheet, setSheet] = useState(0);
    const table = source.sheets[sheet].table;
    const automatic = useMemo(() => detectColumns(table.headers, table.rows.slice(0, SAMPLE)), [table]);
    /** What the manager changed; null while the proposal stands. */
    const [edited, setEdited] = useState<ColumnMapping[] | null>(null);
    const [ignoreMemory, setIgnoreMemory] = useState(false);

    const memory = useQuery({
        queryKey: ["import-memory", table.headers],
        queryFn: () => api<Remembered | null>("/api/lists/import/memory", { json: { headers: table.headers } }),
        staleTime: Infinity,
        retry: false,
    });
    const remembered = useMemo(() => {
        if (!memory.data) return null;
        const byHeader = new Map(memory.data.mappings.map((m) => [headerKey(m.csvColumn), m.targetField]));
        const next = automatic.map((m) => ({ ...m, targetField: byHeader.get(headerKey(m.csvColumn)) ?? m.targetField }));
        const same = next.every((m, i) => m.targetField === automatic[i].targetField);
        return same || !next.some((m) => m.targetField === "company.name") ? null : next;
    }, [memory.data, automatic]);
    const fromMemory = Boolean(remembered) && !ignoreMemory;

    // A small model reads the file a second time. The rules answer at once and stay if it says nothing.
    const brief = useMemo(() => briefColumns(table.headers, table.rows), [table]);
    const [ignoreAi, setIgnoreAi] = useState(false);
    const reading = useQuery({
        queryKey: ["import-smart", brief],
        queryFn: () =>
            api<SmartReading>("/api/import/smart-map", {
                json: { task: "columns", columns: brief, rows: table.rows.length, rules: automatic.slice(0, BRIEF_MAX_COLUMNS).map((m) => m.targetField) },
            }),
        enabled: memory.isFetched && !fromMemory,
        staleTime: Infinity,
        retry: false,
    });
    const smart = useMemo(() => {
        const answer = reading.data;
        if (!answer?.ai || !answer.columns) return null;
        const next = mergeSmartColumns(table.headers, table.rows, automatic, { columns: answer.columns, history: answer.history });
        return { answer: { columns: answer.columns, history: answer.history }, mappings: next, changes: countChanges(automatic, next) };
    }, [reading.data, table, automatic]);
    const aiOn = Boolean(smart) && !ignoreAi && !fromMemory;
    const mappings = edited ?? (fromMemory && remembered ? remembered : aiOn && smart ? smart.mappings : automatic);

    // Changing a column must stay instant on a 20 000-line file: the count follows.
    const current = useMemo(() => ({ table, mappings }), [table, mappings]);
    const settled = useDeferredValue(current);
    const stale = settled !== current;
    const hasName = mappings.some((m) => m.targetField === "company.name");
    const hasPhone = mappings.some((m) => PHONES.includes(m.targetField));
    const plan = useMemo(
        () => (settled.mappings.some((m) => m.targetField === "company.name") ? planImport(settled.table, settled.mappings) : NO_PLAN),
        [settled],
    );

    const [view, setView] = useState<View>(() => firstView(table));
    const shownView: View = view === "rejected" && plan.rejected.length === 0 ? "prospects" : view;

    // ── Where it goes ────────────────────────────
    const [mode, setMode] = useState<"new" | "existing">(initialListId ? "existing" : "new");
    const [destination, setDestination] = useState<Destination>({
        missionId: initialMissionId,
        listId: initialListId,
        name: suggestListName(source.name),
        replace: false,
    });
    const missions = useQuery({
        queryKey: ["import-missions"],
        queryFn: () => api<MissionOption[]>("/api/missions?statuses=ACTIVE,PAUSED,DRAFT&limit=500"),
        staleTime: 60_000,
    });
    // One mission only: nothing to choose.
    const missionId = destination.missionId || (missions.data?.length === 1 ? missions.data[0].id : "");
    const lists = useQuery({
        queryKey: ["import-lists", missionId],
        queryFn: () => api<ListOption[]>(`/api/lists?missionId=${encodeURIComponent(missionId)}&limit=200`),
        enabled: Boolean(missionId),
        staleTime: 60_000,
    });
    const to: Destination = { ...destination, missionId, listId: mode === "existing" ? destination.listId : "" };
    const mission = missions.data?.find((m) => m.id === missionId);
    const listName = mode === "new" ? destination.name.trim() : (lists.data?.find((l) => l.id === to.listId)?.name ?? "");

    // ── Companies the CRM already has ────────────
    const [picked, setPicked] = useState<DuplicateChoice | null>(null);
    const [pickedSkip, setPickedSkip] = useState<boolean | null>(null);
    const [scope, setScope] = useState<"list" | "mission">("mission");
    const intoExisting = mode === "existing" && !to.replace;
    const choice: DuplicateChoice = to.replace ? "smart_merge" : (picked ?? (intoExisting ? "smart_merge" : "skip"));
    // Completing a list touches the people already called too; starting a new one leaves them alone.
    const skipWorked = !to.replace && (pickedSkip ?? !intoExisting);

    const [check, setCheck] = useState<{ of: string; plan: ImportPlan; known: KnownCompanies | null; failed: boolean } | null>(null);
    const [attempt, setAttempt] = useState(0);
    const target = plan.companies.length > 0 && (mode === "existing" ? to.listId : missionId) ? [missionId, to.listId, to.replace, scope].join("|") : "";
    const where = useRef(to);
    useEffect(() => {
        where.current = to;
    });
    useEffect(() => {
        if (!target) return;
        const abort = new AbortController();
        const settle = (known: KnownCompanies | null) => {
            if (!abort.signal.aborted) setCheck({ of: target, plan, known, failed: !known });
        };
        const timer = setTimeout(() => {
            findKnown(plan.companies, where.current, scope, abort.signal).then(settle, () => settle(null));
        }, 250);
        return () => {
            clearTimeout(timer);
            abort.abort();
        };
    }, [target, plan, scope, attempt]);
    const checked = check && check.of === target && check.plan === plan ? check : null;
    const checking = Boolean(target) && !checked;
    const known = checked?.known ?? null;

    const kept = useMemo(() => companiesKept(plan, known, choice, skipWorked), [plan, known, choice, skipWorked]);
    const reach = useMemo(() => reachOf(kept), [kept]);

    // ── Past calls ───────────────────────────────
    const detected = useMemo(
        () =>
            detectHistory(table.headers, table.rows.slice(0, SAMPLE), mappings) ??
            (aiOn && smart ? readSmartHistory(table.headers, table.rows, mappings, smart.answer) : null),
        [table, mappings, aiOn, smart],
    );
    const [history, setHistory] = useState<HistorySettings | null>(null);
    const [historyOpen, setHistoryOpen] = useState(false);
    const past = useMemo<HistorySettings>(() => history ?? { ...NO_HISTORY, columns: detected ?? {} }, [history, detected]);
    const counted = useMemo(() => summarizeHistory(table, past), [table, past]);
    // The words the rules cannot read go to the small model; the manager's own choices always win.
    const unread = useMemo(
        () => counted.statuses.filter((s) => !guessResult(s.value)).slice(0, RESULT_WORDS_MAX).map((s) => ({ w: s.value, n: s.count })),
        [counted.statuses],
    );
    const meanings = useQuery({
        queryKey: ["import-smart-results", unread],
        queryFn: async () => {
            const answer = await api<{ ai: boolean; results?: Record<string, unknown> }>("/api/import/smart-map", { json: { task: "results", words: unread } });
            return answer.ai ? readSmartResults(unread.map((u) => u.w), answer.results, RESULT_CODES) : null;
        },
        enabled: (past.enabled || historyOpen) && unread.length > 0,
        staleTime: Infinity,
        retry: false,
    });
    const summary = useMemo(() => (meanings.data ? withSuggestions(counted, meanings.data) : counted), [counted, meanings.data]);
    const readByAi = summary.statuses.filter((s) => s.suggested).length;
    const pastCalls = summary.statuses.reduce((n, s) => n + s.count, 0);
    const missionSdrs = mission?.sdrAssignments.map((a) => a.sdr) ?? [];
    const sdrId = past.sdrId || (missionSdrs.length === 1 ? missionSdrs[0].id : "");
    const sdrs = useQuery({
        queryKey: ["import-sdrs"],
        queryFn: () => api<{ users: { id: string; name: string }[] }>("/api/users?role=SDR,BUSINESS_DEVELOPER&status=active&limit=200"),
        enabled: past.enabled || historyOpen,
        staleTime: 60_000,
        select: (d) => d.users,
    });

    // ── Start ────────────────────────────────────
    const [tried, setTried] = useState(false);
    const missionRef = useRef<HTMLSelectElement>(null);
    const nameRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLSelectElement>(null);
    const historyRef = useRef<HTMLButtonElement>(null);
    const errors = {
        mission: missionId ? undefined : "Choisissez la mission qui recevra ces prospects.",
        name: mode === "new" && !destination.name.trim() ? "Donnez un nom à la liste." : undefined,
        list: mode === "existing" && !to.listId ? "Choisissez la liste à compléter." : undefined,
        history: !past.enabled
            ? undefined
            : summary.statuses.length === 0
              ? "Indiquez la colonne qui donne le résultat des appels."
              : summary.undecided > 0
                ? `Précisez le sens de ${plural(summary.undecided, "résultat")}.`
                : !sdrId
                  ? "Indiquez qui a passé ces appels."
                  : undefined,
    };
    const nothing = hasName && !stale && reach.prospects === 0;

    const submit = () => {
        setTried(true);
        if (!hasName) return setView("columns");
        if (errors.mission) return missionRef.current?.focus();
        if (errors.list) return listRef.current?.focus();
        if (errors.name) return nameRef.current?.focus();
        if (errors.history) return historyRef.current?.focus();
        if (nothing) return;
        const rejected = new Set(plan.rejected.map((r) => r.index));
        onStart({
            table,
            plan,
            request: {
                headers: table.headers,
                rows: table.rows.filter((_, i) => !rejected.has(i)),
                fields: {
                    mappings: JSON.stringify(mappings),
                    importType: mappings.some((m) => m.targetField.startsWith("contact.")) ? "companies-contacts" : "companies-only",
                    duplicateStrategy: choice,
                    duplicateScope: to.replace ? "list" : scope,
                    whenAlreadyWorkedOn: skipWorked ? "skip" : "add_anyway",
                    importActions: String(past.enabled),
                    ...(past.enabled && {
                        actionColumnMode: past.mode === "several" ? "multi-column" : "single",
                        actionColumnMapping: JSON.stringify(past.columns),
                        actionColumnGroups: JSON.stringify(past.mode === "several" ? past.groups : []),
                        statusMappings: JSON.stringify(
                            summary.statuses.filter((s) => s.result !== NOT_IMPORTED).map((s) => ({ csvValue: s.value, actionResult: s.result, count: s.count })),
                        ),
                        channelMappings: JSON.stringify(summary.channels.map((c) => ({ csvValue: c.value, channel: c.channel, count: c.count }))),
                        assignedSdrId: sdrId,
                    }),
                },
                target: mode === "existing" ? { listId: to.listId, ...(to.replace && { replaceList: "true" }) } : { missionId, listName: destination.name.trim() },
            },
        });
    };

    const chooseSheet = (i: number) => {
        setSheet(i);
        setEdited(null);
        setIgnoreMemory(false);
        setIgnoreAi(false);
        setHistory(null);
        setView(firstView(source.sheets[i].table));
    };

    const figure = useCountUp(reach.callable);
    const notes = [
        table.headerless && "Aucune ligne de titres trouvée, les colonnes portent un numéro",
        plan.repairedPhones > 0 && `${plural(plan.repairedPhones, "numéro remis", "numéros remis")} en forme`,
        plan.mergedLines > 0 && plural(plan.mergedLines, "ligne en double réunie", "lignes en double réunies"),
        !edited && aiOn && smart && smart.changes > 0 && `${plural(smart.changes, "colonne ajustée", "colonnes ajustées")} par l'IA`,
    ].filter((n): n is string => Boolean(n));

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto grid w-full max-w-[1320px] gap-4 px-4 py-4 sm:px-6 sm:py-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
                    <section className={cn(BOARD_CARD, "min-w-0 overflow-clip")} aria-labelledby="import-result">
                        <div className="px-4 pt-5 sm:px-5">
                            <h2 id="import-result" ref={headingRef} tabIndex={-1} className="outline-none">
                                {hasName ? (
                                    <>
                                        <span className="block text-[14px] font-medium leading-5 text-ink-3">Prospects à appeler</span>
                                        <span className="mt-1 flex flex-wrap items-baseline gap-x-3">
                                            {/* The moving figure is for the eye; the true one is read. */}
                                            <span className="text-[36px] font-medium leading-10 tracking-[-0.025em] text-ink tabular-nums" aria-hidden>
                                                {num(Math.round(figure))}
                                            </span>
                                            <span className="sr-only">{num(reach.callable)}</span>
                                            <span className="text-[13px] font-normal text-ink-3">
                                                sur {plural(reach.prospects, "prospect")}, dans {plural(reach.companies, "société")}
                                            </span>
                                        </span>
                                    </>
                                ) : (
                                    <>
                                        <span className="block text-[18px] font-semibold tracking-[-0.015em] text-ink">Quelle colonne donne le nom de la société ?</span>
                                        <span className="mt-1 block text-[13px] font-normal text-ink-3">
                                            C&apos;est la seule indispensable. Choisissez « Nom de la société » en face de la bonne colonne.
                                        </span>
                                    </>
                                )}
                            </h2>
                            {hasName && !hasPhone && (
                                <p className="mt-3 flex items-start gap-2 rounded-panel bg-warning-soft px-3 py-2.5 text-[13px] leading-relaxed text-warning-ink">
                                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                                    <span>
                                        Aucun numéro de téléphone reconnu : personne ne pourra être appelé.{" "}
                                        {shownView !== "columns" && (
                                            <button type="button" onClick={() => setView("columns")} className={cn(TEXT_ACTION, "text-warning-ink underline")}>
                                                Vérifier les colonnes
                                            </button>
                                        )}
                                    </span>
                                </p>
                            )}
                            {hasName && notes.length > 0 && <p className="mt-2 text-[12.5px] leading-relaxed text-ink-3">{notes.join(", ")}.</p>}
                            {source.sheets.length > 1 && (
                                <Choice label="Feuille du fichier" className="mt-4 max-w-sm" value={sheet} onChange={(e) => chooseSheet(Number(e.target.value))}>
                                    {source.sheets.map((s, i) => (
                                        <option key={s.name} value={i}>{`${s.name} (${plural(s.table.rows.length, "ligne")})`}</option>
                                    ))}
                                </Choice>
                            )}
                            <div className="-mx-4 mt-4 border-b border-line px-4 sm:-mx-5 sm:px-5">
                                <ViewTabs<View>
                                    label="Contenu du fichier"
                                    value={shownView}
                                    onChange={setView}
                                    tabs={[
                                        { id: "prospects", label: "Prospects" },
                                        { id: "columns", label: "Colonnes", count: mappings.filter((m) => m.targetField).length },
                                        ...(plan.rejected.length > 0 ? [{ id: "rejected" as const, label: "Lignes écartées", count: plan.rejected.length }] : []),
                                    ]}
                                />
                            </div>
                        </div>

                        <div className="pt-4">
                            {shownView === "prospects" &&
                                (hasName && reach.prospects > 0 ? (
                                    <ProspectPreview key={sheet} companies={kept} reach={reach} known={known} />
                                ) : (
                                    <p className="px-5 pb-10 pt-6 text-center text-[13px] text-ink-3">
                                        {!hasName ? (
                                            <>
                                                L&apos;aperçu apparaîtra dès que la colonne du nom sera choisie.{" "}
                                                <button type="button" onClick={() => setView("columns")} className={TEXT_ACTION}>
                                                    Choisir la colonne
                                                </button>
                                            </>
                                        ) : plan.companies.length > 0 ? (
                                            "Toutes les sociétés de ce fichier sont déjà dans le CRM."
                                        ) : (
                                            "Aucune ligne n'a de nom de société."
                                        )}
                                    </p>
                                ))}
                            {shownView === "columns" && (
                                <>
                                    {remembered && !edited && (
                                        <p className="mx-4 mb-4 rounded-panel bg-surface-2 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-2 sm:mx-5">
                                            {ignoreMemory ? "Colonnes reconnues automatiquement." : `Mêmes choix que pour la liste « ${memory.data?.listName} », qui avait les mêmes colonnes.`}{" "}
                                            <button type="button" onClick={() => setIgnoreMemory(!ignoreMemory)} className={TEXT_ACTION}>
                                                {ignoreMemory ? "Reprendre les choix d'avant" : "Revenir à la détection automatique"}
                                            </button>
                                        </p>
                                    )}
                                    {!edited && !fromMemory && (smart || reading.isFetching) && (
                                        <div className="mx-4 mb-4 rounded-panel bg-surface-2 px-3 py-2.5 sm:mx-5" aria-live="polite">
                                            <Switch
                                                size="sm"
                                                checked={!ignoreAi}
                                                onChange={(on) => setIgnoreAi(!on)}
                                                label={
                                                    <span className="inline-flex items-center gap-1.5 text-[13px]">
                                                        <Sparkles className="size-3.5 text-ink-3" aria-hidden />
                                                        Relecture par l&apos;IA
                                                    </span>
                                                }
                                                description={
                                                    !smart
                                                        ? "Lecture du fichier en cours."
                                                        : ignoreAi
                                                          ? "Coupée : les colonnes suivent la détection simple."
                                                          : smart.changes > 0
                                                            ? `${plural(smart.changes, "colonne ajustée", "colonnes ajustées")} d'après les titres et les valeurs. Vérifiez avant d'importer.`
                                                            : "Rien à changer : la détection était bonne."
                                                }
                                            />
                                        </div>
                                    )}
                                    {edited && (
                                        <p className="mb-3 px-4 text-right sm:px-5">
                                            <button type="button" onClick={() => setEdited(null)} className={TEXT_ACTION}>
                                                Annuler mes changements
                                            </button>
                                        </p>
                                    )}
                                    <ColumnList key={sheet} table={table} mappings={mappings} onChange={setEdited} />
                                </>
                            )}
                            {shownView === "rejected" && (
                                <div>
                                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4 sm:px-5">
                                        <p className="max-w-[52ch] text-[13px] leading-relaxed text-ink-2">
                                            Ces lignes n&apos;ont pas de nom de société. Complétez-les dans le fichier téléchargé, puis importez-le dans la même liste.
                                        </p>
                                        <Button size="sm" variant="secondary" leftIcon={<Download className="size-4" />} onClick={() => downloadRejected(table, plan, source.name)}>
                                            Télécharger ces lignes
                                        </Button>
                                    </div>
                                    <ul className="divide-y divide-line-subtle border-t border-line-subtle">
                                        {plan.rejected.slice(0, 100).map((r) => (
                                            <li key={r.index} className="flex gap-4 px-4 py-2.5 text-[13px] sm:px-5">
                                                <span className="w-20 shrink-0 tabular-nums text-ink-3">Ligne {r.line}</span>
                                                <span className="min-w-0 break-words text-ink-2">{settled.table.rows[r.index].filter(Boolean).slice(0, 5).join(", ")}</span>
                                            </li>
                                        ))}
                                    </ul>
                                    {plan.rejected.length > 100 && (
                                        <p className="border-t border-line-subtle px-5 py-3 text-[12px] text-ink-3">Les 100 premières. Le fichier téléchargé les contient toutes.</p>
                                    )}
                                </div>
                            )}
                        </div>
                    </section>

                    <aside className={cn(BOARD_CARD, "min-w-0")} aria-label="Réglages de l'import">
                        <DestinationSection
                            value={{ ...destination, missionId }}
                            onChange={setDestination}
                            mode={mode}
                            onMode={setMode}
                            missions={missions.data}
                            missionsFailed={missions.isError}
                            lists={missionId ? lists.data : undefined}
                            errors={tried ? errors : {}}
                            missionRef={missionRef}
                            nameRef={nameRef}
                            listRef={listRef}
                        />
                        {!to.replace && target && (
                            <DuplicatesSection
                                plan={plan}
                                known={known}
                                loading={checking}
                                failed={Boolean(checked?.failed)}
                                onRetry={() => {
                                    setCheck(null);
                                    setAttempt(attempt + 1);
                                }}
                                choice={choice}
                                onChoice={setPicked}
                                skipWorked={skipWorked}
                                onSkipWorked={setPickedSkip}
                                scope={scope}
                                onScope={setScope}
                                intoExisting={intoExisting}
                            />
                        )}
                        <PanelSection title="Appels déjà passés">
                            {detected || past.enabled ? (
                                <>
                                    <Switch
                                        size="sm"
                                        checked={past.enabled}
                                        onChange={(enabled) => setHistory({ ...past, enabled })}
                                        label={<span className="text-[13px]">Les reprendre dans l&apos;historique</span>}
                                        description={
                                            pastCalls === 0
                                                ? undefined
                                                : past.enabled
                                                  ? `${plural(summary.calls, "appel")} à reprendre.${readByAi > 0 ? ` ${plural(readByAi, "résultat lu", "résultats lus")} par l'IA, à vérifier.` : ""}`
                                                  : `Ce fichier en contient ${num(pastCalls)}.`
                                        }
                                    />
                                    {past.enabled && (
                                        <div className="mt-3">
                                            <Button
                                                ref={historyRef}
                                                size="sm"
                                                variant="secondary"
                                                fullWidth
                                                onClick={() => setHistoryOpen(true)}
                                                aria-describedby={errors.history ? "history-error" : undefined}
                                            >
                                                {errors.history ? "Préciser les appels" : "Vérifier les appels"}
                                            </Button>
                                            {errors.history && (
                                                <p id="history-error" className={cn("mt-1.5 text-[12px]", tried ? "font-medium text-danger-ink" : "text-ink-3")}>
                                                    {errors.history}
                                                </p>
                                            )}
                                        </div>
                                    )}
                                </>
                            ) : (
                                <p className="text-[13px] leading-relaxed text-ink-3">
                                    Aucun trouvé dans ce fichier.{" "}
                                    <button
                                        type="button"
                                        className={TEXT_ACTION}
                                        onClick={() => {
                                            setHistory({ ...past, enabled: true });
                                            setHistoryOpen(true);
                                        }}
                                    >
                                        Indiquer les colonnes
                                    </button>
                                </p>
                            )}
                        </PanelSection>
                    </aside>
                </div>
            </div>

            <div className="shrink-0 border-t border-line bg-surface px-4 py-3 sm:px-6">
                <div role="alert">
                    {(error || (tried && nothing)) && (
                        <p className="mb-2 text-right text-[13px] font-medium text-danger-ink">{error ?? "Rien de nouveau à importer. Changez le choix des doublons, ou la destination."}</p>
                    )}
                </div>
                <div className="flex items-center justify-end gap-4">
                    <p className="hidden min-w-0 flex-1 truncate text-right text-[13px] text-ink-3 sm:block">
                        {checking
                            ? "Recherche des doublons"
                            : checked?.failed
                              ? "Doublons non comptés ici, ils seront traités pendant l'import."
                              : mission && `Vers ${listName ? `« ${listName} »` : "une liste à choisir"}, mission ${mission.name}`}
                    </p>
                    <Button className="w-full tabular-nums sm:w-auto" onClick={submit} isLoading={stale || checking} rightIcon={<ArrowRight className="size-4" aria-hidden />}>
                        {hasName ? `Importer ${plural(reach.prospects, "prospect")}` : "Importer"}
                    </Button>
                </div>
            </div>

            <HistoryDrawer
                open={historyOpen}
                onClose={() => setHistoryOpen(false)}
                headers={table.headers}
                value={{ ...past, sdrId }}
                onChange={setHistory}
                summary={summary}
                sdrs={sdrs.data ?? missionSdrs}
            />
        </div>
    );
}
