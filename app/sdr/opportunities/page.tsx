"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EmptyState, LoadError, LoadingState } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { ArrowUpRight, Briefcase, Building2, Calendar, ChevronDown, ChevronUp, Euro } from "@/components/icons";
import { cn } from "@/lib/utils";

const UnifiedActionDrawer = dynamic(
    () => import("@/components/drawers/UnifiedActionDrawer").then((m) => ({ default: m.UnifiedActionDrawer })),
    { ssr: false },
);

// ============================================
// TYPES
// ============================================

interface Opportunity {
    id: string;
    needSummary: string;
    urgency: "SHORT" | "MEDIUM" | "LONG";
    estimatedMin: number | null;
    estimatedMax: number | null;
    handedOff: boolean;
    handedOffAt: string | null;
    notes: string | null;
    createdAt: string;
    contact: {
        id: string;
        firstName: string | null;
        lastName: string | null;
        title: string | null;
        email: string | null;
        phone?: string | null;
    };
    company: {
        id: string;
        name: string;
        industry: string | null;
        list?: { mission: { id: string; name: string } | null } | null;
    };
}

interface OpportunitiesResponse {
    success: boolean;
    data: Opportunity[];
    error?: string;
    pagination: { total: number };
    summary?: { total: number; pending: number; handedOff: number; estimatedValue: number };
}

type Filter = "all" | "pending" | "handed_off";

/** Rows loaded per request: an SDR rarely has more, and the counts come from the server anyway. */
const PAGE_SIZE = 200;

// The urgency is written in words; the dot only repeats it.
const URGENCY_STYLES = {
    SHORT: { label: "Court terme", color: "bg-danger-soft text-danger-ink", dot: "bg-danger" },
    MEDIUM: { label: "Moyen terme", color: "bg-warning-soft text-warning-ink", dot: "bg-warning" },
    LONG: { label: "Long terme", color: "bg-success-soft text-success-ink", dot: "bg-success" },
};

const FILTERS: { value: Filter; label: string }[] = [
    { value: "all", label: "Toutes" },
    { value: "pending", label: "En attente" },
    { value: "handed_off", label: "Transmises" },
];

const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const euroCompact = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", notation: "compact", maximumFractionDigits: 1 });

function formatRange(min: number | null, max: number | null): string | null {
    if (min != null && max != null) return `${euro.format(min)} à ${euro.format(max)}`;
    if (min != null) return `à partir de ${euro.format(min)}`;
    if (max != null) return `jusqu'à ${euro.format(max)}`;
    return null;
}

async function fetchOpportunities(filter: Filter): Promise<OpportunitiesResponse> {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (filter === "pending") params.set("handedOff", "false");
    if (filter === "handed_off") params.set("handedOff", "true");
    const res = await fetch(`/api/opportunities?${params}`);
    const json = (await res.json().catch(() => null)) as OpportunitiesResponse | null;
    if (!res.ok || !json?.success) throw new Error(json?.error || `Réponse ${res.status}`);
    return json;
}

// ============================================
// SDR OPPORTUNITIES PAGE
// ============================================

