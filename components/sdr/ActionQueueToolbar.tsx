"use client";

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "@/components/icons";
import { Briefcase, ChevronDown, ListChecks, Phone, Search, SlidersHorizontal, X } from "@/components/icons";
import { Kbd, MultiSelect, SegmentedControl } from "@/components/ui";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { singleKeyShortcutsOn, useSingleKeyShortcuts } from "@/lib/sdr/shortcuts";
import {
    countAdvancedFilters,
    hasAnyQueueFilter,
    matchesQueueFilters,
    phonePresence,
    phoneNeedle,
    prepareSearch,
    type LineType,
    type PhoneAvailability,
    type PhoneScope,
    type QueueFilters,
    type QueueRowLike,
    type QueueRowType,
} from "@/lib/sdr-queue/queue-filters";
import {
    REVENUE_BUCKETS,
    SIZE_BUCKETS,
    revenueBucketOf,
    sectorOptions,
    sizeBucketOf,
    type RevenueBucket,
    type SizeBucket,
} from "@/lib/sdr-queue/company-facets";

// Compact filter bar of the SDR action table: context (mission/list) + search
// + type on one line, priority chips + active filters on the second, phone and
// status filters folded into an "advanced" panel.

const PRIORITY_DOT: Record<string, string> = {
    EMAIL_OPENED: "bg-success",
    ABSENT_RDV: "bg-danger",
    CALLBACK: "bg-warning",
    FOLLOW_UP: "bg-info",
    NEW: "bg-success",
    RETRY: "bg-ink-4",
};

const AVAILABILITY_LABELS: Record<Exclude<PhoneAvailability, "">, string> = {
    any: "Avec un numéro",
    contact: "Tél. contact renseigné",
    company: "Standard société renseigné",
    companyOnly: "Standard uniquement (sans tél. contact)",
    both: "Contact + standard",
    none: "Aucun numéro",
};

const SCOPE_LABELS: Record<PhoneScope, string> = { any: "Numéro", contact: "Tél. contact", company: "Standard" };
const LINE_LABELS: Record<Exclude<LineType, "">, string> = { mobile: "Mobile", landline: "Fixe" };

const SELECT =
    "h-9 w-full cursor-pointer appearance-none rounded-control border border-line bg-surface pl-3 pr-8 text-[13px] text-ink shadow-2xs transition-[border-color,box-shadow] hover:bg-surface-2/60 focus:outline-none focus:border-primary-400 focus:ring-4 focus:ring-primary-500/12";

const nf = new Intl.NumberFormat("fr-FR");

interface Option {
    id: string;
    name: string;
}

interface ActionQueueToolbarProps<T extends QueueRowLike> {
    /** Full queue (unfiltered) — used for facet counts. */
    items: T[];
    filteredCount: number;
    filters: QueueFilters;
    onChange: (patch: Partial<QueueFilters>) => void;
    onReset: () => void;
    /** Mission picker in the bar; leave out when the page shows it elsewhere (e.g. its header). */
    missions?: Option[];
    missionId?: string | null;
    onMissionChange?: (id: string) => void;
    lists: Option[];
    listId: string | null;
    onListChange: (id: string | null) => void;
    statusLabels: Record<string, string>;
    priorityLabels: Record<string, { label: string }>;
    channelLabels: Record<string, string>;
    /** View toggle, stats, sync… rendered at the end of the first row. */
    trailing?: ReactNode;
    /** Quiet context next to the result count (e.g. what this session logged). */
    meta?: ReactNode;
    /** Narrow column (the calling cockpit's queue): stacked rows, one-column filters, scrolling chips. */
    compact?: boolean;
}

