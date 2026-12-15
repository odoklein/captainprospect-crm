"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ExternalLink, Globe, Loader2, Mail, Phone, Play, Smartphone, Star, X } from "@/components/icons";
import { AiMark, Checkbox } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { SOURCE_BY_ID } from "@/lib/sourcing/catalog";
import { keyContact } from "@/lib/sourcing/intel";
import type { AiCell, AiColumn, CrmMatch, FitScore, LeadIntel, LeadSignal, SourcedLead } from "@/lib/sourcing/types";
import { EMAIL_STATUS_LABEL, EMAIL_STATUS_TONE, SOURCE_DOT, formatPhone, initials, isMobile, personName, tintFor } from "./format";

// ============================================
// Results grid: one row per company, the AI layer as columns (Fit, AI
// questions), the reachable person and line, the signals. Rows open the
// company panel; the first column selects. Rendered by pages of 100.
// ============================================

const PAGE = 100;

export const FIT_TONE: Record<FitScore["grade"], string> = {
    A: "bg-success-soft text-success-ink",
    B: "bg-warning-soft text-warning-ink",
    C: "bg-surface-3 text-ink-3",
};

interface Props {
    rows: SourcedLead[];
    matches: Record<string, CrmMatch>;
    intel: Record<string, LeadIntel>;
    signalsById: Map<string, LeadSignal[]>;
    columns: AiColumn[];
    selected: Set<string>;
    onSelectedChange: (s: Set<string>) => void;
    onOpen: (id: string) => void;
    fitPending: boolean;
    /** Lead ids queued or running per job key ("col:<id>", "contacts", "signals"). */
    pendingFor: (key: string, id: string) => boolean;
    onRunColumn: (c: AiColumn) => void;
    onRemoveColumn: (id: string) => void;
    progress: (key: string) => { done: number; total: number };
}

export function ResultsGrid(p: Props) {
    // The page size goes back to 100 whenever the filtered rows change.
    const [page, setPage] = useState({ n: PAGE, rows: p.rows });
    const limit = page.rows === p.rows ? page.n : PAGE;
    const setLimit = (fn: (n: number) => number) => setPage({ n: fn(limit), rows: p.rows });
    const shown = useMemo(() => p.rows.slice(0, limit), [p.rows, limit]);
    const allOn = p.rows.length > 0 && p.rows.every((r) => p.selected.has(r.id));
    const someOn = !allOn && p.rows.some((r) => p.selected.has(r.id));

    const toggle = (id: string) => {
        const n = new Set(p.selected);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        p.onSelectedChange(n);
    };

    const th = "sticky top-0 z-10 border-b border-line bg-surface-2 px-3 py-2.5 text-left text-2xs font-semibold uppercase tracking-[0.06em] text-ink-3";

    return (
        <div className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
            <div className="max-h-[calc(100vh-260px)] min-h-96 overflow-auto">
                <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-sm">
                    <thead>
                        <tr>
                            <th className={cn(th, "w-12 pl-5")}>
                                <Checkbox
                                    checked={allOn}
                                    indeterminate={someOn}
                                    aria-label={allOn ? "Tout désélectionner" : `Sélectionner les ${p.rows.length} sociétés filtrées`}
                                    onChange={() => {
                                        const n = new Set(p.selected);
                                        if (allOn) p.rows.forEach((r) => n.delete(r.id));
                                        else p.rows.forEach((r) => n.add(r.id));
                                        p.onSelectedChange(n);
                                    }}
                                />
                            </th>
                            <th className={cn(th, "min-w-[260px]")}>Société</th>
                            <th className={cn(th, "w-[200px]")}>
                                <span className="inline-flex items-center gap-1">
                                    <AiMark className="size-3 text-accent" /> Fit
                                    {p.fitPending && <Loader2 className="size-3 animate-spin" aria-label="Notation en cours" />}
                                </span>
                            </th>
                            <th className={cn(th, "w-[210px]")}>Décideur</th>
                            <th className={cn(th, "w-[180px]")}>Joindre</th>
                            <th className={cn(th, "w-[170px]")}>Signaux</th>
                            {p.columns.map((c) => {
                                const pr = p.progress(`col:${c.id}`);
                                return (
                                    <th key={c.id} className={cn(th, "w-[220px] normal-case tracking-normal")}>
                                        <span className="flex items-center gap-1.5">
                                            <AiMark className="size-3 shrink-0 text-accent" />
                                            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink-2" title={c.question}>
                                                {c.label}
                                            </span>
                                            {pr.total > 0 && pr.done < pr.total && (
                                                <span className="shrink-0 text-3xs font-medium text-ink-4 tabular-nums">
                                                    {pr.done}/{pr.total}
                                                </span>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => p.onRunColumn(c)}
                                                aria-label={`Lancer « ${c.label} » sur les sociétés affichées`}
                                                title="Lancer sur les sociétés affichées"
                                                className={cn("inline-flex size-6 shrink-0 items-center justify-center rounded-md text-ink-4 hover:bg-surface-3 hover:text-ink", FOCUS_RING)}
                                            >
                                                <Play className="size-3" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => p.onRemoveColumn(c.id)}
                                                aria-label={`Retirer la colonne ${c.label}`}
                                                title="Retirer la colonne"
                                                className={cn("inline-flex size-6 shrink-0 items-center justify-center rounded-md text-ink-4 hover:bg-surface-3 hover:text-ink", FOCUS_RING)}
                                            >
                                                <X className="size-3" />
                                            </button>
                                        </span>
                                    </th>
                                );
                            })}
                            <th className={cn(th, "w-[120px] pr-5")}>Taille</th>
                        </tr>
                    </thead>
                    <tbody>
                        {shown.map((l) => (
                            <Row
                                key={l.id}
                                lead={l}
                                match={p.matches[l.id]}
                                intel={p.intel[l.id]}
                                signals={p.signalsById.get(l.id) ?? []}
                                columns={p.columns}
                                selected={p.selected.has(l.id)}
                                onToggle={() => toggle(l.id)}
                                onOpen={() => p.onOpen(l.id)}
                                fitPending={p.fitPending}
                                pendingFor={(key) => p.pendingFor(key, l.id)}
                            />
                        ))}
                    </tbody>
                </table>
                {p.rows.length === 0 && <p className="px-6 py-16 text-center text-sm text-ink-3">Aucune société avec ces filtres.</p>}
            </div>
            {p.rows.length > limit && (
                <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-xs text-ink-3">
                    <span className="tabular-nums">
                        {limit.toLocaleString("fr-FR")} sur {p.rows.length.toLocaleString("fr-FR")} affichées
                    </span>
                    <button
                        type="button"
                        onClick={() => setLimit((n) => n + PAGE * 2)}
                        className={cn("rounded-control px-3 py-1.5 font-semibold text-primary-700 hover:bg-primary-50", FOCUS_RING)}
                    >
                        Afficher {Math.min(PAGE * 2, p.rows.length - limit)} de plus
                    </button>
                </div>
            )}
        </div>
    );
}

