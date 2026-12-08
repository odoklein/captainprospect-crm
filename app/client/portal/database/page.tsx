"use client";

// Client portal, Prospects > « Entreprises »: how far the team has gone, then every
// company. The progress card is also the stage filter, so there is no second row of tabs.

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Building2, ChevronRight, Download, Search, SlidersHorizontal } from "@/components/icons";
import { Button, EmptyState, Input, PageHeader, Select, Skeleton } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { CompanyPanel, prefetchHistory, StageDot } from "@/components/client/companies/CompanyPanel";
import { ago, contactName, downloadCompanies, fold, nextStep, STAGE_COLOR, statusColor, statusLabel } from "@/lib/client-portal/companies";
import { PORTAL_STAGE_LABELS, PORTAL_STAGE_ORDER, STAGE_RANK, type PortalCompany, type PortalDatabaseResponse, type PortalStage } from "@/lib/prospection-export/portal-types";
import { cn } from "@/lib/utils";

const SORTS = {
    recent: "Contact le plus récent",
    stage: "Les plus avancées",
    effort: "Les plus travaillées",
    name: "De A à Z",
} as const;
type Sort = keyof typeof SORTS;

const NONE = "none";
const NO_FILTERS = { mission: "", list: "", commercial: "", industry: "", country: "" };
/** Rows drawn first; more come as the reader nears the end. */
const STEP = 60;

const n = (value: number) => value.toLocaleString("fr-FR");
const byFr = (a: string, b: string) => a.localeCompare(b, "fr", { sensitivity: "base" });
const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => !!v))].sort(byFr);
const emptyCounts = (): Record<PortalStage, number> => ({ meeting: 0, opportunity: 0, callback: 0, in_progress: 0, closed: 0, untreated: 0 });
const recent = (a: PortalCompany, b: PortalCompany) => (b.treatment.lastActionAt ?? "").localeCompare(a.treatment.lastActionAt ?? "");
const COMPARE: Record<Sort, (a: PortalCompany, b: PortalCompany) => number> = {
    recent: (a, b) => recent(a, b) || byFr(a.name, b.name),
    stage: (a, b) => STAGE_RANK[b.treatment.stage] - STAGE_RANK[a.treatment.stage] || recent(a, b),
    effort: (a, b) => b.treatment.actionCount - a.treatment.actionCount || recent(a, b),
    name: (a, b) => byFr(a.name, b.name),
};

export default function ClientPortalCompaniesPage() {
    const { data, isError, error, refetch } = useQuery({
        queryKey: ["client", "database"],
        queryFn: async ({ signal }): Promise<PortalDatabaseResponse> => {
            const res = await fetch("/api/client/database", { cache: "no-store", signal });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) throw new Error(json?.error ?? "Réessayez dans un instant.");
            return json.data;
        },
        // Opened again: the last state shows at once and refreshes behind.
        gcTime: 30 * 60_000,
        refetchOnWindowFocus: false,
        retry: 1,
    });

    return (
        <div className="mx-auto w-full max-w-[1200px] space-y-4 pb-10">
            {data && data.companies.length > 0 ? <Companies data={data} /> : (
                <>
                    <PageHeader title="Entreprises" subtitle="L'avancement de chaque entreprise de votre cible." className="mb-0" />
                    {data ? (
                        <EmptyState icon={Building2} title="Vos entreprises arrivent" description="Dès que l'équipe aura préparé votre liste, vous suivrez ici chaque entreprise." />
                    ) : isError ? (
                        <EmptyState icon={AlertTriangle} title="Vos entreprises n'ont pas pu être chargées" description={error.message} action={<Button onClick={() => void refetch()}>Réessayer</Button>} />
                    ) : <Loading />}
                </>
            )}
        </div>
    );
}