export function ActionQueueToolbar<T extends QueueRowLike>({
    items,
    filteredCount,
    filters,
    onChange,
    onReset,
    missions,
    missionId,
    onMissionChange,
    lists,
    listId,
    onListChange,
    statusLabels,
    priorityLabels,
    channelLabels,
    trailing,
    meta,
    compact = false,
}: ActionQueueToolbarProps<T>) {
    const searchRef = useRef<HTMLInputElement>(null);
    const advancedCount = countAdvancedFilters(filters);
    const [advancedOpen, setAdvancedOpen] = useState(advancedCount > 0);

    // Compact chip line: which sides hide chips, for the fade cues.
    const chipRowRef = useRef<HTMLDivElement>(null);
    const [chipEdges, setChipEdges] = useState({ start: false, end: false });
    const measureChipsRef = useRef<() => void>(() => {});
    measureChipsRef.current = () => {
        const el = chipRowRef.current;
        if (!el || !compact) return;
        const max = el.scrollWidth - el.clientWidth;
        const start = el.scrollLeft > 1;
        const end = el.scrollLeft < max - 1;
        setChipEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };
    useEffect(() => {
        const el = chipRowRef.current;
        if (!el || !compact) return;
        const measure = () => measureChipsRef.current();
        el.addEventListener("scroll", measure, { passive: true });
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => {
            el.removeEventListener("scroll", measure);
            ro.disconnect();
        };
    }, [compact]);
    // Chips come and go with the filters and their counts: measure again after each render.
    useEffect(() => measureChipsRef.current());

    // "/" focuses the search from anywhere on the page, unless single keys are off (Paramètres > Raccourcis clavier).
    const keysOn = useSingleKeyShortcuts();
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
            if (!singleKeyShortcutsOn()) return;
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
            e.preventDefault();
            searchRef.current?.focus();
            searchRef.current?.select();
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, []);

    // Facet counts: each control counts what it would show if picked.
    const deferred = useDeferredValue(filters);
    const facets = useMemo(() => {
        const search = prepareSearch(deferred.search);
        const type = { contact: 0, company: 0 };
        const priority: Record<string, number> = {};
        let priorityAll = 0;
        let untouched = 0;
        // Quick chips « Avec numéro » / « Sans numéro »: counted as if that filter were off.
        const phones = { any: 0, none: 0 };
        const untouchedFilters = { ...deferred, type: "" as const, priority: "", result: "UNTOUCHED" };
        for (const row of items) {
            if (!row.lastAction && !row.companyLastAction && matchesQueueFilters(row, untouchedFilters, search)) untouched++;
            if (matchesQueueFilters(row, deferred, search, "type")) {
                if (row.contactId) type.contact++;
                else type.company++;
            }
            if (matchesQueueFilters(row, deferred, search, "phoneAvailability")) {
                const { hasContact, hasCompany } = phonePresence(row);
                if (hasContact || hasCompany) phones.any++;
                else phones.none++;
            }
            if (matchesQueueFilters(row, deferred, search, "priority")) {
                priority[row.priority] = (priority[row.priority] ?? 0) + 1;
                priorityAll++;
            }
        }
        return { type, priority, priorityAll, untouched, phones };
    }, [items, deferred]);

    // Company facets (#118): options and counts over the whole queue, so a
    // sector never disappears from the list once another filter is picked.
    const companyFacets = useMemo(() => {
        const sizes: Record<string, number> = {};
        const revenues: Record<string, number> = {};
        for (const row of items) {
            const size = sizeBucketOf(row.company.size);
            if (size) sizes[size] = (sizes[size] ?? 0) + 1;
            const revenue = revenueBucketOf(row.company.revenue);
            if (revenue) revenues[revenue] = (revenues[revenue] ?? 0) + 1;
        }
        return { sectors: sectorOptions(items), sizes, revenues };
    }, [items]);
    const sectorLabel = useMemo(() => new Map(companyFacets.sectors.map((o) => [o.value, o.label])), [companyFacets]);

    const typeOptions: { value: QueueRowType; label: string; count: number }[] = [
        { value: "contact", label: "Contacts", count: facets.type.contact },
        { value: "company", label: "Sociétés", count: facets.type.company },
        { value: "", label: "Tous", count: facets.type.contact + facets.type.company },
    ];

    const priorityChips = Object.entries(priorityLabels)
        .map(([value, { label }]) => ({ value, label, count: facets.priority[value] ?? 0 }))
        .filter((c) => c.count > 0 || c.value === filters.priority);

    const activeChips: { key: string; label: string; clear: Partial<QueueFilters> }[] = [];
    if (filters.result) {
        activeChips.push({
            key: "result",
            label: `Statut : ${filters.result === "UNTOUCHED" ? "Contact et société jamais contactés" : filters.result === "NONE" ? "Aucune action sur cette fiche" : statusLabels[filters.result] ?? filters.result}`,
            clear: { result: "" },
        });
    }
    const excludedResults = filters.excludeResults ?? [];
    if (excludedResults.length > 0) {
        const names = excludedResults.map((code) => statusLabels[code] ?? code);
        activeChips.push({
            key: "excludeResults",
            label: `Sans : ${names.slice(0, 2).join(", ")}${names.length > 2 ? ` +${names.length - 2}` : ""}`,
            clear: { excludeResults: [] },
        });
    }
    if (filters.channel) {
        activeChips.push({ key: "channel", label: `Canal : ${channelLabels[filters.channel] ?? filters.channel}`, clear: { channel: "" } });
    }
    if (phoneNeedle(filters.phone)) {
        activeChips.push({ key: "phone", label: `${SCOPE_LABELS[filters.phoneScope]} : ${filters.phone.trim()}`, clear: { phone: "" } });
    }
    if (filters.lineType) {
        const scope = filters.phoneScope === "any" ? "" : ` (${SCOPE_LABELS[filters.phoneScope].toLowerCase()})`;
        activeChips.push({ key: "line", label: `${LINE_LABELS[filters.lineType]}${scope}`, clear: { lineType: "" } });
    }
    // « any » and « none » have their own quick chips in row 2.
    if (filters.phoneAvailability && filters.phoneAvailability !== "any" && filters.phoneAvailability !== "none") {
        activeChips.push({ key: "avail", label: AVAILABILITY_LABELS[filters.phoneAvailability], clear: { phoneAvailability: "" } });
    }
    const sectors = filters.sectors ?? [];
    if (sectors.length > 0) {
        const first = sectorLabel.get(sectors[0]) ?? sectors[0];
        activeChips.push({ key: "sectors", label: `Secteur : ${first}${sectors.length > 1 ? ` +${sectors.length - 1}` : ""}`, clear: { sectors: [] } });
    }
    if ((filters.sizes ?? []).length > 0) {
        const labels = SIZE_BUCKETS.filter((b) => filters.sizes.includes(b.value)).map((b) => b.label);
        activeChips.push({ key: "sizes", label: `Effectif : ${labels.join(", ")}`, clear: { sizes: [] } });
    }
    if ((filters.revenues ?? []).length > 0) {
        const labels = REVENUE_BUCKETS.filter((b) => filters.revenues.includes(b.value)).map((b) => b.label);
        activeChips.push({ key: "revenues", label: `CA : ${labels.join(", ")}`, clear: { revenues: [] } });
    }

    const anyFilter = hasAnyQueueFilter(filters);
    // The cockpit queue is narrow: no help lines under the fields there.
    const hint = (text: string) => (compact ? undefined : text);

    return (
        <section className={cn(compact ? "" : "rounded-xl border border-line bg-surface")}>
            {/* Row 1 — context, search, type, advanced toggle, page actions */}
            <div className={cn("flex flex-wrap items-center gap-2", compact ? "px-3 pb-2" : "p-2.5")}>
                {missions && onMissionChange && (
                    <ContextSelect
                        icon={Briefcase}
                        label="Mission"
                        value={missionId ?? ""}
                        onChange={onMissionChange}
                        options={missions.map((m) => ({ value: m.id, label: m.name }))}
                    />
                )}
                {(!compact || lists.length > 1) && (
                <ContextSelect
                    icon={ListChecks}
                    className={compact ? "w-full max-w-none basis-full" : undefined}
                    label="Liste"
                    value={listId ?? "all"}
                    onChange={(v) => onListChange(v === "all" ? null : v)}
                    options={[{ value: "all", label: "Toutes les listes" }, ...lists.map((l) => ({ value: l.id, label: l.name }))]}
                />
                )}

                <div className={cn("relative flex-1", compact ? "min-w-0" : "min-w-[240px]")}>
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-4" aria-hidden />
                    <input
                        ref={searchRef}
                        type="search"
                        value={filters.search}
                        onChange={(e) => onChange({ search: e.target.value })}
                        onKeyDown={(e) => {
                            if (e.key === "Escape") {
                                if (filters.search) onChange({ search: "" });
                                else e.currentTarget.blur();
                            }
                        }}
                        placeholder="Nom, société, numéro, email, note…"
                        aria-label="Rechercher un prospect"
                        aria-keyshortcuts={keysOn ? "/" : undefined}
                        className={cn(FIELD_BASE, "h-9 pl-9 pr-10 text-[13px] [&::-webkit-search-cancel-button]:hidden")}
                    />
                    {filters.search ? (
                        <button
                            type="button"
                            onClick={() => {
                                onChange({ search: "" });
                                searchRef.current?.focus();
                            }}
                            aria-label="Effacer la recherche"
                            className={cn("absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:bg-surface-3 hover:text-ink", FOCUS_RING)}
                        >
                            <X className="size-3.5" aria-hidden />
                        </button>
                    ) : keysOn ? (
                        <Kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">/</Kbd>
                    ) : null}
                </div>

                <button
                    type="button"
                    onClick={() => setAdvancedOpen((v) => !v)}
                    aria-expanded={advancedOpen}
                    aria-controls="queue-advanced-filters"
                    title={compact ? "Filtres" : undefined}
                    className={cn(
                        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-control border text-[13px] font-medium shadow-2xs transition-colors",
                        compact ? "px-2.5" : "px-3",
                        FOCUS_RING,
                        advancedOpen || advancedCount > 0
                            ? "border-primary-300 bg-primary-50 text-primary-700"
                            : "border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
                    )}
                >
                    <SlidersHorizontal className="size-3.5" aria-hidden />
                    <span className={compact ? "sr-only" : undefined}>Filtres</span>
                    {advancedCount > 0 && (
                        <span className="grid min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[10px] font-bold leading-[18px] text-primary-fg tabular-nums">
                            {advancedCount}
                        </span>
                    )}
                    {!compact && <ChevronDown className={cn("size-3.5 transition-transform", advancedOpen && "rotate-180")} aria-hidden />}
                </button>

                {trailing && <div className="ml-auto flex flex-wrap items-center gap-1.5">{trailing}</div>}
            </div>

            {/* Advanced — phone, line type, status, channel */}
            {advancedOpen && (
                <div
                    id="queue-advanced-filters"
                    className={cn(
                        "grid gap-3 border-t border-line-subtle bg-surface-2/60 px-3 py-3",
                        compact ? "grid-cols-2 gap-2 py-2.5" : "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.1fr)_minmax(0,0.8fr)]",
                    )}
                >
                    <FilterField label="Qui appeler" className={compact ? "col-span-2" : "sm:col-span-2 xl:col-span-5"}>
                        <div className="flex flex-wrap items-center gap-2">
                            <SegmentedControl<QueueRowType>
                                ariaLabel="Type de cible"
                                value={filters.type}
                                onChange={(type) => onChange({ type })}
                                options={typeOptions}
                            />

                            <button
                                type="button"
                                aria-pressed={filters.result === "UNTOUCHED"}
                                title="Aucune action enregistrée sur le contact ni sur sa société, par aucun membre de l’équipe. Affiche les contacts et les sociétés."
                                onClick={() => onChange(filters.result === "UNTOUCHED" ? { result: "" } : { result: "UNTOUCHED", type: "", priority: "" })}
                                className={cn("inline-flex h-9 items-center gap-2 rounded-control border px-3 text-[13px] font-medium transition-colors", FOCUS_RING,
                                    filters.result === "UNTOUCHED" ? "border-primary-300 bg-primary-50 text-primary-700" : "border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink")}
                            >
                                Jamais contactés <span className="text-xs tabular-nums">{nf.format(facets.untouched)}</span>
                            </button>
                        </div>
                    </FilterField>

                    {/* Compact: the search box already matches every number, secondary ones included. */}
                    {!compact && (
                    <FilterField label="Numéro de téléphone" className="sm:col-span-2 xl:col-span-1">
                        <div className="flex items-center gap-1.5">
                            <div className="relative min-w-0 flex-1">
                                <Phone className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-4" aria-hidden />
                                <input
                                    type="text"
                                    inputMode="tel"
                                    value={filters.phone}
                                    onChange={(e) => onChange({ phone: e.target.value })}
                                    placeholder="06 12 34… ou +33 2…"
                                    aria-label="Numéro de téléphone"
                                    className={cn(FIELD_BASE, "h-9 pl-8 pr-2 font-mono text-[13px] tabular-nums")}
                                />
                            </div>
                            <SegmentedControl<PhoneScope>
                                ariaLabel="Numéro à comparer"
                                size="sm"
                                value={filters.phoneScope}
                                onChange={(phoneScope) => onChange({ phoneScope })}
                                options={[
                                    { value: "any", label: "Tous" },
                                    { value: "contact", label: "Contact" },
                                    { value: "company", label: "Société" },
                                ]}
                            />
                        </div>
                    </FilterField>
                    )}

                    <FilterField label="Type de ligne" hint={hint("Mobile = 06 / 07 (+33 6 / +33 7), le reste en fixe. Avec « Tous », on juge le numéro affiché.")}>

                        <SegmentedControl<LineType>
                            ariaLabel="Type de ligne"
                            fullWidth
                            value={filters.lineType}
                            onChange={(lineType) => onChange({ lineType })}
                            options={[
                                { value: "", label: "Toutes" },
                                { value: "mobile", label: "Mobile" },
                                { value: "landline", label: "Fixe" },
                            ]}
                        />
                    </FilterField>

                    <FilterField label="Numéro renseigné">
                        {(ids) => (
                        <NativeSelect
                            {...ids}
                            value={filters.phoneAvailability}
                            onChange={(v) => onChange({ phoneAvailability: v as PhoneAvailability })}
                            options={[{ value: "", label: "Peu importe" }, ...Object.entries(AVAILABILITY_LABELS).map(([value, label]) => ({ value, label }))]}
                        />
                        )}
                    </FilterField>

                    <FilterField label="Dernier statut">
                        {(ids) => (
                        <NativeSelect
                            {...ids}
                            value={filters.result}
                            onChange={(result) => onChange({ result })}
                            options={[
                                { value: "", label: "Tous" },
                                { value: "NONE", label: "Aucune action sur cette fiche" },
                                { value: "UNTOUCHED", label: "Contact et société jamais contactés" },
                                ...Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
                            ]}
                        />
                        )}
                    </FilterField>

                    <FilterField label="Exclure ces statuts" className={compact ? "col-span-2" : undefined} hint={hint("Masque les fiches dont le dernier statut est l'un de ceux choisis (refus, faux numéro…).")}>
                        <MultiSelect
                            value={filters.excludeResults ?? []}
                            onChange={(v) => onChange({ excludeResults: v })}
                            placeholder="Aucun statut exclu"
                            options={Object.entries(statusLabels).map(([value, label]) => ({ value, label }))}
                        />
                    </FilterField>

                    {!compact && (
                    <FilterField label="Canal">
                        {(ids) => (
                        <NativeSelect
                            {...ids}
                            value={filters.channel}
                            onChange={(channel) => onChange({ channel })}
                            options={[{ value: "", label: "Tous" }, ...Object.entries(channelLabels).map(([value, label]) => ({ value, label }))]}
                        />
                        )}
                    </FilterField>
                    )}
                </div>
            )}

            {/* Advanced — company facets: sector, headcount, revenue (#118). Combine with
                « Type de ligne : Mobile » for "CA + secteur + mobile" lists. */}
            {advancedOpen && (
                <div className={cn("grid gap-3 border-t border-line-subtle bg-surface-2/60 px-3 py-3", compact ? "grid-cols-2 gap-2 py-2.5" : "sm:grid-cols-3")}>
                    <FilterField label="Secteur" className={compact ? "col-span-2" : undefined} hint={hint("Plusieurs secteurs possibles : une société d'un des secteurs choisis.")}>
                        <MultiSelect
                            value={sectors}
                            onChange={(v) => onChange({ sectors: v })}
                            placeholder={companyFacets.sectors.length ? "Tous les secteurs" : "Aucun secteur renseigné"}
                            disabled={companyFacets.sectors.length === 0}
                            options={companyFacets.sectors.map((o) => ({ value: o.value, label: `${o.label} (${nf.format(o.count)})` }))}
                        />
                    </FilterField>
                    <FilterField label="Effectif" hint={hint("Lu dans le champ Effectif de la société, ou dans une colonne importée (Taille, Effectif, Tranche…).")}>
                        <MultiSelect
                            value={filters.sizes ?? []}
                            onChange={(v) => onChange({ sizes: v as SizeBucket[] })}
                            placeholder="Tous les effectifs"
                            options={SIZE_BUCKETS.map((b) => ({ value: b.value, label: `${b.label} (${nf.format(companyFacets.sizes[b.value] ?? 0)})` }))}
                        />
                    </FilterField>
                    <FilterField label="Chiffre d'affaires" hint={hint("Lu dans une colonne importée (CA, Chiffre d'affaires, Revenue…). Une société sans CA renseigné est exclue quand ce filtre est actif.")}>
                        <MultiSelect
                            value={filters.revenues ?? []}
                            onChange={(v) => onChange({ revenues: v as RevenueBucket[] })}
                            placeholder={Object.keys(companyFacets.revenues).length ? "Tous les CA" : "Aucun CA renseigné dans cette file"}
                            options={REVENUE_BUCKETS.map((b) => ({ value: b.value, label: `${b.label} (${nf.format(companyFacets.revenues[b.value] ?? 0)})` }))}
                        />
                    </FilterField>
                </div>
            )}

            {/* Row 2 — priority chips, active filters, result count. Compact: one line that
                scrolls sideways, with a fade on the side that hides more chips. */}
            <div className={cn("relative border-t border-line-subtle", compact && "overflow-hidden")}>
            {compact && (
                <>
                    <span
                        aria-hidden
                        className={cn(
                            "pointer-events-none absolute inset-y-0 left-0 z-10 w-6 bg-gradient-to-r from-surface-2 to-transparent transition-opacity duration-150 motion-reduce:transition-none",
                            chipEdges.start ? "opacity-100" : "opacity-0",
                        )}
                    />
                    <span
                        aria-hidden
                        className={cn(
                            "pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l from-surface-2 to-transparent transition-opacity duration-150 motion-reduce:transition-none",
                            chipEdges.end ? "opacity-100" : "opacity-0",
                        )}
                    />
                </>
            )}
            <div
                ref={chipRowRef}
                className={cn(
                    "flex items-center gap-1.5 px-3 py-2",
                    compact ? "flex-nowrap overflow-x-auto overscroll-x-contain [scrollbar-width:none]" : "flex-wrap",
                )}
            >
                <Chip active={!filters.priority} onClick={() => onChange({ priority: "" })} count={facets.priorityAll}>
                    Toutes
                </Chip>
                {priorityChips.map((c) => (
                    <Chip
                        key={c.value}
                        active={filters.priority === c.value}
                        onClick={() => onChange({ priority: filters.priority === c.value ? "" : c.value })}
                        count={c.count}
                        dot={PRIORITY_DOT[c.value] ?? "bg-ink-4"}
                    >
                        {c.label}
                    </Chip>
                ))}

                {/* A list imported without numbers: split it in one click, call the reachable ones first. */}
                {!compact && (facets.phones.none > 0 || filters.phoneAvailability === "any" || filters.phoneAvailability === "none") && (
                    <>
                        <span className="mx-1 h-4 w-px shrink-0 bg-line" aria-hidden />
                        <Chip
                            active={filters.phoneAvailability === "any"}
                            onClick={() => onChange({ phoneAvailability: filters.phoneAvailability === "any" ? "" : "any" })}
                            count={facets.phones.any}
                            dot="bg-success"
                        >
                            Avec numéro
                        </Chip>
                        <Chip
                            active={filters.phoneAvailability === "none"}
                            onClick={() => onChange({ phoneAvailability: filters.phoneAvailability === "none" ? "" : "none" })}
                            count={facets.phones.none}
                            dot="bg-ink-4"
                        >
                            Sans numéro
                        </Chip>
                    </>
                )}

                {activeChips.length > 0 && <span className="mx-1 h-4 w-px bg-line" aria-hidden />}
                {activeChips.map((c) => (
                    <span
                        key={c.key}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-accent-200 bg-accent-50 pl-2.5 pr-1 text-xs font-medium text-accent-700"
                    >
                        {c.label}
                        <button
                            type="button"
                            onClick={() => onChange(c.clear)}
                            aria-label={`Retirer le filtre ${c.label}`}
                            className={cn("grid size-5 place-items-center rounded-full hover:bg-accent-100", FOCUS_RING)}
                        >
                            <X className="size-3" aria-hidden />
                        </button>
                    </span>
                ))}

                {!compact && (
                <div className="ml-auto flex shrink-0 items-center gap-3 pl-2">
                    {meta}
                    <span className="text-xs text-ink-3 tabular-nums" aria-live="polite">
                        <span className={cn("font-semibold", anyFilter ? "text-accent-600" : "text-ink")}>{nf.format(filteredCount)}</span>
                        {anyFilter || filters.type ? <> sur {nf.format(items.length)}</> : null} à appeler
                    </span>
                    {anyFilter && (
                        <button
                            type="button"
                            onClick={onReset}
                            className={cn("rounded-md text-xs font-medium text-ink-3 underline-offset-2 hover:text-danger hover:underline", FOCUS_RING)}
                        >
                            Réinitialiser
                        </button>
                    )}
                </div>
                )}
            </div>
            </div>

            {/* Compact: no room on the chip line, so what the filters leave and the way back sit under it. */}
            {compact && anyFilter && (
                <div className="flex items-center justify-between gap-2 px-3 pb-2 text-xs">
                    <span className="min-w-0 truncate text-ink-3 tabular-nums" aria-live="polite">
                        <span className="font-semibold text-ink">{nf.format(filteredCount)}</span> sur {nf.format(items.length)} à appeler
                    </span>
                    <button
                        type="button"
                        onClick={onReset}
                        className={cn(
                            "inline-flex h-7 shrink-0 items-center gap-1 rounded-control px-2 text-xs font-medium text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink active:scale-[0.96]",
                            FOCUS_RING,
                        )}
                    >
                        <X className="size-3" aria-hidden />
                        Réinitialiser les filtres
                    </button>
                </div>
            )}
        </section>
    );
}

