"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import {
    ChevronLeft,
    ChevronRight,
    CalendarDays,
    Clock,
    Phone,
    Mail,
    Linkedin,
    Briefcase,
    X,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { LoadError, LoadingState } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";

// ============================================
// TYPES
// ============================================

interface ScheduleBlock {
    id: string;
    date: string;
    startTime: string;
    endTime: string;
    status: string;
    suggestionStatus: string | null;
    notes: string | null;
    sdrId: string;
    missionId: string;
    allocationId: string | null;
    mission: {
        id: string;
        name: string;
        channel: string;
        client: { id: string; name: string };
    };
    createdBy: { id: string; name: string };
}

interface SdrAbsence {
    id: string;
    startDate: string;
    endDate: string;
    type: string;
    impactsPlanning: boolean;
    note: string | null;
}

interface SdrCapacity {
    id: string;
    month: string;
    baseWorkingDays: number;
    effectiveAvailableDays: number;
}

interface SdrAllocation {
    id: string;
    allocatedDays: number;
    scheduledDays: number;
    status: string;
    missionMonthPlan: {
        id: string;
        month: string;
        mission: { id: string; name: string };
    };
}

interface SdrData {
    id: string;
    name: string;
    email: string;
    role: string;
    capacities: SdrCapacity[];
    absences: SdrAbsence[];
    allocations: SdrAllocation[];
}

interface Mission {
    id: string;
    name: string;
    channel: string;
    channels: string[];
    client: { id: string; name: string };
}

interface MonthlyData {
    month: string;
    daysInMonth: number;
    sdr: SdrData;
    blocks: ScheduleBlock[];
    blocksByDate: Record<string, ScheduleBlock[]>;
    missions: Mission[];
}

interface MonthCell {
    date: string;
    day: number;
    isToday: boolean;
    isCurrentMonth: boolean;
}

// ============================================
// CONSTANTS
// ============================================

const DAY_LABELS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const CHANNEL_ICONS: Record<string, typeof Phone> = { CALL: Phone, EMAIL: Mail, LINKEDIN: Linkedin };
const CHANNEL_LABELS: Record<string, string> = { CALL: "Appels", EMAIL: "Emails", LINKEDIN: "LinkedIn" };
// The channel is always written (icon + hidden label); the tint only repeats it.
const CHANNEL_TONES: Record<string, string> = {
    CALL: "bg-success-soft text-success-ink",
    EMAIL: "bg-info-soft text-info-ink",
    LINKEDIN: "bg-primary-50 text-primary-700",
};
const DEFAULT_TONE = "bg-surface-3 text-ink-2";

// ============================================
// UTILITY FUNCTIONS
// ============================================

/** Today as « YYYY-MM-DD » in Paris, where the planning is made. */
function todayInParis(): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
}

function currentMonthInParis(): string {
    return todayInParis().slice(0, 7);
}

/** « YYYY-MM-DD » read as a calendar day (no time zone shift). */
function parseDay(dateStr: string): Date {
    const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d);
}

function formatMonthLabel(month: string): string {
    const [year, mon] = month.split("-").map(Number);
    const date = new Date(year, mon - 1, 1);
    return date.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
}

function formatDateLabel(dateStr: string): string {
    return parseDay(dateStr).toLocaleDateString("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
    });
}

function slotCount(n: number): string {
    return n === 1 ? "1 créneau" : `${n} créneaux`;
}

// ============================================
// MAIN PAGE COMPONENT
// ============================================

