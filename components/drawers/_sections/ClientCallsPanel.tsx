"use client";

/**
 * "Appels" view of the client drawer.
 *
 * One toolbar drives everything under it: period, mission, SDR, result chips and
 * a search box. The KPI tiles and the day list are computed from the same
 * filtered set, so the figures always match what is listed. Result chips show
 * the count *under the other filters*, which is what makes them useful for
 * answering "where did the RDV come from this week?" in two clicks.
 *
 * The day blocks and call cards are the ones the client portal uses (see
 * components/activity/CallActivity.tsx): the manager sees what the client sees,
 * plus the SDR.
 */

import { useMemo, useState, type ReactNode } from "react";
import {
    CalendarCheck,
    Check,
    ChevronDown,
    PhoneCall,
    Search,
    TrendingUp,
    User as UserIcon,
    X,
    Briefcase,
} from "@/components/icons";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatCard } from "@/components/ui/StatCard";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/shadcn/dropdown-menu";
import { canonicalStatus } from "@/lib/statuses/catalog";
import { DayBlock, type NormalizedCall, type ResultMeta } from "@/components/activity/CallActivity";
import { ACTION_RESULT_LABELS } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface CallActionRow {
    id: string;
    createdAt: string;
    callbackDate?: string | null;
    result: string;
    note?: string | null;
    duration?: number | null;
    sdr: { id: string; name: string | null };
    company?: { id: string; name: string } | null;
    contact?: {
        firstName?: string | null;
        lastName?: string | null;
        title?: string | null;
        company?: { id: string; name: string } | null;
    } | null;
    campaign: { id: string; name: string; mission: { id: string; name: string } };
}

type Period = "7" | "30" | "all";

const PERIOD_DAYS: Record<Exclude<Period, "all">, number> = { "7": 7, "30": 30 };

/** Module-level so the render stays pure (react-hooks/purity). */
function windowStart(days: number): number {
    return Date.now() - days * 24 * 60 * 60 * 1000;
}