export function ContextSelect({
    icon: Icon,
    label,
    value,
    onChange,
    options,
    className,
}: {
    icon?: LucideIcon;
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    className?: string;
}) {
    return (
        <label className={cn("relative inline-flex min-w-0 max-w-[240px] shrink", className)}>
            <span className="sr-only">{label}</span>
            {Icon && <Icon className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />}
            <select
                value={value}
                onChange={(e) => onChange(e.target.value)}
                title={label}
                className={cn(SELECT, "truncate font-semibold", Icon && "pl-8")}
            >
                {options.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.label}
                    </option>
                ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-4" aria-hidden />
        </label>
    );
}

function NativeSelect({
    value,
    onChange,
    options,
    labelId,
    hintId,
}: {
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    /** Its visible label and helper text (FilterField). */
    labelId: string;
    hintId?: string;
}) {
    return (
        <div className="relative">
            <select
                value={value}
                onChange={(e) => onChange(e.target.value)}
                aria-labelledby={labelId}
                aria-describedby={hintId}
                className={cn(SELECT, value && "border-primary-300 bg-primary-50/50 font-medium")}
            >
                {options.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.label}
                    </option>
                ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-4" aria-hidden />
        </div>
    );
}

type FieldIds = { labelId: string; hintId?: string };

/**
 * A labelled filter with its helper text on screen. One control (a select): pass a
 * function, it gets the ids to point at its label and hint. Several controls, or a
 * control that takes no ids (MultiSelect): pass them as children, the field is then
 * a named group described by the hint.
 */