export default function SdrCalendarPage() {
    const { data: session } = useSession();

    const [month, setMonth] = useState(currentMonthInParis);
    const [data, setData] = useState<MonthlyData | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [selectedDate, setSelectedDate] = useState<string | null>(null);

    const fetchMonthly = useCallback(async () => {
        if (!session?.user?.id) return;
        setLoading(true);
        try {
            const res = await fetch(`/api/planning/me?month=${month}`);
            const json = await res.json().catch(() => null);
            if (res.ok && json?.success) {
                setData(json.data);
                setLoadFailed(false);
            } else {
                setLoadFailed(true);
            }
        } catch {
            setLoadFailed(true);
        } finally {
            setLoading(false);
        }
    }, [month, session?.user?.id]);

    useEffect(() => {
        void fetchMonthly();
    }, [fetchMonthly]);

    useEffect(() => {
        setSelectedDate(null);
    }, [month]);

    // Data of another month must never be drawn under this month's title.
    const monthData = data && data.month === month ? data : null;

    const calendarGrid = useMemo(() => {
        if (!monthData) return [];
        const [year, mon] = month.split("-").map(Number);
        let startDow = new Date(year, mon - 1, 1).getDay() - 1;
        if (startDow < 0) startDow = 6;

        const cells: MonthCell[] = [];
        const prevMonthDays = new Date(year, mon - 1, 0).getDate();
        for (let i = startDow - 1; i >= 0; i--) {
            const d = prevMonthDays - i;
            const pm = mon - 1 <= 0 ? 12 : mon - 1;
            const py = mon - 1 <= 0 ? year - 1 : year;
            cells.push({
                date: `${py}-${String(pm).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
                day: d,
                isToday: false,
                isCurrentMonth: false,
            });
        }

        const todayStr = todayInParis();
        for (let d = 1; d <= monthData.daysInMonth; d++) {
            const dateStr = `${year}-${String(mon).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            cells.push({ date: dateStr, day: d, isToday: dateStr === todayStr, isCurrentMonth: true });
        }

        const remaining = 7 - (cells.length % 7);
        if (remaining < 7) {
            for (let d = 1; d <= remaining; d++) {
                const nm = mon + 1 > 12 ? 1 : mon + 1;
                const ny = mon + 1 > 12 ? year + 1 : year;
                cells.push({
                    date: `${ny}-${String(nm).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
                    day: d,
                    isToday: false,
                    isCurrentMonth: false,
                });
            }
        }

        return cells;
    }, [monthData, month]);

    const weeks = useMemo(() => {
        const result: MonthCell[][] = [];
        for (let i = 0; i < calendarGrid.length; i += 7) {
            result.push(calendarGrid.slice(i, i + 7));
        }
        return result;
    }, [calendarGrid]);

    const selectedBlocks = useMemo(() => {
        if (!selectedDate || !monthData) return [];
        return monthData.blocksByDate[selectedDate] ?? [];
    }, [selectedDate, monthData]);

    /** The next day of this month that has a slot, for the empty day panel. */
    const nextPlannedDate = useMemo(() => {
        if (!selectedDate || !monthData) return null;
        return (
            Object.keys(monthData.blocksByDate)
                .filter((d) => d > selectedDate && (monthData.blocksByDate[d]?.length ?? 0) > 0)
                .sort()[0] ?? null
        );
    }, [selectedDate, monthData]);

    const capacity = monthData?.sdr.capacities[0];
    const totalAllocated = monthData?.sdr.allocations.reduce((s, a) => s + a.allocatedDays, 0) ?? 0;
    const totalScheduled = monthData?.blocks.length ?? 0;

    function prevMonth() {
        const [year, mon] = month.split("-").map(Number);
        const date = new Date(year, mon - 2, 1);
        setMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
    }

    function nextMonth() {
        const [year, mon] = month.split("-").map(Number);
        const date = new Date(year, mon, 1);
        setMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
    }

    function goToToday() {
        setMonth(currentMonthInParis());
    }

    const iconButton = cn(
        "inline-flex size-9 items-center justify-center rounded-control text-ink-3 transition-colors duration-150 hover:bg-surface-2 hover:text-ink active:scale-[0.96] motion-reduce:active:scale-100",
        FOCUS_RING,
    );

    return (
        // Natural flow inside the shell's content area: no viewport arithmetic,
        // the page scrolls with the rest of the shell.
        <div className="flex flex-col gap-4">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-transparent bg-surface px-4 py-3 shadow-edge">
                <div className="flex items-center gap-2">
                    <button type="button" onClick={prevMonth} aria-label="Mois précédent" className={iconButton}>
                        <ChevronLeft className="size-5" absoluteStrokeWidth aria-hidden />
                    </button>
                    <h1 className="min-w-[160px] text-center text-[20px] font-semibold capitalize text-ink" aria-live="polite">
                        {formatMonthLabel(month)}
                    </h1>
                    <button type="button" onClick={nextMonth} aria-label="Mois suivant" className={iconButton}>
                        <ChevronRight className="size-5" absoluteStrokeWidth aria-hidden />
                    </button>
                    <button
                        type="button"
                        onClick={goToToday}
                        className={cn(
                            "ml-1 rounded-control bg-primary-50 px-3 py-1.5 text-[14px] font-medium text-primary-700 transition-colors duration-150 hover:bg-primary-100 active:scale-[0.96] motion-reduce:active:scale-100",
                            FOCUS_RING,
                        )}
                    >
                        Aujourd&apos;hui
                    </button>
                </div>

                {monthData && (
                    <dl className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px]">
                        {capacity && (
                            <div className="flex items-center gap-1.5">
                                <dt className="text-ink-3">Jours disponibles</dt>
                                <dd className="font-semibold tabular-nums text-ink">{capacity.effectiveAvailableDays}</dd>
                            </div>
                        )}
                        <div className="flex items-center gap-1.5">
                            <dt className="text-ink-3">Jours alloués</dt>
                            <dd className="font-semibold tabular-nums text-ink">{totalAllocated}</dd>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <dt className="text-ink-3">Créneaux planifiés</dt>
                            <dd className="font-semibold tabular-nums text-ink">{totalScheduled}</dd>
                        </div>
                    </dl>
                )}
            </div>

            {loadFailed && !loading ? (
                <LoadError what={`votre calendrier de ${formatMonthLabel(month)}`} onRetry={() => void fetchMonthly()} retrying={loading} />
            ) : !monthData ? (
                <LoadingState message="Chargement du calendrier" />
            ) : (
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                    {/* Calendar grid */}
                    <div
                        className={cn(
                            "min-w-0 flex-1 overflow-hidden rounded-card border border-transparent bg-surface shadow-edge",
                            loading && "opacity-60",
                        )}
                        aria-busy={loading || undefined}
                    >
                        <div className="grid grid-cols-7 border-b border-line-subtle bg-surface-2">
                            {DAY_LABELS.map((label, index) => (
                                <div
                                    key={label}
                                    className={cn(
                                        "py-2.5 text-center text-[12px] font-semibold",
                                        index >= 5 ? "text-ink-3" : "text-ink-2",
                                    )}
                                >
                                    <span className="hidden xl:inline">{label}</span>
                                    <span className="xl:hidden" aria-hidden>{label.slice(0, 3)}</span>
                                    <span className="sr-only xl:hidden">{label}</span>
                                </div>
                            ))}
                        </div>

                        <div>
                            {weeks.map((week, weekIndex) => (
                                <div key={weekIndex} className="grid grid-cols-7 border-b border-line-subtle last:border-b-0">
                                    {week.map((cell, cellIndex) => {
                                        const dateBlocks = monthData.blocksByDate[cell.date] ?? [];
                                        const isWeekend = cellIndex >= 5;
                                        const hasAbsence = monthData.sdr.absences.some(
                                            (a) => cell.date >= a.startDate.slice(0, 10) && cell.date <= a.endDate.slice(0, 10),
                                        );

                                        if (!cell.isCurrentMonth) {
                                            return (
                                                <div
                                                    key={cell.date}
                                                    aria-hidden
                                                    className="min-h-[96px] border-r border-line-subtle bg-surface-2 px-2 py-2 last:border-r-0"
                                                >
                                                    <span className="text-[13px] text-ink-4">{cell.day}</span>
                                                </div>
                                            );
                                        }

                                        const selected = selectedDate === cell.date;
                                        const label = [
                                            formatDateLabel(cell.date),
                                            cell.isToday ? "aujourd'hui" : null,
                                            dateBlocks.length > 0 ? slotCount(dateBlocks.length) : "aucun créneau",
                                            hasAbsence ? "absence" : null,
                                        ]
                                            .filter(Boolean)
                                            .join(", ");

                                        return (
                                            <button
                                                key={cell.date}
                                                type="button"
                                                aria-pressed={selected}
                                                aria-label={label}
                                                onClick={() => setSelectedDate(selected ? null : cell.date)}
                                                className={cn(
                                                    "relative min-h-[96px] min-w-0 border-r border-line-subtle px-2 py-2 text-left transition-colors duration-150 last:border-r-0 hover:bg-surface-2",
                                                    FOCUS_RING,
                                                    "focus-visible:ring-inset focus-visible:ring-offset-0",
                                                    isWeekend ? "bg-surface-2/60" : "bg-surface",
                                                    hasAbsence && "bg-warning-soft/60",
                                                    selected && "bg-primary-50 ring-2 ring-inset ring-primary-500",
                                                )}
                                            >
                                                <div className="mb-1.5 flex items-center justify-between gap-1">
                                                    <span
                                                        className={cn(
                                                            "flex size-7 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums",
                                                            cell.isToday ? "bg-primary text-primary-fg" : "text-ink-2",
                                                        )}
                                                    >
                                                        {cell.day}
                                                    </span>
                                                    <span className="flex items-center gap-1" aria-hidden>
                                                        {hasAbsence && (
                                                            <span className="rounded-full bg-warning-soft px-1.5 py-0.5 text-[12px] font-medium text-warning-ink">
                                                                Absent
                                                            </span>
                                                        )}
                                                        {dateBlocks.length > 0 && (
                                                            <span className="rounded-full bg-primary-50 px-1.5 py-0.5 text-[12px] font-semibold tabular-nums text-primary-700">
                                                                {dateBlocks.length}
                                                            </span>
                                                        )}
                                                    </span>
                                                </div>

                                                <div className="space-y-1" aria-hidden>
                                                    {dateBlocks.slice(0, 3).map((block) => {
                                                        const Icon = CHANNEL_ICONS[block.mission.channel] ?? Briefcase;
                                                        return (
                                                            <div
                                                                key={block.id}
                                                                className={cn(
                                                                    "flex items-center gap-1 rounded-control px-1.5 py-0.5 text-[12px]",
                                                                    CHANNEL_TONES[block.mission.channel] ?? DEFAULT_TONE,
                                                                )}
                                                            >
                                                                <Icon className="size-3 shrink-0" absoluteStrokeWidth />
                                                                <span className="truncate">{block.mission.client.name}</span>
                                                            </div>
                                                        );
                                                    })}
                                                    {dateBlocks.length > 3 && (
                                                        <div className="py-0.5 text-center text-[12px] text-ink-3 tabular-nums">
                                                            {dateBlocks.length - 3 === 1 ? "1 autre" : `${dateBlocks.length - 3} autres`}
                                                        </div>
                                                    )}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Day detail: beside the grid on wide screens (and shrinking with it), below it otherwise. */}
                    {selectedDate && (
                        <section
                            aria-labelledby="sdr-calendar-day-title"
                            className="flex w-full min-w-0 flex-col rounded-card border border-transparent bg-surface shadow-edge lg:w-auto lg:min-w-[260px] lg:flex-[0_1_360px]"
                        >
                            <div className="flex items-center justify-between gap-2 border-b border-line-subtle px-4 py-3">
                                <div className="min-w-0">
                                    <h2 id="sdr-calendar-day-title" className="text-[16px] font-semibold capitalize text-ink">
                                        {formatDateLabel(selectedDate)}
                                    </h2>
                                    <p className="text-[13px] tabular-nums text-ink-3">
                                        {selectedBlocks.length === 0 ? "Aucun créneau" : slotCount(selectedBlocks.length)}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSelectedDate(null)}
                                    aria-label="Fermer le détail du jour"
                                    className={iconButton}
                                >
                                    <X className="size-5" absoluteStrokeWidth aria-hidden />
                                </button>
                            </div>

                            <div className="space-y-3 p-4">
                                {selectedBlocks.length === 0 ? (
                                    <div className="py-6 text-center">
                                        <CalendarDays className="mx-auto mb-3 size-10 text-ink-4" absoluteStrokeWidth aria-hidden />
                                        <p className="text-[14px] font-medium text-ink-2">Aucun créneau ce jour</p>
                                        <p className="mx-auto mt-1 max-w-[32ch] text-[13px] text-ink-3">
                                            Votre manager pose vos créneaux de mission dans le planning.
                                        </p>
                                        {nextPlannedDate && (
                                            <button
                                                type="button"
                                                onClick={() => setSelectedDate(nextPlannedDate)}
                                                className={cn(
                                                    "mt-4 rounded-control border border-transparent bg-surface-2 px-3 py-1.5 text-[13px] font-medium text-ink shadow-edge transition-colors duration-150 hover:bg-surface-3 active:scale-[0.96] motion-reduce:active:scale-100",
                                                    FOCUS_RING,
                                                )}
                                            >
                                                Voir le prochain jour planifié, {formatDateLabel(nextPlannedDate)}
                                            </button>
                                        )}
                                    </div>
                                ) : (
                                    selectedBlocks.map((block) => {
                                        const Icon = CHANNEL_ICONS[block.mission.channel] ?? Briefcase;
                                        return (
                                            <article key={block.id} className="rounded-panel bg-surface-2 p-3">
                                                <div className="flex items-start gap-3">
                                                    <div
                                                        className={cn(
                                                            "flex size-9 shrink-0 items-center justify-center rounded-control",
                                                            CHANNEL_TONES[block.mission.channel] ?? DEFAULT_TONE,
                                                        )}
                                                    >
                                                        <Icon className="size-4" absoluteStrokeWidth aria-hidden />
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <h3 className="truncate text-[14px] font-semibold text-ink" title={block.mission.name}>
                                                            {block.mission.name}
                                                        </h3>
                                                        <p className="truncate text-[13px] text-ink-3" title={block.mission.client.name}>
                                                            {block.mission.client.name}
                                                            {CHANNEL_LABELS[block.mission.channel] && `. ${CHANNEL_LABELS[block.mission.channel]}`}
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="mt-2 flex items-center gap-1.5 text-[13px] text-ink-2">
                                                    <Clock className="size-4 text-ink-3" absoluteStrokeWidth aria-hidden />
                                                    <span className="tabular-nums">
                                                        De {block.startTime.slice(0, 5)} à {block.endTime.slice(0, 5)}
                                                    </span>
                                                </div>

                                                {block.notes && (
                                                    <p className="mt-2 whitespace-pre-wrap break-words rounded-control bg-surface p-2 text-[13px] text-ink-2">
                                                        {block.notes}
                                                    </p>
                                                )}

                                                {block.suggestionStatus === "SUGGESTED" && (
                                                    <span className="mt-2 inline-block rounded-chip bg-warning-soft px-2 py-0.5 text-[12px] font-medium text-warning-ink">
                                                        Suggéré
                                                    </span>
                                                )}
                                            </article>
                                        );
                                    })
                                )}
                            </div>
                        </section>
                    )}
                </div>
            )}
        </div>
    );
}