function normalize(text: string): string {
    return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function toNormalizedCall(a: CallActionRow): NormalizedCall {
    return {
        id: a.id,
        createdAt: a.createdAt,
        callbackDate: a.callbackDate ?? null,
        result: a.result,
        note: a.note ?? null,
        duration: a.duration ?? null,
        company: a.company ? { name: a.company.name } : null,
        contact: {
            firstName: a.contact?.firstName ?? null,
            lastName: a.contact?.lastName ?? null,
            title: a.contact?.title ?? null,
            email: null,
            phone: null,
            company: { name: a.contact?.company?.name ?? a.company?.name ?? "—" },
        },
        campaign: { name: a.campaign.name, mission: { name: a.campaign.mission.name } },
    };
}

/** Dropdown trigger that looks like a BoardUI filter chip. */
function FilterMenu({
    label,
    icon,
    valueLabel,
    onClear,
    children,
}: {
    label: string;
    icon: ReactNode;
    /** Label of the selected option, or null when nothing is selected. */
    valueLabel: string | null;
    onClear: () => void;
    children: ReactNode;
}) {
    const active = valueLabel !== null;
    return (
        <span
            className={cn(
                "inline-flex h-8 items-center rounded-chip border text-xs font-semibold transition-[background-color,border-color,color] duration-150",
                active
                    ? "border-primary-200 bg-primary-50 text-primary-700"
                    : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
            )}
        >
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <button
                        type="button"
                        className="inline-flex h-full items-center gap-1.5 rounded-chip pl-3 pr-2.5 outline-none focus-visible:ring-4 focus-visible:ring-primary-500/12"
                        aria-label={active ? `${label} : ${valueLabel}` : label}
                    >
                        <span aria-hidden className="flex size-3.5 items-center justify-center">{icon}</span>
                        <span className="max-w-[160px] truncate">{active ? valueLabel : label}</span>
                        {!active && <ChevronDown className="size-3.5 text-ink-4" aria-hidden />}
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-72 min-w-[200px] overflow-y-auto">
                    {children}
                </DropdownMenuContent>
            </DropdownMenu>
            {active && (
                <button
                    type="button"
                    onClick={onClear}
                    aria-label={`Retirer le filtre ${label}`}
                    className="mr-1 inline-flex size-6 items-center justify-center rounded-full text-current/70 hover:bg-black/5 hover:text-current"
                >
                    <X className="size-3.5" aria-hidden />
                </button>
            )}
        </span>
    );
}

function MenuOption({ selected, onSelect, children }: { selected: boolean; onSelect: () => void; children: ReactNode }) {
    return (
        <DropdownMenuItem onSelect={onSelect} className="justify-between gap-3">
            <span className={cn("truncate", selected && "font-semibold text-primary-700")}>{children}</span>
            {selected && <Check className="size-4 shrink-0 text-primary-600" aria-hidden />}
        </DropdownMenuItem>
    );
}

export function ClientCallsPanel({
    actions,
    statusOrder,
    resultMeta,
    sdrOnCall,
    footer,
}: {
    actions: CallActionRow[];
    statusOrder: string[];
    resultMeta: ResultMeta;
    /** Back-office-only line on each call card (which SDR made it). */
    sdrOnCall?: boolean;
    /** Rendered under the list (the administrative timeline). */
    footer?: ReactNode;
}) {
    const [period, setPeriod] = useState<Period>("30");
    const [missionId, setMissionId] = useState<string | null>(null);
    const [sdrId, setSdrId] = useState<string | null>(null);
    const [results, setResults] = useState<string[]>([]);
    const [query, setQuery] = useState("");

    const missions = useMemo(() => {
        const map = new Map<string, string>();
        actions.forEach((a) => map.set(a.campaign.mission.id, a.campaign.mission.name));
        return [...map].map(([id, name]) => ({ id, name }));
    }, [actions]);

    const sdrs = useMemo(() => {
        const map = new Map<string, string>();
        actions.forEach((a) => map.set(a.sdr.id, a.sdr.name ?? "SDR"));
        return [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "fr"));
    }, [actions]);

    // Everything except the result filter: the chips count against this set.
    const scoped = useMemo(() => {
        const from = period === "all" ? null : windowStart(PERIOD_DAYS[period]);
        const needle = normalize(query.trim());
        return actions.filter((a) => {
            if (from !== null && new Date(a.createdAt).getTime() < from) return false;
            if (missionId && a.campaign.mission.id !== missionId) return false;
            if (sdrId && a.sdr.id !== sdrId) return false;
            if (needle) {
                const hay = normalize(
                    [a.contact?.firstName, a.contact?.lastName, a.contact?.company?.name, a.company?.name]
                        .filter(Boolean)
                        .join(" "),
                );
                if (!hay.includes(needle)) return false;
            }
            return true;
        });
    }, [actions, period, missionId, sdrId, query]);

    const visible = useMemo(
        () => (results.length ? scoped.filter((a) => results.includes(canonicalStatus(a.result))) : scoped),
        [scoped, results],
    );

    const resultCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        scoped.forEach((a) => {
            const code = canonicalStatus(a.result);
            counts[code] = (counts[code] ?? 0) + 1;
        });
        return counts;
    }, [scoped]);

    const resultCodes = useMemo(() => {
        const known = statusOrder.filter((k) => (resultCounts[k] ?? 0) > 0);
        const rest = Object.keys(resultCounts)
            .filter((k) => !statusOrder.includes(k))
            .sort();
        return [...known, ...rest];
    }, [statusOrder, resultCounts]);

    const days = useMemo(() => {
        const groups = new Map<string, CallActionRow[]>();
        visible.forEach((a) => {
            const key = new Date(a.createdAt).toLocaleDateString("fr-CA");
            const list = groups.get(key);
            if (list) list.push(a);
            else groups.set(key, [a]);
        });
        return [...groups].sort((x, y) => (x[0] < y[0] ? 1 : -1));
    }, [visible]);

    const sdrByCallId = useMemo(() => new Map(actions.map((a) => [a.id, a.sdr.name])), [actions]);

    const meetings = visible.filter((a) => a.result === "MEETING_BOOKED").length;
    const conversion = visible.length > 0 ? Math.round((meetings / visible.length) * 1000) / 10 : null;
    const activeDays = days.length;

    const filtersActive = period !== "30" || Boolean(missionId || sdrId || results.length || query.trim());
    const resetAll = () => {
        setPeriod("30");
        setMissionId(null);
        setSdrId(null);
        setResults([]);
        setQuery("");
    };
    const toggleResult = (code: string) =>
        setResults((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));

    const selectedMission = missions.find((m) => m.id === missionId);
    const selectedSdr = sdrs.find((s) => s.id === sdrId);
    // Re-mount the day list when the filters change so days open/close sensibly.
    const listKey = [period, missionId, sdrId, results.join(","), query].join("|");
    const truncated = actions.length >= 80;

    if (actions.length === 0) {
        return (
            <div className="space-y-4">
                <EmptyState
                    icon={PhoneCall}
                    title="Aucun appel pour ce client"
                    description="Les appels des SDR sur ses missions apparaîtront ici dès le premier appel."
                />
                {footer}
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* KPIs of what is listed below */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <StatCard density="compact" label="Appels" value={visible.length} icon={PhoneCall} />
                <StatCard
                    density="compact"
                    label="RDV pris"
                    value={meetings}
                    icon={CalendarCheck}
                    iconBg="bg-emerald-50"
                    iconColor="text-emerald-600"
                />
                <StatCard
                    density="compact"
                    label="Taux de RDV"
                    value={conversion === null ? "—" : `${String(conversion).replace(".", ",")} %`}
                    icon={TrendingUp}
                />
                <StatCard density="compact" label="Jours avec appels" value={activeDays} icon={Briefcase} />
            </div>

            {/* One toolbar for every filter */}
            <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                    <SegmentedControl<Period>
                        ariaLabel="Période"
                        size="sm"
                        value={period}
                        onChange={setPeriod}
                        options={[
                            { value: "7", label: "7 jours" },
                            { value: "30", label: "30 jours" },
                            { value: "all", label: "Tout" },
                        ]}
                    />

                    <FilterMenu
                        label="Mission"
                        icon={<Briefcase className="size-3.5" />}
                        valueLabel={selectedMission?.name ?? null}
                        onClear={() => setMissionId(null)}
                    >
                        <MenuOption selected={missionId === null} onSelect={() => setMissionId(null)}>
                            Toutes les missions
                        </MenuOption>
                        <DropdownMenuSeparator />
                        {missions.map((m) => (
                            <MenuOption key={m.id} selected={missionId === m.id} onSelect={() => setMissionId(m.id)}>
                                {m.name}
                            </MenuOption>
                        ))}
                    </FilterMenu>

                    {sdrOnCall !== false && (
                        <FilterMenu
                            label="SDR"
                            icon={<UserIcon className="size-3.5" />}
                            valueLabel={selectedSdr?.name ?? null}
                            onClear={() => setSdrId(null)}
                        >
                            <MenuOption selected={sdrId === null} onSelect={() => setSdrId(null)}>
                                Tous les SDR
                            </MenuOption>
                            <DropdownMenuSeparator />
                            {sdrs.map((s) => (
                                <MenuOption key={s.id} selected={sdrId === s.id} onSelect={() => setSdrId(s.id)}>
                                    {s.name}
                                </MenuOption>
                            ))}
                        </FilterMenu>
                    )}

                    <label className="relative ml-auto block w-full min-w-[180px] sm:w-56">
                        <span className="sr-only">Rechercher un contact ou une société</span>
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-4" aria-hidden />
                        <input
                            type="search"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Contact ou société"
                            className="h-8 w-full rounded-chip border border-line bg-surface pl-8 pr-3 text-xs text-ink placeholder:text-ink-4 outline-none transition-[border-color,box-shadow] hover:border-line-strong focus:border-primary-400 focus:ring-4 focus:ring-primary-500/12"
                        />
                    </label>
                </div>

                {/* Result chips: counts follow the other filters */}
                {resultCodes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par résultat">
                        <Chip selected={results.length === 0} onClick={() => setResults([])} count={scoped.length}>
                            Tous
                        </Chip>
                        {resultCodes.map((code) => {
                            const color = resultMeta[code]?.color ?? "#64748b";
                            return (
                                <Chip
                                    key={code}
                                    selected={results.includes(code)}
                                    onClick={() => toggleResult(code)}
                                    count={resultCounts[code]}
                                >
                                    <span aria-hidden className="size-1.5 rounded-full" style={{ background: color }} />
                                    {resultMeta[code]?.label ?? ACTION_RESULT_LABELS[code] ?? code}
                                </Chip>
                            );
                        })}
                        {filtersActive && (
                            <button
                                type="button"
                                onClick={resetAll}
                                className="ml-1 text-xs font-semibold text-ink-3 underline-offset-2 hover:text-ink hover:underline"
                            >
                                Réinitialiser
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* Days, newest first */}
            {days.length === 0 ? (
                <EmptyState
                    variant="inline"
                    icon={Search}
                    title="Aucun appel avec ces filtres"
                    description={
                        period !== "all"
                            ? "Essayez « Tout » ou retirez un filtre."
                            : "Retirez un filtre pour élargir la liste."
                    }
                    action={
                        <button
                            type="button"
                            onClick={resetAll}
                            className="inline-flex h-8 items-center rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink-2 hover:bg-surface-2"
                        >
                            Réinitialiser les filtres
                        </button>
                    }
                />
            ) : (
                <div className="space-y-3" key={listKey}>
                    {days.map(([day, rows], index) => (
                        <DayBlock
                            key={day}
                            dateKey={day}
                            calls={rows.map(toNormalizedCall)}
                            statusOrder={statusOrder}
                            resultMeta={resultMeta}
                            defaultOpen={index === 0 || results.length > 0 || Boolean(query.trim())}
                            showResultFilter={false}
                            renderCallExtra={
                                sdrOnCall === false
                                    ? undefined
                                    : (call) => {
                                          const sdr = sdrByCallId.get(call.id);
                                          return sdr ? (
                                              <span className="flex items-center gap-1 text-[11px] font-semibold text-primary-600">
                                                  <UserIcon className="size-3" />
                                                  {sdr}
                                              </span>
                                          ) : null;
                                      }
                            }
                        />
                    ))}
                </div>
            )}

            {truncated && (
                <p className="text-center text-xs text-ink-3">
                    Les 80 derniers appels du client. Pour l&apos;historique complet, voir l&apos;onglet Performance.
                </p>
            )}
            {footer}
        </div>
    );
}
