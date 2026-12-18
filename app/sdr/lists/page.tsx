"use client";

// ============================================
// MES LISTES — the lists of the missions I work on today.
// Picking a list sets it on the calling screen (the two localStorage keys
// /sdr/action reads) and opens it. Filters live in the URL (?q=&mission=).
//
// Figures, whole team since the list was created (GET /api/sdr/lists):
//   Traités  = prospects with at least one action on the list's mission
//   Restants = prospects without a final result yet
// A prospect is a contact, or a company of the list without a contact.
// ============================================

import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Button, ButtonLink, EmptyState, IconButton, Input, LoadError, Select } from "@/components/ui";
import {
    List,
    Building2,
    Users,
    Search,
    Phone,
    Mail,
    Linkedin,
    RefreshCw,
    ArrowRight,
    Calendar,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/components/ui/recipes";
import { useBrand } from "@/lib/brand/client";
import { useFeatureEnabled } from "@/lib/runtime-config/license";

// ============================================
// TYPES
// ============================================

interface ListData {
    id: string;
    name: string;
    type: "SUZALI" | "CLIENT" | "MIXED";
    source: string | null;
    mission: {
        id: string;
        name: string;
        channel: "CALL" | "EMAIL" | "LINKEDIN";
        client: { name: string };
    };
    companiesCount: number;
    contactsCount: number;
    prospectsCount: number;
    treatedCount: number;
    remainingCount: number;
    progress: number;
    completeness: {
        actionable: number;
        partial: number;
        incomplete: number;
    };
    createdAt: string;
}

interface Mission {
    id: string;
    name: string;
}

const TYPE_STYLES = {
    SUZALI: { label: "Suzali", color: "bg-primary-50 text-primary-700" },
    CLIENT: { label: "Client", color: "bg-warning-soft text-warning-ink" },
    MIXED: { label: "Mixte", color: "bg-info-soft text-info-ink" },
};

const CHANNEL = {
    CALL: { icon: Phone, label: "Appels" },
    EMAIL: { icon: Mail, label: "Emails" },
    LINKEDIN: { icon: Linkedin, label: "LinkedIn" },
};

const CARD = "rounded-card border border-transparent bg-surface shadow-edge";
const SCOPE_NOTE = "toute l'équipe, depuis le début";

const fmt = (n: number) => n.toLocaleString("fr-FR");
const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n > 1 ? many : one}`;

async function getJson<T>(url: string): Promise<T> {
    const res = await fetch(url, { cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error || `Erreur ${res.status}`);
    return json.data as T;
}

// ============================================
// SDR LISTS PAGE
// ============================================

export default function SDRListsPage() {
    return (
        <Suspense fallback={null}>
            <SDRListsInner />
        </Suspense>
    );
}

function SDRListsInner() {
    const brand = useBrand();
    const staffing = useFeatureEnabled("staffing");
    const router = useRouter();
    const pathname = usePathname();
    const sp = useSearchParams();
    const missionFilter = sp.get("mission") || "all";
    const urlQuery = sp.get("q") ?? "";

    const [searchQuery, setSearchQuery] = useState(urlQuery);
    const [currentListId, setCurrentListId] = useState<string | null>(null);

    useEffect(() => {
        try {
            setCurrentListId(localStorage.getItem("sdr_selected_list"));
        } catch {
            /* storage unavailable */
        }
    }, []);

    const setParams = (patch: Record<string, string | null>) => {
        const next = new URLSearchParams(sp.toString());
        for (const [k, v] of Object.entries(patch)) {
            if (!v || (k === "mission" && v === "all")) next.delete(k);
            else next.set(k, v);
        }
        const qs = next.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    };

    // The search box writes to the URL after a pause.
    useEffect(() => {
        if (searchQuery.trim() === urlQuery) return;
        const t = setTimeout(() => setParams({ q: searchQuery.trim() || null }), 300);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchQuery, urlQuery]);

    const missionsQuery = useQuery({
        queryKey: ["sdr", "missions"],
        queryFn: () => getJson<Mission[]>("/api/sdr/missions"),
        staleTime: 60_000,
    });
    const listsQuery = useQuery({
        queryKey: ["sdr", "lists", missionFilter],
        queryFn: () => getJson<ListData[]>(`/api/sdr/lists${missionFilter !== "all" ? `?missionId=${encodeURIComponent(missionFilter)}` : ""}`),
    });

    const lists = useMemo(() => listsQuery.data ?? [], [listsQuery.data]);
    const missions = missionsQuery.data ?? [];

    const filteredLists = useMemo(() => {
        const q = urlQuery.toLowerCase();
        if (!q) return lists;
        return lists.filter(
            (list) =>
                list.name.toLowerCase().includes(q) ||
                list.mission.name.toLowerCase().includes(q) ||
                list.mission.client.name.toLowerCase().includes(q),
        );
    }, [lists, urlQuery]);

    // Figures of the lists on screen (after the filters).
    const stats = useMemo(
        () => ({
            total: filteredLists.length,
            prospects: filteredLists.reduce((acc, l) => acc + l.prospectsCount, 0),
            treated: filteredLists.reduce((acc, l) => acc + l.treatedCount, 0),
            remaining: filteredLists.reduce((acc, l) => acc + l.remainingCount, 0),
        }),
        [filteredLists],
    );
    const treatedPct = stats.prospects > 0 ? Math.min(100, Math.round((stats.treated / stats.prospects) * 100)) : 0;

    const handleSelectList = (list: ListData) => {
        try {
            localStorage.setItem("sdr_selected_mission", list.mission.id);
            localStorage.setItem("sdr_selected_list", list.id);
        } catch {
            /* storage unavailable: the calling screen picks its default list */
        }
        router.push("/sdr/action");
    };

    const refresh = () => {
        void listsQuery.refetch();
        void missionsQuery.refetch();
    };

    const filtered = urlQuery !== "" || missionFilter !== "all";
    const refreshing = listsQuery.isFetching || missionsQuery.isFetching;

    let body: ReactNode;
    if (listsQuery.isError && !listsQuery.data) {
        body = <LoadError what="vos listes" onRetry={refresh} retrying={refreshing} />;
    } else if (!listsQuery.data) {
        body = (
            <div className="space-y-3" role="status" aria-label="Chargement des listes">
                {[0, 1, 2].map((i) => (
                    <div key={i} className={cn(CARD, "h-[148px] animate-pulse motion-reduce:animate-none")} />
                ))}
            </div>
        );
    } else if (filteredLists.length === 0) {
        body = filtered ? (
            <EmptyState
                icon={Search}
                title="Aucune liste ne correspond"
                description="Changez la recherche ou choisissez toutes les missions."
                action={
                    <Button
                        variant="secondary"
                        onClick={() => {
                            setSearchQuery("");
                            router.replace(pathname, { scroll: false });
                        }}
                    >
                        Retirer les filtres
                    </Button>
                }
            />
        ) : (
            <EmptyState
                icon={List}
                title="Aucune liste pour aujourd'hui"
                description={
                    staffing
                        ? "Vos listes apparaissent quand une mission figure à votre planning du jour. Vérifiez votre planning, puis demandez à votre manager de vous y placer."
                        : "Vos listes apparaissent quand vous êtes sur une mission en cours."
                }
                action={
                    staffing ? (
                        <ButtonLink href="/sdr/planning" variant="secondary" leftIcon={<Calendar className="size-4" absoluteStrokeWidth aria-hidden />}>
                            Voir mon planning
                        </ButtonLink>
                    ) : undefined
                }
            />
        );
    } else {
        body = (
            <ul className="space-y-3">
                {filteredLists.map((list) => (
                    <li key={list.id}>
                        <ListCard
                            list={list}
                            typeLabel={list.type === "SUZALI" ? brand.companyShortName : TYPE_STYLES[list.type].label}
                            isCurrent={currentListId === list.id}
                            onPick={() => handleSelectList(list)}
                        />
                    </li>
                ))}
            </ul>
        );
    }

    return (
        <div className="space-y-5">
            {/* Header */}
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-[20px] font-semibold leading-7 tracking-[-0.02em] text-ink">Mes listes</h1>
                    <p className="mt-0.5 text-[13px] text-ink-3">Choisissez une liste : elle s&apos;ouvre sur le poste d&apos;appel.</p>
                </div>
                <IconButton
                    icon={RefreshCw}
                    label="Actualiser les listes"
                    variant="outline"
                    size="sm"
                    onClick={refresh}
                    isLoading={refreshing}
                />
            </header>

            {/* Stats of the lists on screen */}
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Kpi label="Listes" value={fmt(stats.total)} />
                <Kpi label="Prospects" value={fmt(stats.prospects)} hint="Contacts, et sociétés sans contact" />
                <Kpi label="Traités" value={`${treatedPct} %`} hint={`${fmt(stats.treated)} sur ${fmt(stats.prospects)}, ${SCOPE_NOTE}`} />
                <Kpi label="Restants" value={fmt(stats.remaining)} hint={`Sans résultat final, ${SCOPE_NOTE}`} />
            </dl>

            {/* Filters */}
            <div className={cn(CARD, "flex flex-wrap items-end gap-3 rounded-panel p-3")}>
                <div className="min-w-[220px] flex-1">
                    <Input
                        size="sm"
                        type="search"
                        label="Rechercher"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Liste, mission ou client"
                        icon={<Search className="size-4" absoluteStrokeWidth aria-hidden />}
                    />
                </div>
                <div className="w-full sm:w-56">
                    <Select
                        label="Mission"
                        options={[
                            { value: "all", label: "Toutes les missions" },
                            ...missions.map((m) => ({ value: m.id, label: m.name })),
                        ]}
                        value={missionFilter}
                        onChange={(v) => setParams({ mission: v })}
                    />
                </div>
            </div>
            {missionsQuery.isError && (
                <p role="alert" className="text-[13px] text-danger-ink">
                    Le filtre par mission n&apos;a pas pu être chargé.{" "}
                    <button type="button" className={cn("rounded-sm font-semibold underline", FOCUS_RING)} onClick={() => void missionsQuery.refetch()}>
                        Réessayer
                    </button>
                </p>
            )}

            {body}
        </div>
    );
}

// ============================================
// PIECES
// ============================================

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
    return (
        <div className={cn(CARD, "flex min-w-0 flex-col rounded-panel px-4 py-3")}>
            <dt className="text-[12px] font-medium text-ink-3">{label}</dt>
            <dd className="text-[20px] font-semibold leading-7 tabular-nums text-ink">{value}</dd>
            {hint && <dd className="text-[12px] leading-4 text-ink-3 tabular-nums">{hint}</dd>}
        </div>
    );
}

function ListCard({
    list,
    typeLabel,
    isCurrent,
    onPick,
}: {
    list: ListData;
    typeLabel: string;
    isCurrent: boolean;
    onPick: () => void;
}) {
    const channel = CHANNEL[list.mission.channel] ?? CHANNEL.CALL;
    const ChannelIcon = channel.icon;
    const totalCompleteness = list.completeness.actionable + list.completeness.partial + list.completeness.incomplete;
    const subtitle = `${list.mission.name}, ${list.mission.client.name}`;

    return (
        <article
            className={cn(
                CARD,
                "group relative p-4 transition-shadow duration-200 hover:shadow-edge-hover motion-reduce:transition-none",
                isCurrent && "ring-2 ring-primary-500/40",
            )}
        >
            <div className="flex items-start gap-3">
                <span
                    className={cn(
                        "flex size-10 shrink-0 items-center justify-center rounded-control",
                        isCurrent ? "bg-primary-600 text-primary-fg" : "bg-surface-3 text-ink-3",
                    )}
                    title={channel.label}
                >
                    <ChannelIcon className="size-5" absoluteStrokeWidth aria-hidden />
                    <span className="sr-only">{channel.label}</span>
                </span>

                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="min-w-0 truncate text-[14px] font-semibold text-ink" title={list.name}>
                            {/* The name opens the list on the calling screen; its hit area covers the card. */}
                            <button
                                type="button"
                                onClick={onPick}
                                className={cn("rounded-sm text-left after:absolute after:inset-0 after:rounded-card after:content-['']", FOCUS_RING)}
                            >
                                {list.name}
                                <span className="sr-only">, appeler sur cette liste</span>
                            </button>
                        </h2>
                        <span className={cn("rounded-full px-2 py-0.5 text-[12px] font-medium", TYPE_STYLES[list.type].color)}>{typeLabel}</span>
                        {isCurrent && (
                            <span className="rounded-full bg-primary-50 px-2 py-0.5 text-[12px] font-semibold text-primary-700">Liste en cours</span>
                        )}
                    </div>
                    <p className="mt-0.5 truncate text-[12px] text-ink-3" title={subtitle}>
                        {subtitle}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-4 text-[12px] text-ink-2 tabular-nums">
                        <span className="flex items-center gap-1">
                            <Building2 className="size-3.5 text-ink-4" absoluteStrokeWidth aria-hidden />
                            {plural(list.companiesCount, "société", "sociétés")}
                        </span>
                        <span className="flex items-center gap-1">
                            <Users className="size-3.5 text-ink-4" absoluteStrokeWidth aria-hidden />
                            {plural(list.contactsCount, "contact", "contacts")}
                        </span>
                        <span>{plural(list.remainingCount, "restant", "restants")}</span>
                    </div>

                    {/* Treated share */}
                    <div className="mt-3 space-y-1">
                        <div className="flex items-center justify-between text-[12px] tabular-nums">
                            <span className="text-ink-3">
                                Traités : {fmt(list.treatedCount)} sur {fmt(list.prospectsCount)}
                                <span className="text-ink-4">, {SCOPE_NOTE}</span>
                            </span>
                            <span className="font-semibold text-primary-700">{list.progress} %</span>
                        </div>
                        <div
                            className="h-1.5 overflow-hidden rounded-full bg-surface-3"
                            role="progressbar"
                            aria-valuenow={list.progress}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`Prospects traités sur ${list.name}`}
                        >
                            <div
                                className="h-full rounded-full bg-primary-600 transition-[width] duration-300 motion-reduce:transition-none"
                                style={{ width: `${list.progress}%` }}
                            />
                        </div>
                    </div>

                    {/* Data quality of the contacts: a word with each dot */}
                    {totalCompleteness > 0 && (
                        <p className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-ink-3 tabular-nums">
                            <span className="flex items-center gap-1">
                                <span className="size-1.5 rounded-full bg-success" aria-hidden />
                                {fmt(list.completeness.actionable)} prêts à appeler
                            </span>
                            <span className="flex items-center gap-1">
                                <span className="size-1.5 rounded-full bg-warning" aria-hidden />
                                {fmt(list.completeness.partial)} partiels
                            </span>
                            <span className="flex items-center gap-1">
                                <span className="size-1.5 rounded-full bg-danger" aria-hidden />
                                {fmt(list.completeness.incomplete)} incomplets
                            </span>
                        </p>
                    )}
                </div>

                <div className="relative z-10 flex shrink-0 flex-col items-end gap-2 self-center">
                    <Link
                        href={`/sdr/lists/${list.id}`}
                        className={cn(
                            "inline-flex h-8 items-center rounded-[10px] px-2.5 text-[13px] font-semibold text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink active:scale-[0.96]",
                            FOCUS_RING,
                        )}
                    >
                        Voir les prospects
                        <span className="sr-only"> de {list.name}</span>
                    </Link>
                    <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-primary-700" aria-hidden>
                        Appeler <ArrowRight className="size-3.5" absoluteStrokeWidth />
                    </span>
                </div>
            </div>
        </article>
    );
}
