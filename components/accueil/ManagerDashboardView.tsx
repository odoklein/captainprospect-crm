"use client";

// Manager home (app/manager/dashboard), drawn in the language of the client
// portal home (components/accueil/ClientHomeView.tsx): white cards, hand-built
// bar charts, the accent kept for RDV, a definition on every figure. Enhanced
// for managers: the period against the previous one, the trend by day or week
// (RDV, actions or cumulative), the path from activity to RDV, the team and the
// missions. Pure view: the page owns fetching and filter state.

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
    Building2, Calendar, CalendarCheck, ChevronDown, ChevronRight, Loader2, Plus, RefreshCw,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { DateRangeFilter, type DateRangeValue } from "@/components/dashboard/DateRangeFilter";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Badge } from "@/components/ui";
import { BOARD_CARD, BOARD_LABEL, BOARD_TILE, BOARD_VALUE, DeltaChip, useCountUp } from "@/components/ui/board";
import { FOCUS_RING } from "@/components/ui/recipes";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/shadcn/popover";
import { usePermissions } from "@/lib/permissions/PermissionProvider";
import { groupOutcomes } from "@/lib/manager-home/outcomes";
import { relativeChange } from "@/lib/manager-home/rules";
import type { ManagerHomePeriod } from "@/lib/manager-home/types";
import { DEFINED, Definition } from "@/components/client/letter/Definition";
import { HATCH } from "@/components/client/letter/LetterCharts";
import { DashboardAction, ICON_BUTTON, SECONDARY_BUTTON, SelectField, Shimmer, formatInt, relativeTime } from "./AccueilUI";
import {
    CardHead, CompareChart, Empty, ManagerFunnel, MissionChart, OutcomeChart, Spark, TeamChart, TrendChart,
    type FunnelStep, type TrendMode,
} from "./ManagerCharts";

// ─── Types (shapes of /api/stats and /api/stats/missions-summary) ───────────

export interface ManagerDashboardStats {
    totalActions: number;
    totalCalls?: number;
    joinedCalls?: number;
    meetingsBooked: number;
    conversionRate: number;
    reachRate?: number | null;
    rdvPer100Calls?: number | null;
    resultBreakdown: Record<string, number>;
    leaderboard: { id: string; name: string; calls: number; connectedCalls: number; actions: number }[];
    rdvLeaderboard: { id: string; name: string; rdv: number; actions: number }[];
}

export interface MissionSummaryItem {
    id: string;
    name: string;
    isActive: boolean;
    client: { id: string; name: string };
    sdrCount: number;
    actionsThisPeriod: number;
    meetingsThisPeriod: number;
    lastActionAt: string | null;
}

// No numeric RDV objective exists in the schema, so the home compares real data
// (current period vs the period before, missions vs each other) instead of
// inventing a goal. Add a goal field to Mission before showing one.

export interface ManagerDashboardViewProps {
    firstName: string;
    stats: ManagerDashboardStats | null;
    missions: MissionSummaryItem[];
    /** Missions summary still on its first load (the card shows a placeholder, not "empty"). */
    missionsLoading?: boolean;
    /** Allo call tags of the leaderboard still loading (they arrive after the KPIs). */
    callMetricsLoading?: boolean;
    period: ManagerHomePeriod | null;
    isLoading: boolean;
    isFetching: boolean;
    updatedAt: number;
    onRefresh: () => void;
    periodLabel: string;
    rangeDays: number;
    dateRange: DateRangeValue;
    onDateRangeChange: (v: DateRangeValue) => void;
    missionFilter: string;
    onMissionFilterChange: (id: string) => void;
}

const CARD = cn(BOARD_CARD, "min-w-0 p-5");
const parisDay = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" });

// ─── Page ───────────────────────────────────────────────────────────────────