function Companies({ data }: { data: PortalDatabaseResponse }) {
    const client = useQueryClient();
    const { companies, lists, commercials } = data;
    const nowMs = Date.parse(data.generatedAt);

    const [typed, setTyped] = useState("");
    const query = fold(useDeferredValue(typed).trim());
    const [stage, setStage] = useState<PortalStage | null>(null);
    const [filters, setFilters] = useState(NO_FILTERS);
    const [showFilters, setShowFilters] = useState(false);
    const [sort, setSort] = useState<Sort>("recent");
    const [openId, setOpenId] = useState<string | null>(null);
    const [shown, setShown] = useState(STEP);
    const searchRef = useRef<HTMLInputElement>(null);
    const hoverTimer = useRef<number | undefined>(undefined);

    const commercialName = useMemo(() => new Map(commercials.map((c) => [c.id, c.name])), [commercials]);
    const haystacks = useMemo(() => new Map(companies.map((c) => [c.id, fold([
        c.name, c.industry, c.country, c.missionName, c.listName, statusLabel(c), ...c.commercialIds.map((id) => commercialName.get(id)),
        ...c.contacts.flatMap((ct) => [ct.firstName, ct.lastName, ct.title, ct.email, ct.phone]),
    ].filter(Boolean).join(" "))])), [companies, commercialName]);

    const facets = useMemo(() => ({
        missions: unique(companies.map((c) => c.missionName)),
        industries: unique(companies.map((c) => c.industry)),
        countries: unique(companies.map((c) => c.country)),
        unassigned: companies.some((c) => c.commercialIds.length === 0),
    }), [companies]);

    const setFilter = (change: Partial<typeof NO_FILTERS>) => { setFilters((f) => ({ ...f, ...change })); setShown(STEP); };
    // A filter that could only say one thing is not offered.
    const menus = [
        { key: "mission" as const, all: "Toutes les missions", options: facets.missions.map((v) => ({ value: v, label: v })), on: (v: string) => setFilter({ mission: v, list: "" }) },
        { key: "list" as const, all: "Toutes les listes", options: lists.filter((l) => !filters.mission || l.missionName === filters.mission).map((l) => ({ value: l.id, label: `${l.name} (${n(l.companyCount)})` })) },
        { key: "commercial" as const, all: "Tous les commerciaux", options: [...commercials.map((c) => ({ value: c.id, label: c.name })), ...(facets.unassigned && commercials.length ? [{ value: NONE, label: "Sans commercial" }] : [])] },
        { key: "industry" as const, all: "Tous les secteurs", options: facets.industries.map((v) => ({ value: v, label: v })) },
        { key: "country" as const, all: "Tous les pays", options: facets.countries.map((v) => ({ value: v, label: v })) },
    ].filter((m) => m.options.length > 1 || filters[m.key]);
    const activeFilters = Object.values(filters).filter(Boolean).length;

    // Everything but the stage, so the progress card can count each one.
    const base = useMemo(() => companies.filter((c) =>
        (!filters.mission || c.missionName === filters.mission) &&
        (!filters.list || c.listId === filters.list) &&
        (!filters.commercial || (filters.commercial === NONE ? c.commercialIds.length === 0 : c.commercialIds.includes(filters.commercial))) &&
        (!filters.industry || c.industry === filters.industry) &&
        (!filters.country || c.country === filters.country) &&
        (!query || (haystacks.get(c.id) ?? "").includes(query)),
    ), [companies, filters, query, haystacks]);
    const rows = useMemo(() => (stage ? base.filter((c) => c.treatment.stage === stage) : [...base]).sort(COMPARE[sort]), [base, stage, sort]);

    const at = openId ? rows.findIndex((c) => c.id === openId) : -1;
    const opened = openId ? companies.find((c) => c.id === openId) : undefined;
    const go = (to: number) => (at >= 0 && rows[to] ? () => {
        setOpenId(rows[to].id);
        setShown((s) => Math.max(s, to + 10));
        window.requestAnimationFrame(() => document.getElementById(`company-${rows[to].id}`)?.scrollIntoView({ block: "nearest" }));
    } : undefined);
    const onPrevious = go(at - 1);
    const onNext = go(at + 1);

    // « / » goes to the search; with a company open, the arrows go to the next one.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement | null;
            if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || el?.closest("input, textarea, select, [contenteditable='true'], [role='listbox'], [role='menu'], [role='radiogroup'], [aria-haspopup]")) return;
            if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); }
            const move = e.key === "ArrowDown" ? onNext : e.key === "ArrowUp" ? onPrevious : undefined;
            if (move) { e.preventDefault(); move(); }
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [onNext, onPrevious]);

    const searching = typed.trim() !== "" || stage !== null || activeFilters > 0;
    const reset = () => { setTyped(""); setStage(null); setFilters(NO_FILTERS); setShown(STEP); };

    return (
        <>
            <PageHeader
                title="Entreprises"
                subtitle="L'avancement de chaque entreprise de votre cible."
                actions={data.canExport && (
                    <Button variant="secondary" size="sm" leftIcon={<Download className="size-4" aria-hidden />} onClick={() => downloadCompanies(rows)} disabled={rows.length === 0} title="Télécharger la liste affichée (CSV, une ligne par contact)">
                        Exporter
                    </Button>
                )}
                className="mb-0"
            />

            <Progress companies={base} stage={stage} onStage={(s) => { setStage(s); setShown(STEP); }} />

            <div className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                        <Input ref={searchRef} type="search" size="md" icon={<Search className="size-4" aria-hidden />} value={typed} onChange={(e) => { setTyped(e.target.value); setShown(STEP); }} placeholder="Entreprise, contact ou statut" aria-label="Rechercher une entreprise" />
                    </div>
                    <div className="flex gap-2">
                        {menus.length > 0 && (
                            <Button variant="secondary" leftIcon={<SlidersHorizontal className="size-4" aria-hidden />} aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>
                                {activeFilters ? `Filtres (${activeFilters})` : "Filtres"}
                            </Button>
                        )}
                        <Select className="min-w-0 flex-1 sm:w-56" value={sort} onChange={(v) => setSort(v as Sort)} options={Object.entries(SORTS).map(([value, label]) => ({ value, label }))} />
                    </div>
                </div>
                {showFilters && (
                    <div role="group" aria-label="Filtres" className="flex animate-ds-enter flex-wrap gap-2">
                        {menus.map((m) => (
                            <Select key={m.key} className="w-full sm:w-52" searchable={m.options.length > 10} value={filters[m.key]} onChange={m.on ?? ((v) => setFilter({ [m.key]: v }))} options={[{ value: "", label: m.all }, ...m.options]} />
                        ))}
                        {activeFilters > 0 && <Button variant="ghost" onClick={() => setFilter(NO_FILTERS)}>Effacer</Button>}
                    </div>
                )}
            </div>

            {rows.length === 0 ? (
                <div className={cn(BOARD_CARD, "animate-ds-enter")}>
                    <EmptyState variant="inline" icon={Search} title="Aucune entreprise trouvée" description="Essayez un autre nom ou un autre filtre." action={<Button variant="secondary" size="sm" onClick={reset}>Effacer les filtres</Button>} />
                </div>
            ) : (
                <section aria-label="Entreprises" className="@container">
                    <p role="status" className="mb-2 px-1 text-[13px] tabular-nums text-ink-3">{n(rows.length)} entreprise{rows.length > 1 ? "s" : ""}{searching && ` sur ${n(companies.length)}`}</p>
                    <ul className={cn(BOARD_CARD, "divide-y divide-line-subtle overflow-hidden")}>
                        {rows.slice(0, shown).map((c) => (
                            <CompanyRow
                                key={c.id}
                                company={c}
                                query={query}
                                open={c.id === openId}
                                nowMs={nowMs}
                                onOpen={() => setOpenId(c.id === openId ? null : c.id)}
                                onHover={(over) => {
                                    window.clearTimeout(hoverTimer.current);
                                    if (over) hoverTimer.current = window.setTimeout(() => prefetchHistory(client, c.id), 140);
                                }}
                            />
                        ))}
                    </ul>
                    {rows.length > shown && <More key={shown} onReach={() => setShown((s) => s + STEP)} />}
                </section>
            )}

            {opened && (
                <CompanyPanel
                    company={opened}
                    exclusion={data.exclusions.find((e) => e.id === opened.exclusionId)}
                    commercials={opened.commercialIds.flatMap((id) => commercialName.get(id) ?? [])}
                    position={at + 1}
                    total={rows.length}
                    nowMs={nowMs}
                    onPrevious={onPrevious}
                    onNext={onNext}
                    onClose={() => setOpenId(null)}
                />
            )}
        </>
    );
}