function FilterField({
    label,
    hint,
    className,
    children,
}: {
    label: string;
    hint?: string;
    className?: string;
    children: ReactNode | ((ids: FieldIds) => ReactNode);
}) {
    const id = useId();
    const labelId = `${id}-label`;
    const hintId = hint ? `${id}-hint` : undefined;
    const single = typeof children === "function";
    return (
        <div
            role={single ? undefined : "group"}
            aria-labelledby={single ? undefined : labelId}
            aria-describedby={single ? undefined : hintId}
            className={cn("min-w-0 space-y-1", className)}
        >
            <span id={labelId} className="block text-xs font-medium text-ink-3">
                {label}
            </span>
            {typeof children === "function" ? children({ labelId, hintId }) : children}
            {hint && (
                <p id={hintId} className="text-xs leading-4 text-ink-3 text-pretty">
                    {hint}
                </p>
            )}
        </div>
    );
}

function Chip({
    active,
    onClick,
    count,
    dot,
    children,
}: {
    active: boolean;
    onClick: () => void;
    count: number;
    dot?: string;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={cn(
                "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
                FOCUS_RING,
                active
                    ? "border-primary bg-primary text-primary-fg shadow-sm"
                    : "border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
        >
            {dot && <span className={cn("size-1.5 rounded-full", dot)} aria-hidden />}
            {children}
            <span className={cn("tabular-nums", active ? "text-primary-fg/80" : "text-ink-3")}>{nf.format(count)}</span>
        </button>
    );
}
