"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
    ArrowLeft, Bell, Download, ListPlus, Loader2, Map as MapIcon, Pencil, RotateCcw, ScanSearch, Sparkles, Table, Target, Users, X,
} from "@/components/icons";
import { AiMark, Button, Callout, PageHeader, SegmentedControl, Select } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { SOURCE_BY_ID } from "@/lib/sourcing/catalog";
import { AI_BUDGETS, SIGNAL_BY_ID, headcountLabel, leadKeys } from "@/lib/sourcing/intel";
import { RunStrip } from "@/components/sourcing/RunStrip";
import { CoveragePanel } from "@/components/sourcing/CoveragePanel";
import { ImportDrawer } from "@/components/sourcing/ImportDrawer";
import { StartScreen, type MissionOption, type Understood } from "@/components/sourcing/StartScreen";
import { ResultsGrid } from "@/components/sourcing/ResultsGrid";
import { ResultsMap } from "@/components/sourcing/ResultsMap";
import { FilterRail } from "@/components/sourcing/FilterRail";
import { CompanyPanel } from "@/components/sourcing/CompanyPanel";
import { AiColumnDialog } from "@/components/sourcing/AiColumnDialog";
import { SaveWatchDialog } from "@/components/sourcing/Watches";
import { exportCsv } from "@/components/sourcing/format";
import { useSourcing } from "@/components/sourcing/useSourcing";
import { useSourcingAi } from "@/components/sourcing/useSourcingAi";
import { useResultFilters, type Sort } from "@/components/sourcing/useResultFilters";
import type { AiColumn, ProvidersStatus, SourcedLead, SourcingWatchView } from "@/lib/sourcing/types";

// ============================================
// /manager/lists/sourcing — an AI research workspace.
// Start: describe the target (or filters, lookalikes, a mission), check
// what the AI understood, launch. Workspace: every source merged and
// checked against the CRM, scored A/B/C, with AI columns, a contact
// waterfall and signals, filtered on the left, then pushed into a list
// with everything the AI found written on each company for the SDR.
// ============================================

const SORTS: { value: Sort; label: string }[] = [
    { value: "fit", label: "Meilleur fit d'abord" },
    { value: "complete", label: "Plus complètes d'abord" },
    { value: "rating", label: "Mieux notées d'abord" },
    { value: "name", label: "Par nom" },
];

/** Web searches above this ask for a confirmation first. */
const CONFIRM_ABOVE = 50;

const needsContacts = (l: SourcedLead) => !l.phone || !l.contacts.some((c) => c.email && (c.firstName || c.lastName));