function Progress({ companies, stage, onStage }: { companies: PortalCompany[]; stage: PortalStage | null; onStage: (stage: PortalStage | null) => void }) {
    const counts = useMemo(() => {
        const out = emptyCounts();
        for (const c of companies) out[c.treatment.stage]++;
        return out;
    }, [companies]);
    const total = companies.length;
    const treated = total - counts.untreated;
    return (
        <section aria-label="Avancement" className={cn(BOARD_CARD, "p-4")}>
            <p className="flex flex-wrap items-baseline gap-x-2 px-1">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-ink">{total ? Math.round((treated / total) * 100) : 0} %</span>
                <span className="text-sm text-ink-2">des entreprises travaillées</span>
                <span className="text-[13px] tabular-nums text-ink-3 sm:ml-auto">{n(treated)} sur {n(total)}</span>
            </p>
            <div aria-hidden className="mx-1 mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-3">
                {PORTAL_STAGE_ORDER.filter((s) => counts[s] > 0).map((s) => (
                    <span key={s} className="min-w-0.5 transition-[flex-grow,opacity] duration-500 ease-out" style={{ flexGrow: counts[s], flexBasis: 0, background: STAGE_COLOR[s], opacity: stage && stage !== s ? 0.25 : 1 }} />
                ))}
            </div>
            <div role="group" aria-label="Filtrer par étape" className="mt-3 grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-6">
                {PORTAL_STAGE_ORDER.map((s) => (
                    <button
                        key={s}
                        type="button"
                        aria-pressed={stage === s}
                        disabled={counts[s] === 0 && stage !== s}
                        onClick={() => onStage(stage === s ? null : s)}
                        className={cn(
                            "rounded-[10px] px-2.5 py-2 text-left outline-none transition-[background-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50",
                            stage === s ? "bg-primary-50 shadow-[inset_0_0_0_1px_var(--ds-primary)]" : "enabled:hover:bg-surface-2",
                        )}
                    >
                        <span className="flex items-center gap-1.5 text-[13px] text-ink-2"><StageDot color={STAGE_COLOR[s]} />{PORTAL_STAGE_LABELS[s]}</span>
                        <span className="mt-0.5 block text-base font-semibold tabular-nums text-ink">{n(counts[s])}</span>
                    </button>
                ))}
            </div>
        </section>
    );
}