function Row({
    lead: l,
    match,
    intel,
    signals,
    columns,
    selected,
    onToggle,
    onOpen,
    fitPending,
    pendingFor,
}: {
    lead: SourcedLead;
    match?: CrmMatch;
    intel?: LeadIntel;
    signals: LeadSignal[];
    columns: AiColumn[];
    selected: boolean;
    onToggle: () => void;
    onOpen: () => void;
    fitPending: boolean;
    pendingFor: (key: string) => boolean;
}) {
    const td = "border-b border-line-subtle px-3 py-3 align-top";
    const person = keyContact(l);
    const fit = intel?.fit;
    const contactsBusy = pendingFor("contacts");
    const signalsBusy = pendingFor("signals");

    return (
        <tr
            className={cn("group cursor-pointer transition-colors", selected ? "bg-primary-50/50" : "hover:bg-surface-2")}
            onClick={(e) => {
                if ((e.target as HTMLElement).closest("a,button,input,label")) return;
                onOpen();
            }}
        >
            <td className={cn(td, "pl-5")} onClick={(e) => e.stopPropagation()}>
                <Checkbox checked={selected} onChange={onToggle} aria-label={`Sélectionner ${l.name}`} />
            </td>
            <td className={td}>
                <div className="flex items-start gap-3">
                    <span className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-control text-xs font-bold", tintFor(l.id))}>{initials(l.name)}</span>
                    <div className="min-w-0">
                        <button type="button" onClick={onOpen} className={cn("block max-w-full truncate text-left font-semibold text-ink hover:text-primary-700", FOCUS_RING)}>
                            {l.name}
                        </button>
                        <p className="truncate text-xs text-ink-3">{[l.industry, l.city && `${l.city}${l.postalCode ? ` (${l.postalCode.slice(0, 2)})` : ""}`].filter(Boolean).join(", ")}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {l.sources.map((s) => (
                                <span key={s} className="inline-flex items-center gap-1 text-3xs font-medium text-ink-4" title={SOURCE_BY_ID[s].label}>
                                    <span className={cn("size-1.5 rounded-full", SOURCE_DOT[s])} />
                                    {SOURCE_BY_ID[s].short}
                                </span>
                            ))}
                            {match && (
                                <span className="rounded-full bg-warning-soft px-1.5 py-px text-3xs font-semibold text-warning-ink" title={match.listName ? `Dans « ${match.listName} »` : "Déjà au CRM"}>
                                    Déjà au CRM
                                </span>
                            )}
                            {l.closed && <span className="rounded-full bg-danger-soft px-1.5 py-px text-3xs font-semibold text-danger">Fermée</span>}
                        </div>
                    </div>
                </div>
            </td>
            <td className={td}>
                {fit ? (
                    <div className="flex items-start gap-2">
                        <span className={cn("inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-xs font-bold", FIT_TONE[fit.grade])} title={`Score ${fit.score} sur 100`}>
                            {fit.grade}
                        </span>
                        <span className="line-clamp-2 text-xs leading-snug text-ink-2">{fit.reasons[0] ?? `Score ${fit.score}`}</span>
                    </div>
                ) : fitPending ? (
                    <Shimmer />
                ) : (
                    <span className="text-xs text-ink-4">Non noté</span>
                )}
            </td>
            <td className={td}>
                {person && (person.firstName || person.lastName) ? (
                    <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{personName(person)}</p>
                        <p className="truncate text-xs text-ink-3">{person.title || "Fonction inconnue"}</p>
                        {person.email && (
                            <span className="mt-1 inline-flex max-w-full items-center gap-1 text-2xs text-ink-3">
                                <Mail className="size-3 shrink-0" />
                                <span className="truncate">{person.email}</span>
                                {person.emailStatus && (
                                    <span className={cn("shrink-0 rounded-full px-1.5 text-3xs font-semibold", EMAIL_STATUS_TONE[person.emailStatus])}>
                                        {EMAIL_STATUS_LABEL[person.emailStatus]}
                                    </span>
                                )}
                            </span>
                        )}
                    </div>
                ) : contactsBusy ? (
                    <Shimmer />
                ) : (
                    <span className="text-xs text-ink-4">{intel?.contactsAt ? "Personne trouvée nulle part" : "À chercher"}</span>
                )}
            </td>
            <td className={td}>
                {l.phone ? (
                    <a href={`tel:${l.phone}`} className={cn("inline-flex items-center gap-1.5 whitespace-nowrap font-medium tabular-nums text-ink hover:text-primary-700", FOCUS_RING)}>
                        {isMobile(l.phone) ? <Smartphone className="size-3.5 text-ink-4" /> : <Phone className="size-3.5 text-ink-4" />}
                        {formatPhone(l.phone)}
                    </a>
                ) : contactsBusy ? (
                    <Shimmer />
                ) : (
                    <span className="text-xs text-ink-4">Pas de numéro</span>
                )}
                {l.phoneSource === "lookup" && <p className="text-3xs text-ink-4">Trouvé par recherche</p>}
                {l.website && (
                    <a
                        href={`https://${l.website}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn("mt-1 flex max-w-[170px] items-center gap-1 truncate text-xs text-ink-3 hover:text-primary-700", FOCUS_RING)}
                    >
                        <Globe className="size-3 shrink-0" />
                        <span className="truncate">{l.website}</span>
                    </a>
                )}
            </td>
            <td className={td}>
                {signals.length ? (
                    <div className="flex flex-wrap gap-1">
                        {signals.slice(0, 2).map((s) => (
                            <span
                                key={s.id + (s.detail ?? "")}
                                title={s.detail ? `${s.label} : ${s.detail}` : s.label}
                                className={cn("max-w-[150px] truncate rounded-full px-2 py-0.5 text-3xs font-semibold", s.id === "hiring" || s.id === "news" ? "bg-accent-soft text-accent-soft-ink" : "bg-primary-50 text-primary-700")}
                            >
                                {s.label}
                            </span>
                        ))}
                        {signals.length > 2 && <span className="text-3xs text-ink-4">+{signals.length - 2}</span>}
                    </div>
                ) : signalsBusy ? (
                    <Shimmer />
                ) : (
                    <span className="text-xs text-ink-4">Aucun</span>
                )}
            </td>
            {columns.map((c) => (
                <td key={c.id} className={td}>
                    <Cell cell={intel?.cells[c.id]} busy={pendingFor(`col:${c.id}`)} />
                </td>
            ))}
            <td className={cn(td, "pr-5")}>
                <p className="text-xs text-ink-2">{l.headcount ? `${l.headcount} sal.` : "Taille inconnue"}</p>
                {l.rating != null && (
                    <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-ink-3 tabular-nums">
                        <Star className="size-3 fill-current text-warning" />
                        {l.rating.toFixed(1).replace(".", ",")}
                        {l.reviews != null && <span className="text-ink-4">({l.reviews})</span>}
                    </p>
                )}
            </td>
        </tr>
    );
}

export function Cell({ cell, busy }: { cell?: AiCell; busy: boolean }) {
    if (!cell) return busy ? <Shimmer /> : <span className="text-xs text-ink-4">Pas encore demandé</span>;
    if (cell.error)
        return (
            <span className="inline-flex items-center gap-1 text-xs text-warning-ink" title={cell.error}>
                <AlertTriangle className="size-3" /> Échec
            </span>
        );
    if (!cell.value) return <span className="text-xs italic text-ink-4">Non trouvé</span>;
    return (
        <div className="flex items-start gap-1.5">
            <span className="line-clamp-3 text-xs leading-snug text-ink-2">{cell.value}</span>
            {cell.source && (
                <a
                    href={cell.source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={cell.source.title || cell.source.url}
                    aria-label="Voir la source"
                    className={cn("mt-0.5 shrink-0 text-ink-4 hover:text-primary-700", FOCUS_RING)}
                >
                    <ExternalLink className="size-3" />
                </a>
            )}
        </div>
    );
}

function Shimmer() {
    return <span className="block h-3.5 w-24 animate-pulse rounded bg-surface-3" aria-label="En cours" />;
}