export default function SourcingPage() {
    const s = useSourcing();
    const ai = useSourcingAi({ leads: s.leads, ranAt: s.ranAt, ranQuery: s.ranQuery, isRunning: s.isRunning, hydrated: s.hydrated, updateLeads: s.updateLeads });
    const f = useResultFilters(s.leads, s.matches, ai.intel);

    const [providers, setProviders] = useState<ProvidersStatus | null>(null);
    const [missions, setMissions] = useState<MissionOption[]>([]);
    const [watches, setWatches] = useState<SourcingWatchView[] | null>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [view, setView] = useState<"table" | "map">("table");
    const [editing, setEditing] = useState(false);
    const [openId, setOpenId] = useState<string | null>(null);
    const [columnOpen, setColumnOpen] = useState(false);
    const [watchOpen, setWatchOpen] = useState(false);
    const [importOpen, setImportOpen] = useState(false);
    const [importAll, setImportAll] = useState(false);
    const [watchName, setWatchName] = useState<string | null>(null);

    const loadWatches = useCallback(() => {
        fetch("/api/prospects/sourcing/watches")
            .then((r) => r.json())
            .then((j) => setWatches(j.success ? j.data : []))
            .catch(() => setWatches([]));
    }, []);

    useEffect(() => {
        fetch("/api/prospects/sourcing/providers")
            .then((r) => r.json())
            .then((j) => j.success && setProviders(j.data))
            .catch(() => {});
        fetch("/api/missions?isActive=true&limit=100")
            .then((r) => r.json())
            .then((j) => j.success && Array.isArray(j.data) && setMissions(j.data))
            .catch(() => {});
        loadWatches();
    }, [loadWatches]);

    const hasRun = Object.keys(s.runs).length > 0 || s.leads.length > 0;
    const showStart = s.hydrated && (!hasRun || editing);
    const budgetLeft = Math.max(0, ai.budget - ai.used);
    // The selection only ever holds companies the table shows: changing a
    // filter drops the hidden ones, so "61 affichées" can't become "201 sélectionnées".
    useEffect(() => {
        setSelected((prev) => {
            if (prev.size === 0) return prev;
            const visible = new Set(f.rows.map((r) => r.id));
            let dropped = false;
            const next = new Set<string>();
            prev.forEach((id) => (visible.has(id) ? next.add(id) : (dropped = true)));
            return dropped ? next : prev;
        });
    }, [f.rows]);
    const selectedLeads = useMemo(() => f.rows.filter((l) => selected.has(l.id)), [f.rows, selected]);
    const scope = selectedLeads.length ? selectedLeads : f.rows;
    const openLead = openId ? (s.leads.find((l) => l.id === openId) ?? null) : null;
    const multiSource = s.leads.filter((l) => l.sources.length > 1).length;

    const confirmCost = (n: number, what: string) =>
        n <= CONFIRM_ABOVE || window.confirm(`${what} : ${n} recherches web sur ${budgetLeft} restantes. Continuer ?`);

    const startOver = () => {
        setSelected(new Set());
        setOpenId(null);
        setWatchName(null);
        f.clear();
        s.reset();
        setEditing(false);
    };

    const launch = (u: Understood) => {
        const patch = { ...u.query, headcount: u.query.headcount };
        ai.setBrief({
            sentence: u.sentence,
            missionId: u.missionId,
            missionName: u.missionName,
            signalsWanted: u.signals,
            excludeKnown: u.excludeKnown,
            notes: u.notes,
            traits: u.traits,
            references: u.references,
        });
        f.clear();
        if (u.excludeKnown) f.set({ crm: "new" });
        setSelected(new Set());
        setWatchName(null);
        setEditing(false);
        void s.run({ patch });
    };

    const runFilters = () => {
        ai.setBrief({ sentence: "", missionId: null, missionName: null, signalsWanted: [], excludeKnown: false, notes: [], traits: undefined, references: undefined });
        f.clear();
        setSelected(new Set());
        setWatchName(null);
        setEditing(false);
        void s.run();
    };

    const openWatch = async (w: SourcingWatchView) => {
        try {
            const res = await fetch(`/api/prospects/sourcing/watches/${w.id}`);
            const json = await res.json();
            if (!json.success) return;
            const leads = json.data.newLeads as SourcedLead[];
            const mission = missions.find((m) => m.id === w.missionId);
            ai.setBrief({ sentence: w.sentence ?? "", missionId: w.missionId, missionName: mission?.name ?? null, signalsWanted: [], excludeKnown: false, notes: [] });
            f.clear();
            setSelected(new Set());
            setEditing(false);
            setWatchName(w.name);
            s.setSources(w.sources);
            s.openResults(leads, w.query, w.sources, w.id);
        } catch {
            // The list stays as it was.
        }
    };

    const markSeen = async () => {
        if (!s.watchId) return;
        await fetch(`/api/prospects/sourcing/watches/${s.watchId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seen: true }) }).catch(() => null);
        setWatchName(null);
        loadWatches();
    };

    const findContacts = (rows: SourcedLead[]) => {
        const ids = rows.filter((l) => needsContacts(l) && !ai.intel[l.id]?.contactsAt).map((l) => l.id);
        if (ids.length && confirmCost(ids.length, "Contacts")) ai.findContacts(ids);
    };
    const findSignals = (rows: SourcedLead[]) => {
        const ids = rows.filter((l) => !ai.intel[l.id]?.webSignalsAt).map((l) => l.id);
        if (ids.length && confirmCost(ids.length, "Signaux")) ai.findSignals(ids);
    };
    const runColumn = (c: AiColumn, rows: SourcedLead[]) => {
        const ids = rows.filter((l) => !ai.intel[l.id]?.cells[c.id]).map((l) => l.id);
        if (c.where === "web" && !confirmCost(ids.length, c.label)) return;
        ai.runColumn(c, ids);
    };

    const webWanted = ai.signalsWanted.filter((id) => SIGNAL_BY_ID[id]?.web);
    const signalsToFind = webWanted.length ? s.leads.filter((l) => !ai.intel[l.id]?.webSignalsAt).length : 0;

    return (
        <div className="space-y-6 pb-28">
            <PageHeader
                eyebrow={
                    <Link href="/manager/lists" className="inline-flex items-center gap-1 hover:text-ink">
                        <ArrowLeft className="size-3.5" /> Listes
                    </Link>
                }
                title="Sourcing"
                subtitle="Décrivez la cible, l'IA cherche, note et enrichit les sociétés, puis vous les versez dans une liste."
                icon={<ScanSearch />}
                actions={
                    hasRun && !s.isRunning ? (
                        <Button variant="secondary" onClick={startOver}>
                            <RotateCcw className="size-4" /> Nouvelle recherche
                        </Button>
                    ) : null
                }
            />

            {showStart && (
                <>
                    {editing && (
                        <button type="button" onClick={() => setEditing(false)} className={cn("inline-flex items-center gap-1.5 text-sm font-semibold text-primary-700 hover:underline", FOCUS_RING)}>
                            <ArrowLeft className="size-4" /> Retour aux {s.leads.length.toLocaleString("fr-FR")} résultats
                        </button>
                    )}
                    <StartScreen
                        query={s.query}
                        sources={s.sources}
                        providers={providers}
                        isRunning={s.isRunning}
                        missions={missions}
                        watches={watches}
                        onQueryChange={s.setQuery}
                        onSourcesChange={s.setSources}
                        onRun={runFilters}
                        onLaunch={launch}
                        onOpenWatch={(w) => void openWatch(w)}
                        onWatchesChange={loadWatches}
                    />
                </>
            )}

            {hasRun && !editing && (
                <>
                    {/* What was searched */}
                    <section className="flex flex-wrap items-start justify-between gap-4 rounded-card border border-line bg-surface px-6 py-5 shadow-card">
                        <div className="min-w-0 space-y-2">
                            {watchName ? (
                                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                                    <Bell className="size-4 text-accent" /> Veille « {watchName} » : {s.leads.length.toLocaleString("fr-FR")} nouvelle{s.leads.length > 1 ? "s" : ""} société
                                    {s.leads.length > 1 ? "s" : ""}
                                </p>
                            ) : ai.sentence ? (
                                <p className="flex items-start gap-2 text-base font-medium text-ink">
                                    <AiMark className="mt-1 size-4 shrink-0 text-accent" /> {ai.sentence}
                                </p>
                            ) : null}
                            <div className="flex flex-wrap items-center gap-1.5">
                                {s.ranQuery?.activities.map((a) => <Tag key={a.label}>{a.label}</Tag>)}
                                {s.ranQuery?.locations.map((l) => <Tag key={l}>{l}</Tag>)}
                                {headcountLabel(s.ranQuery?.headcount) && <Tag>{headcountLabel(s.ranQuery?.headcount)}</Tag>}
                                <span className="px-1 text-xs text-ink-4">sur {s.sources.map((x) => SOURCE_BY_ID[x].short).join(", ")}</span>
                            </div>
                            {(ai.missionName || ai.traits?.length) && (
                                <p className="flex flex-wrap items-center gap-x-3 text-xs text-ink-3">
                                    {ai.missionName && (
                                        <span className="inline-flex items-center gap-1">
                                            <Target className="size-3.5" /> Fit noté pour « {ai.missionName} »
                                        </span>
                                    )}
                                    {ai.traits?.length ? <span>Points communs : {ai.traits.join(", ")}</span> : null}
                                </p>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {watchName && (
                                <Button variant="ghost" size="sm" onClick={() => void markSeen()}>
                                    Marquer comme vues
                                </Button>
                            )}
                            <Button variant="secondary" size="sm" onClick={() => setEditing(true)} disabled={s.isRunning}>
                                <Pencil className="size-4" /> Modifier
                            </Button>
                            {!s.watchId && (
                                <Button variant="secondary" size="sm" onClick={() => setWatchOpen(true)} disabled={s.isRunning || !s.ranQuery}>
                                    <Bell className="size-4" /> Enregistrer en veille
                                </Button>
                            )}
                        </div>
                    </section>

                    <RunStrip runs={s.runs} onCancelGmaps={s.cancelGmaps} />
                    <CoveragePanel
                        run={s.runs.gmaps}
                        isRunning={s.isRunning}
                        onDigDeeper={(patch) => void s.run({ append: true, patch: { ...s.ranQuery, ...patch }, sources: ["gmaps"] })}
                    />

                    {s.leads.length > 0 && (
                        <section aria-label="Résumé des résultats" className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
                            <Stat label="Sociétés uniques" value={s.leads.length} detail={multiSource ? `${multiSource} fusionnées entre sources` : "Après fusion des sources"} />
                            <Stat
                                label="Fit A"
                                value={f.counts.scored ? f.counts.fit.A : null}
                                detail={
                                    ai.fitPending ? (
                                        <span className="inline-flex items-center gap-1">
                                            <Loader2 className="size-3 animate-spin" /> Notation en cours, {f.counts.scored} sur {s.leads.length}
                                        </span>
                                    ) : f.counts.scored ? (
                                        `${f.counts.fit.B} en B, ${f.counts.fit.C} en C`
                                    ) : (
                                        <button type="button" onClick={ai.rescore} disabled={s.isRunning} className={cn("font-semibold text-primary-700 hover:underline", FOCUS_RING)}>
                                            Noter le fit
                                        </button>
                                    )
                                }
                                accent
                            />
                            <Stat label="Avec un numéro" value={f.counts.reach.phone} detail={`${f.counts.reach.mobile} avec un mobile`} />
                            <Stat label="Décideur nommé" value={f.counts.reach.person} detail={`${f.counts.reach.email} avec son email`} />
                            <Stat label="Déjà au CRM" value={f.counts.known} detail="Signalées, pas importées deux fois" />
                            <div className="rounded-panel border border-line bg-surface px-4 py-3 shadow-2xs">
                                <p className="flex items-center gap-1 text-xs font-medium text-ink-3">
                                    <AiMark className="size-3 text-accent" /> Recherches web
                                </p>
                                <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
                                    {ai.used.toLocaleString("fr-FR")}
                                    <span className="text-sm font-medium text-ink-4"> / {ai.budget.toLocaleString("fr-FR")}</span>
                                </p>
                                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                                    <div className={cn("h-full rounded-full", budgetLeft === 0 ? "bg-warning" : "bg-accent")} style={{ width: `${Math.min(100, (ai.used / ai.budget) * 100)}%` }} />
                                </div>
                                <label className="mt-1.5 flex items-center gap-1 text-2xs text-ink-4">
                                    Plafond
                                    <select
                                        value={ai.budget}
                                        onChange={(e) => ai.setBudget(Number(e.target.value))}
                                        className="rounded bg-transparent font-semibold text-ink-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                                    >
                                        {[...new Set([...AI_BUDGETS, ai.budget])].sort((a, b) => a - b).map((b) => (
                                            <option key={b} value={b}>
                                                {b.toLocaleString("fr-FR")}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>
                        </section>
                    )}

                    {ai.notice && (
                        <Callout
                            tone="warning"
                            title="IA en pause"
                            action={
                                <div className="flex gap-2">
                                    {ai.heldCount > 0 && budgetLeft === 0 && (
                                        <Button size="sm" onClick={() => ai.setBudget(AI_BUDGETS.find((b) => b > ai.budget) ?? ai.budget * 2)}>
                                            Passer à {(AI_BUDGETS.find((b) => b > ai.budget) ?? ai.budget * 2).toLocaleString("fr-FR")}
                                        </Button>
                                    )}
                                    {ai.heldCount > 0 && budgetLeft > 0 && (
                                        <Button size="sm" onClick={ai.resume}>
                                            Reprendre ({ai.heldCount})
                                        </Button>
                                    )}
                                    <Button size="sm" variant="ghost" onClick={ai.clearNotice}>
                                        Fermer
                                    </Button>
                                </div>
                            }
                        >
                            {ai.notice}
                        </Callout>
                    )}

                    {!s.isRunning && signalsToFind > 0 && !ai.asked.signals?.length && (
                        <Callout
                            tone="info"
                            title={`Vous avez demandé : ${webWanted.map((id) => SIGNAL_BY_ID[id].label.toLowerCase()).join(", ")}`}
                            action={
                                <Button size="sm" onClick={() => findSignals(s.leads)}>
                                    Chercher sur {Math.min(signalsToFind, budgetLeft)} sociétés
                                </Button>
                            }
                        >
                            Ce signal se lit sur le web : une recherche par société, sur le plafond de {ai.budget.toLocaleString("fr-FR")}.
                        </Callout>
                    )}

                    {s.leads.length > 0 && (
                        <div className="grid items-start gap-6 lg:grid-cols-[248px_minmax(0,1fr)]">
                            <aside className="lg:sticky lg:top-4 lg:max-h-[calc(100vh-32px)] lg:overflow-y-auto lg:pr-1">
                                <FilterRail f={f} />
                            </aside>

                            <main className="min-w-0 space-y-3">
                                <div className="flex flex-wrap items-center gap-2">
                                    <SegmentedControl<"table" | "map">
                                        ariaLabel="Vue"
                                        size="sm"
                                        value={view}
                                        onChange={setView}
                                        options={[
                                            { value: "table", label: "Tableau", icon: Table },
                                            { value: "map", label: "Carte", icon: MapIcon },
                                        ]}
                                    />
                                    <p className="px-2 text-sm text-ink-3 tabular-nums">
                                        <span className="font-semibold text-ink">{f.rows.length.toLocaleString("fr-FR")}</span>
                                        {f.rows.length !== s.leads.length && ` sur ${s.leads.length.toLocaleString("fr-FR")}`} société{f.rows.length > 1 ? "s" : ""}
                                    </p>
                                    <div className="ml-auto flex flex-wrap items-center gap-2">
                                        <div className="w-52">
                                            <Select options={SORTS} value={f.filters.sort} onChange={(v) => f.set({ sort: v as Sort })} />
                                        </div>
                                        <Button variant="secondary" size="sm" onClick={() => setColumnOpen(true)} disabled={s.isRunning}>
                                            <Sparkles className="size-4" /> Colonne IA
                                        </Button>
                                        <Button variant="secondary" size="sm" onClick={() => findContacts(scope)} disabled={s.isRunning || budgetLeft === 0} title={selectedLeads.length ? "Sur la sélection" : "Sur les sociétés affichées"}>
                                            <Users className="size-4" /> Contacts
                                        </Button>
                                        <Button variant="secondary" size="sm" onClick={() => findSignals(scope)} disabled={s.isRunning || budgetLeft === 0} title={selectedLeads.length ? "Sur la sélection" : "Sur les sociétés affichées"}>
                                            <Target className="size-4" /> Signaux
                                        </Button>
                                        <Button variant="ghost" size="sm" onClick={() => exportCsv(f.rows, s.matches, ai.intel, ai.columns)} aria-label="Exporter en CSV" title="Exporter en CSV">
                                            <Download className="size-4" />
                                        </Button>
                                        <Button
                                            size="sm"
                                            onClick={() => {
                                                setImportAll(true);
                                                setImportOpen(true);
                                            }}
                                            disabled={s.isRunning}
                                        >
                                            <ListPlus className="size-4" /> Créer une liste
                                        </Button>
                                    </div>
                                </div>
                                {ai.busy && (
                                    <p className="flex items-center gap-2 text-xs text-ink-3" aria-live="polite">
                                        <Loader2 className="size-3.5 animate-spin" />
                                        L&apos;IA travaille ({ai.queuedWeb} recherches web en attente). Vous pouvez quitter la page : le travail reprend au retour.
                                        <button type="button" onClick={ai.stop} className={cn("font-semibold text-primary-700 hover:underline", FOCUS_RING)}>
                                            Arrêter
                                        </button>
                                    </p>
                                )}

                                {view === "table" ? (
                                    <ResultsGrid
                                        rows={f.rows}
                                        matches={s.matches}
                                        intel={ai.intel}
                                        signalsById={f.signalsById}
                                        columns={ai.columns}
                                        selected={selected}
                                        onSelectedChange={setSelected}
                                        onOpen={setOpenId}
                                        fitPending={ai.fitPending}
                                        pendingFor={ai.pendingFor}
                                        onRunColumn={(c) => runColumn(c, f.rows)}
                                        onRemoveColumn={ai.removeColumn}
                                        progress={ai.progress}
                                    />
                                ) : (
                                    <ResultsMap counts={f.counts.deptMap} picked={f.filters.depts} onToggle={f.toggleDept} />
                                )}
                            </main>
                        </div>
                    )}

                    {s.leads.length === 0 && s.isRunning && <RunningPlaceholder />}

                    {s.leads.length === 0 && !s.isRunning && (
                        <div className="rounded-card border border-line bg-surface px-6 py-14 text-center shadow-card">
                            <p className="text-base font-semibold text-ink">{s.watchId ? "Rien de nouveau depuis la dernière relance" : "Aucune société trouvée"}</p>
                            <p className="mx-auto mt-1 max-w-md text-sm text-ink-3">
                                {s.watchId
                                    ? "La veille se relancera à sa prochaine date."
                                    : "Élargissez la zone (département plutôt que ville), passez en profondeur Approfondi, essayez un autre intitulé d'activité ou ajoutez une source."}
                            </p>
                            {!s.watchId && (
                                <Button variant="secondary" className="mt-4" onClick={() => setEditing(true)}>
                                    <Pencil className="size-4" /> Modifier la recherche
                                </Button>
                            )}
                        </div>
                    )}
                </>
            )}

            {/* Selection bar */}
            {selectedLeads.length > 0 && !showStart && (
                <div className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-4">
                    <div className="pointer-events-auto flex w-full max-w-3xl items-center gap-2 rounded-card bg-inverse py-2.5 pl-5 pr-2.5 text-inverse-ink shadow-overlay animate-ds-enter">
                        <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold tabular-nums">
                                {selectedLeads.length.toLocaleString("fr-FR")} société{selectedLeads.length > 1 ? "s" : ""} sélectionnée{selectedLeads.length > 1 ? "s" : ""}
                            </div>
                            <div className="truncate text-xs text-inverse-ink-2 tabular-nums">
                                {selectedLeads.filter((l) => l.phone).length} avec un numéro
                                {(() => {
                                    const known = selectedLeads.filter((l) => s.matches[l.id]).length;
                                    return known ? `, ${known} déjà au CRM` : "";
                                })()}
                                , {selectedLeads.filter((l) => ai.intel[l.id]?.fit?.grade === "A").length} en fit A
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => findContacts(selectedLeads)}
                            disabled={budgetLeft === 0}
                            className={cn("hidden h-9 items-center gap-1.5 rounded-control px-3 text-sm font-medium text-inverse-ink-2 hover:bg-inverse-raised hover:text-inverse-ink disabled:opacity-45 sm:inline-flex", FOCUS_RING)}
                        >
                            <Users className="size-4" /> Contacts
                        </button>
                        <button
                            type="button"
                            onClick={() => setSelected(new Set())}
                            aria-label="Vider la sélection"
                            className={cn("inline-flex size-9 items-center justify-center rounded-control text-inverse-ink-2 hover:bg-inverse-raised hover:text-inverse-ink", FOCUS_RING)}
                        >
                            <X className="size-4" />
                        </button>
                        <Button
                            variant="accent"
                            onClick={() => {
                                setImportAll(false);
                                setImportOpen(true);
                            }}
                        >
                            <ListPlus className="size-4" /> Ajouter à une liste
                        </Button>
                    </div>
                </div>
            )}

            <CompanyPanel
                lead={openLead}
                match={openLead ? s.matches[openLead.id] : undefined}
                intel={openLead ? ai.intel[openLead.id] : undefined}
                signals={openLead ? (f.signalsById.get(openLead.id) ?? []) : []}
                columns={ai.columns}
                onClose={() => setOpenId(null)}
                onFindContacts={(id) => ai.findContacts([id])}
                onFindSignals={(id) => ai.findSignals([id])}
                onAsk={(c, id) => ai.runColumn(c, [id])}
                pendingFor={ai.pendingFor}
                budgetLeft={budgetLeft}
            />

            <AiColumnDialog
                open={columnOpen}
                onClose={() => setColumnOpen(false)}
                sample={f.rows}
                selectedCount={selectedLeads.length}
                shownCount={f.rows.length}
                budgetLeft={budgetLeft}
                onTrial={async (c, ids) => {
                    ai.addColumn(c);
                    return ai.trialColumn(c, ids);
                }}
                onRun={(c, where) => {
                    ai.addColumn(c);
                    setColumnOpen(false);
                    runColumn(c, where === "selection" ? selectedLeads : f.rows);
                }}
            />

            <SaveWatchDialog
                open={watchOpen}
                onClose={() => setWatchOpen(false)}
                query={s.ranQuery}
                sources={s.sources}
                sentence={ai.sentence}
                missionId={ai.missionId}
                baselineKeys={() => [...new Set(s.leads.flatMap(leadKeys))]}
                onSaved={() => loadWatches()}
            />

            <ImportDrawer
                open={importOpen}
                onClose={() => {
                    setImportOpen(false);
                    setImportAll(false);
                }}
                leads={importAll ? f.rows : selectedLeads}
                matches={s.matches}
                query={s.ranQuery}
                extrasFor={ai.extrasFor}
                prepare={ai.prepareImport}
                defaultMissionId={ai.missionId}
                onImported={() => {
                    // Imported ones are done and the skipped ones are already in the CRM:
                    // nothing left in the selection is worth keeping.
                    setSelected(new Set());
                    void s.refreshMatches();
                }}
            />
        </div>
    );
}

function Tag({ children }: { children: React.ReactNode }) {
    return <span className="inline-flex h-7 items-center rounded-full bg-primary-50 px-2.5 text-xs font-semibold text-primary-700">{children}</span>;
}

function Stat({ label, value, detail, accent }: { label: string; value: number | null; detail: React.ReactNode; accent?: boolean }) {
    return (
        <div className="rounded-panel border border-line bg-surface px-4 py-3 shadow-2xs">
            <p className={cn("flex items-center gap-1 text-xs font-medium text-ink-3")}>
                {accent && <AiMark className="size-3 text-accent" />}
                {label}
            </p>
            {value == null ? (
                <p className="mt-1 py-1 text-sm font-medium text-ink-4">Non noté</p>
            ) : (
                <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{value.toLocaleString("fr-FR")}</p>
            )}
            <p className="mt-1 text-2xs text-ink-4">{detail}</p>
        </div>
    );
}

function RunningPlaceholder() {
    return (
        <div className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
            <div className="border-b border-line px-5 py-4 text-sm text-ink-3">
                Les résultats s&apos;affichent dès qu&apos;une source répond. Une recherche longue peut être quittée : elle reprendra au retour sur la page.
            </div>
            <div className="divide-y divide-line-subtle">
                {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-4 px-5 py-3.5">
                        <div className="size-9 rounded-control bg-surface-3" />
                        <div className="flex-1 space-y-1.5">
                            <div className="h-3.5 w-1/3 animate-pulse rounded bg-surface-3" />
                            <div className="h-2.5 w-1/5 animate-pulse rounded bg-surface-3" />
                        </div>
                        <div className="h-3 w-24 animate-pulse rounded bg-surface-3" />
                        <div className="h-3 w-32 animate-pulse rounded bg-surface-3" />
                    </div>
                ))}
            </div>
        </div>
    );
}