export default function SDROpportunitiesPage() {
    const [filter, setFilter] = useState<Filter>("all");
    const [opened, setOpened] = useState<Opportunity | null>(null);
    const queryClient = useQueryClient();

    const { data, isLoading, isError, refetch, isFetching } = useQuery({
        queryKey: ["sdr", "opportunities", filter],
        queryFn: () => fetchOpportunities(filter),
    });

    const opportunities = data?.data ?? [];
    const summary = data?.summary;
    const counts: Record<Filter, number | undefined> = {
        all: summary?.total,
        pending: summary?.pending,
        handed_off: summary?.handedOff,
    };
    const listTotal = data?.pagination.total ?? 0;

    return (
        <div className="space-y-5 animate-fade-in">
            <div>
                <h1 className="text-[20px] font-semibold text-ink">Opportunités</h1>
                <p className="mt-1 text-[14px] text-ink-3">
                    Les prospects que vous avez notés « Intéressé » ou « RDV pris » avec une note.
                </p>
            </div>

            {isError && !data ? (
                <LoadError what="vos opportunités" onRetry={() => refetch()} retrying={isFetching} />
            ) : (
                <>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="flex items-center gap-3 rounded-card border border-transparent bg-surface p-4 shadow-edge">
                            <div className="flex size-10 items-center justify-center rounded-control bg-surface-2">
                                <Briefcase className="size-5 text-ink-2" absoluteStrokeWidth aria-hidden />
                            </div>
                            <div>
                                <p className="text-[24px] font-semibold tabular-nums text-ink">{summary ? summary.total : "-"}</p>
                                <p className="text-[12px] text-ink-3">Opportunités au total</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-3 rounded-card border border-transparent bg-surface p-4 shadow-edge">
                            <div className="flex size-10 items-center justify-center rounded-control bg-success-soft">
                                <Euro className="size-5 text-success-ink" absoluteStrokeWidth aria-hidden />
                            </div>
                            <div>
                                <p className="text-[24px] font-semibold tabular-nums text-ink">
                                    {summary ? euroCompact.format(summary.estimatedValue) : "-"}
                                </p>
                                <p className="text-[12px] text-ink-3">Valeur estimée (milieu des fourchettes)</p>
                            </div>
                        </div>
                    </div>

                    <div role="group" aria-label="Filtrer les opportunités" className="flex gap-2 rounded-panel bg-surface-2 p-1">
                        {FILTERS.map((tab) => {
                            const active = filter === tab.value;
                            return (
                                <button
                                    key={tab.value}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setFilter(tab.value)}
                                    className={cn(
                                        "flex-1 rounded-control border border-transparent px-3 py-2 text-[14px] font-medium transition-colors duration-150 active:scale-[0.96] motion-reduce:active:scale-100",
                                        FOCUS_RING,
                                        active ? "bg-surface text-ink shadow-edge" : "text-ink-3 hover:bg-surface-3 hover:text-ink-2",
                                    )}
                                >
                                    {tab.label}
                                    {counts[tab.value] !== undefined && (
                                        <span
                                            className={cn(
                                                "ml-1.5 rounded-full px-1.5 py-0.5 text-[12px] tabular-nums",
                                                active ? "bg-primary-100 text-primary-700" : "bg-surface-3 text-ink-3",
                                            )}
                                        >
                                            {counts[tab.value]}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {isLoading ? (
                        <LoadingState message="Chargement des opportunités" />
                    ) : opportunities.length === 0 ? (
                        <EmptyState
                            icon={Briefcase}
                            title={filter === "all" ? "Aucune opportunité" : filter === "pending" ? "Aucune opportunité en attente" : "Aucune opportunité transmise"}
                            description={
                                filter === "all"
                                    ? "Une opportunité s'ouvre ici quand vous notez un prospect « Intéressé » ou « RDV pris » avec une note sur le besoin."
                                    : "Changez de filtre pour voir vos autres opportunités."
                            }
                            action={
                                filter !== "all" ? (
                                    <button
                                        type="button"
                                        onClick={() => setFilter("all")}
                                        className={cn("text-[14px] font-medium text-primary-700 hover:underline", FOCUS_RING)}
                                    >
                                        Voir toutes les opportunités
                                    </button>
                                ) : undefined
                            }
                        />
                    ) : (
                        <>
                            {listTotal > opportunities.length && (
                                <p className="text-[13px] text-ink-3 tabular-nums">
                                    Les {opportunities.length} plus récentes sur {listTotal} sont affichées.
                                </p>
                            )}
                            <ul className="space-y-3">
                                {opportunities.map((opp) => (
                                    <li key={opp.id}>
                                        <OpportunityCard opportunity={opp} onOpen={() => setOpened(opp)} />
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </>
            )}

            {opened && (
                <UnifiedActionDrawer
                    isOpen
                    onClose={() => setOpened(null)}
                    contactId={opened.contact.id}
                    companyId={opened.company.id}
                    missionId={opened.company.list?.mission?.id}
                    missionName={opened.company.list?.mission?.name}
                    enableGooglePhoneLookup
                    onActionRecorded={() => queryClient.invalidateQueries({ queryKey: ["sdr", "opportunities"] })}
                />
            )}
        </div>
    );
}

// ============================================
// CARD — the need in full (folded past a few lines, never cut off for good),
// the notes, and one way to the prospect.
// ============================================

function OpportunityCard({ opportunity: opp, onOpen }: { opportunity: Opportunity; onOpen: () => void }) {
    const [expanded, setExpanded] = useState(false);
    const urgency = URGENCY_STYLES[opp.urgency];
    const contactName = [opp.contact.firstName, opp.contact.lastName].filter(Boolean).join(" ");
    const range = formatRange(opp.estimatedMin, opp.estimatedMax);
    const longText = opp.needSummary.length > 180 || !!opp.notes;

    return (
        <article
            className={cn(
                "rounded-card border border-transparent bg-surface p-4 shadow-edge",
                opp.handedOff && "bg-surface-2",
            )}
        >
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-control bg-surface-2">
                        <Building2 className="size-5 text-ink-3" absoluteStrokeWidth aria-hidden />
                    </div>
                    <div className="min-w-0">
                        <h3 className="text-[14px] font-semibold text-ink">{opp.company.name}</h3>
                        <p className="text-[13px] text-ink-3">
                            {contactName || "Contact sans nom"}
                            {opp.contact.title && `, ${opp.contact.title}`}
                            {opp.company.list?.mission && `. Mission ${opp.company.list.mission.name}`}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[12px] font-medium", urgency.color)}>
                        <span className={cn("size-1.5 shrink-0 rounded-full", urgency.dot)} aria-hidden />
                        {urgency.label}
                    </span>
                    {opp.handedOff && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-1 text-[12px] font-medium text-success-ink">
                            <ArrowUpRight className="size-3" absoluteStrokeWidth aria-hidden />
                            Transmise
                        </span>
                    )}
                </div>
            </div>

            <div className="mb-3 rounded-panel bg-surface-2 p-3">
                <p className="text-[12px] font-medium text-ink-3">Besoin</p>
                <p className={cn("mt-0.5 whitespace-pre-wrap break-words text-[14px] text-ink-2", !expanded && "line-clamp-3")}>
                    {opp.needSummary}
                </p>
                {expanded && opp.notes && (
                    <>
                        <p className="mt-3 text-[12px] font-medium text-ink-3">Notes</p>
                        <p className="mt-0.5 whitespace-pre-wrap break-words text-[14px] text-ink-2">{opp.notes}</p>
                    </>
                )}
                {longText && (
                    <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setExpanded((v) => !v)}
                        className={cn("mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-primary-700 hover:underline", FOCUS_RING)}
                    >
                        {expanded ? <ChevronUp className="size-3.5" absoluteStrokeWidth aria-hidden /> : <ChevronDown className="size-3.5" absoluteStrokeWidth aria-hidden />}
                        {expanded ? "Réduire" : opp.notes ? "Lire le besoin et les notes" : "Lire tout le besoin"}
                    </button>
                )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-ink-3">
                <div className="flex flex-wrap items-center gap-4">
                    {range && (
                        <span className="tabular-nums">
                            <span className="sr-only">Valeur estimée : </span>
                            {range}
                        </span>
                    )}
                    <span className="flex items-center gap-1 tabular-nums">
                        <Calendar className="size-3.5" absoluteStrokeWidth aria-hidden />
                        Ouverte le {new Date(opp.createdAt).toLocaleDateString("fr-FR")}
                    </span>
                    {opp.handedOff && opp.handedOffAt && (
                        <span className="tabular-nums text-success-ink">
                            Transmise le {new Date(opp.handedOffAt).toLocaleDateString("fr-FR")}
                        </span>
                    )}
                </div>
                <button
                    type="button"
                    onClick={onOpen}
                    className={cn(
                        "rounded-control border border-transparent bg-surface-2 px-3 py-1.5 text-[13px] font-medium text-ink shadow-edge transition-colors duration-150 hover:bg-surface-3 active:scale-[0.96] motion-reduce:active:scale-100",
                        FOCUS_RING,
                    )}
                >
                    Ouvrir la fiche de {contactName || opp.company.name}
                </button>
            </div>
        </article>
    );
}