export function ManagerDashboardView(props: ManagerDashboardViewProps) {
    const {
        firstName, stats, missions, missionsLoading = false, callMetricsLoading = false,
        period, isLoading, isFetching, updatedAt, onRefresh,
        periodLabel, rangeDays, dateRange, onDateRangeChange, missionFilter, onMissionFilterChange,
    } = props;

    const { hasPermission } = usePermissions();
    const [dateFilterOpen, setDateFilterOpen] = useState(false);
    const closeDateFilter = () => setDateFilterOpen(false);

    const meetings = stats?.meetingsBooked ?? 0;
    const actions = stats?.totalActions ?? 0;
    // Canonical: RDV / joints (see lib/stats/metrics), not RDV / every action. Both in percent.
    const conversion = stats?.conversionRate ?? 0;
    const reach = stats?.reachRate ?? null;
    const joinedCalls = stats?.joinedCalls ?? 0;
    const totalCalls = stats?.totalCalls;
    const callsPerRdv = meetings > 0 && totalCalls != null ? Math.round(totalCalls / meetings) : null;

    // Comparison: both sides from /api/manager/home/period so they share one definition.
    const cur = period?.current;
    const prev = period?.previous;
    const deltas = {
        meetings: cur && prev ? relativeChange(cur.meetings, prev.meetings) : null,
        actions: cur && prev ? relativeChange(cur.actions, prev.actions) : null,
        hotLeads: cur && prev ? relativeChange(cur.hotLeads, prev.hotLeads) : null,
    };

    const outcomes = useMemo(() => groupOutcomes(stats?.resultBreakdown ?? {}), [stats?.resultBreakdown]);
    // Families, not single codes: teams log RAPPEL / RELANCE / PROJET_A_SUIVRE far more than
    // CALLBACK_REQUESTED / INTERESTED, which alone read 0 on real data.
    const familyCount = (key: "interested" | "callback") => outcomes.slices.find((s) => s.key === key)?.count ?? 0;
    const callbackCount = familyCount("callback");
    const interestedCount = familyCount("interested");
    const hotLeads = callbackCount + interestedCount;

    const topMissions = useMemo(
        () => missions
            .filter((m) => m.isActive && m.meetingsThisPeriod > 0)
            .sort((a, b) => b.meetingsThisPeriod - a.meetingsThisPeriod)
            .slice(0, 6)
            .map((m) => ({
                id: m.id, name: m.name, clientId: m.client.id, clientName: m.client.name,
                meetings: m.meetingsThisPeriod, actions: m.actionsThisPeriod, sdrCount: m.sdrCount,
            })),
        [missions],
    );

    const team = useMemo(
        () => (stats?.rdvLeaderboard ?? []).map((r) => {
            const calls = stats?.leaderboard.find((e) => e.id === r.id);
            return {
                id: r.id, name: r.name, rdv: r.rdv, actions: r.actions,
                calls: calls ? calls.calls : null,
                connected: calls ? calls.connectedCalls : null,
            };
        }),
        [stats?.rdvLeaderboard, stats?.leaderboard],
    );

    if (isLoading && !stats) return <ManagerDashboardSkeleton />;

    const updatedLabel = updatedAt
        ? new Date(updatedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
        : null;

    const funnel: FunnelStep[] = [
        { key: "actions", label: "Actions CRM", count: actions, fill: "bg-primary-200", definition: "Toutes les actions enregistrées sur la période : appels, emails, notes de suivi." },
        ...(totalCalls != null ? [{ key: "calls", label: "Appels passés", count: totalCalls, fill: "bg-primary-300", definition: "Appels passés par l’équipe sur la période. À droite, la part des actions qui sont des appels." }] : []),
        { key: "joined", label: "Appels joints", count: joinedCalls, fill: "bg-primary-400", definition: "Appels où un interlocuteur a décroché : tout sauf pas de réponse, barrage et numéro invalide." },
        { key: "positive", label: "Réponses positives", count: hotLeads + meetings, fill: "bg-primary-600", definition: "RDV, intéressés, projets à suivre et rappels demandés : les décideurs qui ont dit autre chose que non." },
        { key: "rdv", label: "RDV décrochés", count: meetings, fill: "bg-accent", definition: "Actions qualifiées « RDV obtenu » sur la période, toutes validations confondues." },
    ];

    return (
        <div className="w-full space-y-4 pb-12 text-ink antialiased">
            {/* ═══ Header ═══ */}
            <header className="workspace-dashboard-header">
                <div className="min-w-0 space-y-1.5">
                    <h1 className="workspace-dashboard-title">Bonjour, {firstName}</h1>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-ink-3">
                        <span>Tableau de bord de l’équipe</span>
                        <span aria-live="polite" className="inline-flex items-center gap-1.5">
                            {isFetching
                                ? <Loader2 className="size-3 motion-safe:animate-spin" aria-hidden />
                                : updatedLabel && <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />}
                            {isFetching ? "Actualisation…" : updatedLabel ? `Mis à jour à ${updatedLabel}` : "En attente de données"}
                        </span>
                    </div>
                </div>

                <nav className="workspace-actions" aria-label="Actions Manager">
                    {hasPermission("pages.analytics") && <DashboardAction href="/manager/rdv" label="Valider les RDV" icon={CalendarCheck} />}
                    {hasPermission("pages.clients") && <DashboardAction href="/manager/clients" label="Clients" icon={Building2} />}
                    {hasPermission("pages.missions") && <DashboardAction href="/manager/missions/new" label="Nouvelle mission" icon={Plus} primary />}
                </nav>
            </header>

            <div className="relative flex flex-wrap items-center gap-2" role="group" aria-label="Filtres du tableau de bord">
                <Popover open={dateFilterOpen} onOpenChange={setDateFilterOpen}>
                    <PopoverTrigger asChild>
                        <button type="button" className={SECONDARY_BUTTON}>
                            <Calendar className="size-3.5 text-emerald-600" aria-hidden />
                            <span>{periodLabel}</span>
                            <ChevronDown className={cn("size-3.5 text-ink-3 motion-safe:transition-transform", dateFilterOpen && "rotate-180")} aria-hidden />
                        </button>
                    </PopoverTrigger>
                    <PopoverContent
                        align="start"
                        collisionPadding={16}
                        aria-label="Choisir une période"
                        className="w-[min(780px,calc(100vw-2rem))] border-0 bg-transparent p-0 shadow-none motion-reduce:animate-none"
                    >
                        <DateRangeFilter
                            value={dateRange}
                            onChange={(value) => {
                                onDateRangeChange(value);
                                if (value.preset) closeDateFilter();
                            }}
                            onClose={closeDateFilter}
                            isOpen
                        />
                    </PopoverContent>
                </Popover>
                <SelectField ariaLabel="Filtrer par mission" value={missionFilter} onChange={onMissionFilterChange} className="w-[180px]">
                    <option value="">Toutes les missions</option>
                    {missions.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </SelectField>
                <button type="button" onClick={onRefresh} disabled={isFetching} className={ICON_BUTTON} aria-label="Actualiser" title="Actualiser">
                    <RefreshCw className={cn("size-3.5", isFetching && "motion-safe:animate-spin")} aria-hidden />
                </button>
            </div>

            <div className={cn("space-y-4 transition-opacity duration-200", isFetching && "opacity-80")}>
                {/* ═══ The answer first: RDV over the period, then against the period before ═══ */}
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
                    <TrendCard
                        meetings={meetings}
                        delta={deltas.meetings}
                        period={period}
                        periodLabel={periodLabel}
                        rangeDays={rangeDays}
                        callsPerRdv={callsPerRdv}
                    />
                    <section aria-labelledby="mgr-compare" className={cn(CARD, "flex flex-col")}>
                        <CardHead id="mgr-compare" title="Face à la période précédente" sub={period ? `${formatDay(period.range.prevStart)} au ${formatDay(period.range.prevEnd)}, même durée.` : "Même durée, juste avant."} />
                        {cur && prev ? (
                            <CompareChart
                                rows={[
                                    { key: "rdv", label: "RDV décrochés", current: cur.meetings, previous: prev.meetings, accent: true, definition: "RDV obtenus sur la période, face aux RDV de la période précédente de même durée." },
                                    { key: "hot", label: "Leads chauds", current: cur.hotLeads, previous: prev.hotLeads, definition: "Intéressés, projets à suivre, rappels et relances : les décideurs à faire avancer." },
                                    { key: "actions", label: "Actions CRM", current: cur.actions, previous: prev.actions, definition: "Toutes les actions enregistrées : appels, emails, notes de suivi." },
                                ]}
                            />
                        ) : (
                            <div className="space-y-4" aria-busy="true">{[0, 1, 2].map((i) => <Shimmer key={i} className="h-12" />)}</div>
                        )}
                        <p className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-4 text-xs text-ink-3">
                            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-primary-400" aria-hidden />Cette période</span>
                            <span className="inline-flex items-center gap-1.5">
                                <span className="h-2.5 w-2.5 rounded-sm" style={HATCH} aria-hidden />
                                Période précédente
                            </span>
                        </p>
                    </section>
                </div>

                {/* ═══ Key figures ═══ */}
                <section aria-label="Chiffres clés de l’équipe" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <Figure
                        label="Actions CRM"
                        definition="Toutes les actions enregistrées sur la période : appels, emails, notes de suivi. Le petit graphe montre leur rythme."
                        value={<CountUp value={actions} />}
                        chip={<DeltaChip value={deltas.actions} />}
                        note={rangeDays > 0 ? `${(actions / rangeDays).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} par jour en moyenne` : ""}
                        spark={period?.series.map((b) => b.actions)}
                    />
                    <Figure
                        label="Leads chauds"
                        definition="Intéressés, projets à suivre, rappels demandés, rappels et relances : les décideurs à recontacter en priorité."
                        value={<CountUp value={hotLeads} />}
                        chip={<DeltaChip value={deltas.hotLeads} />}
                        note={`${formatInt(callbackCount)} rappels · ${formatInt(interestedCount)} intéressés`}
                        href="/manager/prospection"
                    />
                    <Figure
                        label="Taux de joignabilité"
                        definition="Part des appels passés où un interlocuteur a décroché (tout sauf pas de réponse, barrage, numéro invalide)."
                        value={reach !== null ? pct1(reach) : "—"}
                        note={`${formatInt(joinedCalls)} appels joints${totalCalls != null ? ` sur ${formatInt(totalCalls)}` : ""}`}
                        meter={reach !== null ? reach / 100 : null}
                    />
                    <Figure
                        label="Conversion en RDV"
                        definition="RDV décrochés divisés par les appels joints : sur 100 décideurs eus en ligne, combien acceptent un RDV."
                        value={joinedCalls > 0 ? pct1(conversion) : "—"}
                        note={callsPerRdv !== null ? `1 RDV tous les ${formatInt(callsPerRdv)} appels` : "Pas encore de RDV sur la période"}
                        meter={joinedCalls > 0 ? Math.min(1, conversion / 100) : null}
                        accent
                    />
                </section>

                {/* ═══ How the team gets there ═══ */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <section aria-labelledby="mgr-funnel" className={CARD}>
                        <CardHead id="mgr-funnel" title="De l’activité aux rendez-vous" sub="Sur la période. À droite, la part de l’étape précédente." />
                        {actions > 0 ? <ManagerFunnel steps={funnel} /> : <Empty>Aucune activité sur cette période.</Empty>}
                    </section>
                    <section aria-labelledby="mgr-outcomes" className={CARD}>
                        <CardHead
                            id="mgr-outcomes"
                            title={outcomes.total > 1 ? `Sur quoi finissent les ${formatInt(outcomes.total)} actions` : "Sur quoi finissent les actions"}
                            sub="Par famille de résultat. Ouvrez une famille pour voir le détail."
                        />
                        {outcomes.total > 0
                            ? <OutcomeChart slices={outcomes.slices} total={outcomes.total} breakdown={stats?.resultBreakdown ?? {}} />
                            : <Empty>Aucun résultat sur cette période.</Empty>}
                    </section>
                    <section aria-labelledby="mgr-team" className={CARD}>
                        <CardHead id="mgr-team" title="L’équipe" sub="Classée par RDV décrochés sur la période. Appels et joints viennent de la téléphonie." />
                        {team.length ? <TeamChart rows={team} totalRdv={meetings} callsLoading={callMetricsLoading} /> : <Empty>Pas encore de RDV sur cette période.</Empty>}
                    </section>
                    <section aria-labelledby="mgr-missions" className={CARD}>
                        <CardHead
                            id="mgr-missions"
                            title="Missions qui produisent des RDV"
                            sub="Missions actives, par RDV sur la période. À droite, la part du total."
                            right={<Link href="/manager/clients" className={cn("text-[13px] font-medium text-primary-600 hover:underline", FOCUS_RING)}>Voir toutes</Link>}
                        />
                        {missionsLoading && topMissions.length === 0 ? (
                            <div className="space-y-3" aria-busy="true" aria-label="Chargement des missions">{[0, 1, 2].map((i) => <Shimmer key={i} className="h-12" />)}</div>
                        ) : topMissions.length ? (
                            <MissionChart rows={topMissions} totalRdv={meetings} />
                        ) : (
                            <Empty>Aucune mission active avec des RDV sur cette période.</Empty>
                        )}
                    </section>
                </div>

                <RecentRdvCard period={period} />

                <p className="text-xs text-ink-3">
                    Les chiffres sont en direct et se mettent à jour chaque minute. Passez sur un chiffre pour voir comment il est compté.
                </p>
            </div>
        </div>
    );
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function pct1(n: number): string {
    return `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
}

function formatDay(day: string): string {
    return new Date(`${day}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

function CountUp({ value }: { value: number }) {
    return <>{formatInt(Math.round(useCountUp(value)))}</>;
}

// ─── Trend card ─────────────────────────────────────────────────────────────

function TrendCard({ meetings, delta, period, periodLabel, rangeDays, callsPerRdv }: {
    meetings: number;
    delta: number | null;
    period: ManagerHomePeriod | null;
    periodLabel: string;
    rangeDays: number;
    callsPerRdv: number | null;
}) {
    const [mode, setMode] = useState<TrendMode>("meetings");
    const unit = period?.range.granularity === "week" ? "semaine" : "jour";
    const liveLast = !!period && period.range.end >= parisDay.format(new Date());
    const series = period?.series ?? [];
    const best = series.reduce<{ label: string; meetings: number } | null>((b, p) => (p.meetings > (b?.meetings ?? 0) ? p : b), null);

    return (
        <section aria-labelledby="mgr-trend" className={cn(CARD, "flex flex-col")}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <Definition text={`RDV obtenus du ${period ? formatDay(period.range.start) : "début"} au ${period ? formatDay(period.range.end) : "jour"}, comparés à la période précédente de même durée.`} className="rounded-lg">
                        <h2 id="mgr-trend" className={cn(BOARD_LABEL, DEFINED)}>RDV décrochés · {periodLabel.toLowerCase()}</h2>
                    </Definition>
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="text-[44px] font-medium leading-[52px] tracking-[-0.03em] tabular-nums text-ink"><CountUp value={meetings} /></span>
                        <DeltaChip value={delta} label={period ? `vs ${formatInt(period.previous.meetings)} avant` : undefined} />
                    </div>
                </div>
                <SegmentedControl
                    ariaLabel="Affichage de l’évolution"
                    size="sm"
                    value={mode}
                    onChange={setMode}
                    options={[
                        { value: "meetings", label: `RDV par ${unit}` },
                        { value: "actions", label: "Actions" },
                        { value: "cumulative", label: "Cumul" },
                    ]}
                    sliding
                />
            </div>

            <div className="mt-3 flex-1">
                {series.length ? (
                    <TrendChart series={series} mode={mode} previousMeetings={period?.previous.meetings ?? null} liveLast={liveLast} />
                ) : period ? (
                    <Empty>Évolution indisponible sur cette période.</Empty>
                ) : (
                    <Shimmer className="h-56" />
                )}
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                    ["RDV par jour", rangeDays > 0 ? (meetings / rangeDays).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) : "—"],
                    ["Appels par RDV", callsPerRdv === null ? "—" : formatInt(callsPerRdv)],
                    [`Meilleur ${unit}`, best ? `${formatInt(best.meetings)} RDV` : "—", best?.label],
                    ["Période précédente", period ? `${formatInt(period.previous.meetings)} RDV` : "—"],
                ].map(([label, value, hint]) => (
                    <div key={label} className={cn(BOARD_TILE, "px-3 py-2")}>
                        <dt className="text-[12px] font-medium leading-4 text-ink-3">{label}</dt>
                        <dd className="mt-0.5 truncate text-[16px] font-semibold leading-6 tabular-nums text-ink">
                            {value}
                            {hint && <span className="ml-1.5 text-xs font-medium text-ink-3">{hint}</span>}
                        </dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

// ─── Figure ─────────────────────────────────────────────────────────────────

function Figure({ label, definition, value, chip, note, spark, meter, accent, href }: {
    label: string;
    definition: string;
    value: ReactNode;
    chip?: ReactNode;
    note: string;
    spark?: number[];
    /** 0–1: a thin gauge under the figure. */
    meter?: number | null;
    accent?: boolean;
    href?: string;
}) {
    const body = (
        <div className={cn(BOARD_CARD, "flex h-full flex-col p-4", href && "transition-shadow hover:shadow-[0_4px_16px_-6px_rgb(0_0_0/0.12)]")}>
            <div className="flex items-center justify-between gap-2">
                <p className={cn(BOARD_LABEL, DEFINED)}>{label}</p>
                {chip}
            </div>
            <p className={cn(BOARD_VALUE, "mt-0.5")}>{value}</p>
            <p className="flex items-center gap-1 text-[13px] text-ink-3">
                {note}
                {href && <ChevronRight className="size-3.5 text-ink-4" aria-hidden />}
            </p>
            {spark && spark.length > 1 && <div className="mt-auto pt-3"><Spark values={spark} /></div>}
            {meter != null && (
                <div className="mt-auto pt-3">
                    <div className="h-2 rounded-full bg-surface-3" aria-hidden>
                        <div className={cn("h-full rounded-full", accent ? "bg-accent" : "bg-primary-400")} style={{ width: `${Math.max(2, Math.min(100, meter * 100))}%` }} />
                    </div>
                </div>
            )}
        </div>
    );
    return (
        <Definition text={definition} className="rounded-2xl">
            {href ? <Link href={href} className={cn("block h-full rounded-2xl", FOCUS_RING)}>{body}</Link> : body}
        </Definition>
    );
}

// ─── Recent RDV ─────────────────────────────────────────────────────────────

const SAS_STATUS: Record<"PENDING" | "CONFIRMED" | "CANCELLED", { label: string; variant: "warning" | "success" | "danger" }> = {
    PENDING: { label: "À valider", variant: "warning" },
    CONFIRMED: { label: "Validé", variant: "success" },
    CANCELLED: { label: "Annulé", variant: "danger" },
};

const meetingFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

function RecentRdvCard({ period }: { period: ManagerHomePeriod | null }) {
    const items = period?.recentMeetings ?? [];
    const pending = items.filter((i) => i.confirmationStatus === "PENDING").length;
    return (
        <section aria-labelledby="mgr-recent" className={CARD}>
            <CardHead
                id="mgr-recent"
                title="Derniers RDV décrochés"
                sub={pending > 0 ? `${formatInt(pending)} ${pending > 1 ? "attendent" : "attend"} votre validation dans le SAS.` : "Les plus récents en premier."}
                right={<Link href="/manager/rdv" className={cn("text-[13px] font-medium text-primary-600 hover:underline", FOCUS_RING)}>Ouvrir le SAS RDV</Link>}
            />
            {!period ? (
                <div className="grid gap-2 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Shimmer key={i} className="h-14" />)}</div>
            ) : items.length === 0 ? (
                <Empty>Aucun RDV sur cette période.</Empty>
            ) : (
                <ul className="-mx-2 grid gap-x-4 gap-y-0.5 lg:grid-cols-2">
                    {items.slice(0, 8).map((item) => {
                        const status = SAS_STATUS[item.confirmationStatus] ?? SAS_STATUS.PENDING;
                        const who = item.contactName ?? item.companyName ?? "Contact";
                        return (
                            <li key={item.id} className="flex min-h-[56px] items-center gap-3 rounded-[10px] px-2 py-2 transition-colors hover:bg-surface-2">
                                <span className="w-[6.5rem] shrink-0">
                                    <span className="block text-[13px] font-semibold text-ink">{relativeTime(item.createdAt)}</span>
                                    <span className="block truncate text-xs text-ink-3">par {item.sdrName}</span>
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium text-ink">{who}</span>
                                    <span className="block truncate text-xs text-ink-3">
                                        {[item.contactName ? item.companyName : null, item.missionName, item.meetingAt ? meetingFmt.format(new Date(item.meetingAt)) : null].filter(Boolean).join(" · ")}
                                    </span>
                                </span>
                                <Badge variant={status.variant}>{status.label}</Badge>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}

// ─── Skeleton ───────────────────────────────────────────────────────────────

export function ManagerDashboardSkeleton() {
    return (
        <div className="w-full space-y-4 pb-12" aria-busy="true" aria-label="Chargement du tableau de bord">
            <div className="flex flex-col justify-between gap-4 pt-1 xl:flex-row xl:items-end">
                <div className="space-y-2.5">
                    <Shimmer className="h-9 w-72 rounded-xl" />
                    <Shimmer className="h-4 w-64 max-w-full rounded-lg" />
                </div>
                <div className="flex flex-wrap gap-2">
                    <Shimmer className="h-9 w-36 rounded-xl" />
                    <Shimmer className="h-11 w-40 rounded-2xl" />
                </div>
            </div>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
                <Shimmer className="h-[400px] rounded-2xl" />
                <Shimmer className="h-[400px] rounded-2xl" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[0, 1, 2, 3].map((i) => <Shimmer key={i} className="h-[136px] rounded-2xl" />)}
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {[0, 1, 2, 3].map((i) => <Shimmer key={i} className="h-[300px] rounded-2xl" />)}
            </div>
        </div>
    );
}