function CompanyRow({ company: c, query, open, nowMs, onOpen, onHover }: { company: PortalCompany; query: string; open: boolean; nowMs: number; onOpen: () => void; onHover: (over: boolean) => void }) {
    const t = c.treatment;
    const next = nextStep(t);
    // Found through one of its people: say who, or the result looks wrong.
    const matched = query && !fold(c.name).includes(query) ? c.contacts.find((ct) => fold([ct.firstName, ct.lastName, ct.title, ct.email, ct.phone].filter(Boolean).join(" ")).includes(query)) : undefined;
    const about = matched
        ? [contactName(matched), matched.title].filter(Boolean).join(", ")
        : [c.industry, c.country, c.contacts.length ? `${c.contacts.length} contact${c.contacts.length > 1 ? "s" : ""}` : null].filter(Boolean).join(", ");
    return (
        <li id={`company-${c.id}`} className="scroll-my-24 [contain-intrinsic-size:auto_60px] [content-visibility:auto]">
            <button
                type="button"
                aria-expanded={open}
                onClick={onOpen}
                onPointerEnter={() => onHover(true)}
                onPointerLeave={() => onHover(false)}
                className={cn("group flex w-full items-center gap-4 px-4 py-2.5 text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus", open ? "bg-primary-50" : "hover:bg-surface-2")}
            >
                <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-sm font-medium", c.excludedAt ? "text-ink-3 line-through" : "text-ink")}>{c.name}</span>
                    <span className="block truncate text-[13px] text-ink-3">{about || "Aucun contact"}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-2 @md:hidden"><StageDot color={statusColor(c)} />{statusLabel(c)}</span>
                </span>
                <span className="hidden w-44 shrink-0 items-center gap-2 text-[13px] text-ink-2 @md:flex"><StageDot color={statusColor(c)} /><span className="truncate">{statusLabel(c)}</span></span>
                <span className="hidden w-28 shrink-0 text-right text-[13px] tabular-nums text-ink-3 @3xl:block">{t.actionCount > 0 && `${t.actionCount} tentative${t.actionCount > 1 ? "s" : ""}`}</span>
                <span className="hidden w-36 shrink-0 text-right @2xl:block">
                    <span className="block text-[13px] text-ink-3">{t.lastActionAt ? ago(t.lastActionAt, nowMs) : "Pas encore contactée"}</span>
                    {next && <span className="block text-[13px] font-medium text-ink">{next}</span>}
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
            </button>
        </li>
    );
}

/** Draws the next rows a screen before the end. The button is there for whoever gets to it first. */
function More({ onReach }: { onReach: () => void }) {
    const ref = useRef<HTMLDivElement>(null);
    const reach = useRef(onReach);
    useEffect(() => { reach.current = onReach; }, [onReach]);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) reach.current(); }, { rootMargin: "600px" });
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    return <div ref={ref} className="flex justify-center pt-4"><Button variant="secondary" size="sm" onClick={onReach}>Afficher plus</Button></div>;
}

function Loading() {
    return (
        <div aria-busy="true" aria-label="Chargement des entreprises" className="space-y-4">
            <Skeleton className="h-[148px] rounded-2xl" />
            <Skeleton className="h-10 rounded-[10px]" />
            <div className={cn(BOARD_CARD, "divide-y divide-line-subtle")}>{Array.from({ length: 7 }, (_, i) => <div key={i} className="px-4 py-3"><Skeleton className="h-8" /></div>)}</div>
        </div>
    );
}
