"use client";

/**
 * Shared pieces of the BoardUI date pickers, adapted to the CRM.
 *
 * Source: BoardUI components/base/date-picker (shared, date-picker,
 * date-range-picker, meeting-scheduler), MIT,
 * (c) 2026 Mertcan Dundar Esmergul, https://github.com/BoardUI/boardui.
 * Kept: the grey 24 px panel holding a white 16 px month card, 32 px day cells
 * with an 8 px radius, the blue-300 selected day and blue-100 range band, the
 * editable DD/MM/YYYY chips, neutral presets and time slots.
 * Changed: plain buttons instead of react-aria, Kubai icons, French copy,
 * tighter rows so the panel fits a 600 px high laptop window.
 */

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { addMonths, format, isSameDay, isSameMonth, startOfMonth } from "date-fns";
import { fr } from "date-fns/locale";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { clampDay, dayKey, isDayOut, keyTarget, monthCells, parseValue, type DayBounds } from "@/lib/date-picker/dates";
import { cn } from "@/lib/utils";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500";

/** Quick-select and time-slot rows. */
export const PICKER_ROW = cn("rounded-[10px] px-2 py-1.5 text-[13px] font-medium leading-5 text-[#0a0a0a] transition-colors duration-150", FOCUS);
export const PICKER_ROW_IDLE = "hover:bg-[#e5e5e5]/70";
export const PICKER_ROW_ACTIVE = "bg-[#e5e5e5]";
export const PICKER_SECONDARY = cn(
    "h-8 rounded-[10px] border border-[#e5e5e5] bg-white px-3 text-[13px] font-medium text-[#0a0a0a] shadow-xs transition-colors duration-150 hover:bg-[#f5f5f5]",
    FOCUS,
);
export const PICKER_PRIMARY =
    "h-8 rounded-[10px] bg-primary px-3 text-[13px] font-medium text-primary-fg shadow-xs transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40";

export const monthTitle = (d: Date) => {
    const s = format(d, "LLLL yyyy", { locale: fr });
    return s[0].toUpperCase() + s.slice(1);
};
export const shortDay = (d: Date) => format(d, "d MMM yyyy", { locale: fr });

const GAP = 4;
const EDGE = 8;

/**
 * The floating panel: portalled above modals and drawers, kept inside the
 * window, flipped above the field when there is no room below. It keeps its
 * clicks and keys to itself so the dialog, menu or page shortcuts underneath
 * don't react to them.
 */
export function PickerPopover({
    anchor,
    label,
    onDismiss,
    className,
    children,
}: {
    anchor: RefObject<HTMLElement | null>;
    label: string;
    onDismiss: (reason: "escape" | "outside") => void;
    className?: string;
    children: ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const dismiss = useRef(onDismiss);
    useEffect(() => {
        dismiss.current = onDismiss;
    });

    useLayoutEffect(() => {
        const panel = ref.current;
        if (!panel) return;
        const place = () => {
            const a = anchor.current?.getBoundingClientRect();
            if (!a) return;
            const w = panel.offsetWidth;
            const h = panel.offsetHeight;
            const below = a.bottom + GAP;
            const above = a.top - GAP - h;
            const fitsBelow = below + h <= window.innerHeight - EDGE;
            const top = fitsBelow ? below : above >= EDGE ? above : window.innerHeight - EDGE - h;
            panel.style.top = `${Math.max(EDGE, top)}px`;
            panel.style.left = `${Math.max(EDGE, Math.min(a.left, window.innerWidth - EDGE - w))}px`;
        };
        place();
        const observer = new ResizeObserver(place);
        observer.observe(panel);
        window.addEventListener("scroll", place, true);
        window.addEventListener("resize", place);
        panel.querySelector<HTMLElement>('[data-day][tabindex="0"]')?.focus({ preventScroll: true });
        return () => {
            observer.disconnect();
            window.removeEventListener("scroll", place, true);
            window.removeEventListener("resize", place);
        };
    }, [anchor]);

    useEffect(() => {
        const onDown = (e: PointerEvent) => {
            const n = e.target as Node;
            if (!ref.current?.contains(n) && !anchor.current?.contains(n)) dismiss.current("outside");
        };
        // On window, before any dialog: Échap closes the calendar only, not the form behind it.
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopImmediatePropagation();
            dismiss.current("escape");
        };
        window.addEventListener("pointerdown", onDown, true);
        window.addEventListener("keydown", onKey, true);
        return () => {
            window.removeEventListener("pointerdown", onDown, true);
            window.removeEventListener("keydown", onKey, true);
        };
    }, [anchor]);

    const trapTab = (e: ReactKeyboardEvent) => {
        e.stopPropagation();
        if (e.key !== "Tab") return;
        const items = Array.from(ref.current?.querySelectorAll<HTMLElement>("button, input") ?? []).filter(
            (el) => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length > 0,
        );
        const edge = e.shiftKey ? items[0] : items.at(-1);
        if (document.activeElement !== edge) return;
        e.preventDefault();
        (e.shiftKey ? items.at(-1) : items[0])?.focus();
    };

    return createPortal(
        <div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            onKeyDown={trapTab}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className={cn(
                "pointer-events-auto fixed z-[99999] max-h-[calc(100dvh-16px)] max-w-[calc(100vw-16px)] overflow-auto rounded-3xl bg-[#f5f5f5] text-left font-normal normal-case tracking-normal shadow-overlay",
                "animate-scale-in motion-reduce:animate-none",
                className,
            )}
        >
            {children}
        </div>,
        document.body,
    );
}

/** One white month card: title, chevrons, days. Handles a single day or a range. */
export function MonthPanel({
    month,
    onMonth,
    bounds,
    start,
    end,
    tabDay,
    today,
    onPick,
    onHover,
    prevClassName,
    nextClassName,
    className,
}: {
    month: Date;
    /** Move the view by n months. */
    onMonth: (delta: number) => void;
    bounds: DayBounds;
    start: Date | null;
    /** Same as `start` (or null) for a single day. */
    end: Date | null;
    /** The one day reachable with Tab. */
    tabDay: Date;
    today: Date;
    onPick: (day: Date) => void;
    onHover?: (day: Date) => void;
    prevClassName?: string;
    nextClassName?: string;
    className?: string;
}) {
    const nav = cn(
        "flex size-7 items-center justify-center rounded-lg text-[#737373] transition-colors duration-150 hover:bg-[#f5f5f5] hover:text-[#0a0a0a] disabled:pointer-events-none disabled:opacity-30",
        FOCUS,
    );
    const last = end ?? start;
    return (
        <div className={cn("w-[280px] shrink-0 rounded-2xl bg-white p-3.5 shadow-xs", className)}>
            <div className="flex items-center justify-between">
                <button
                    type="button"
                    aria-label="Mois précédent"
                    disabled={!!bounds.min && startOfMonth(month) <= bounds.min}
                    onClick={() => onMonth(-1)}
                    className={cn(nav, prevClassName)}
                >
                    <ChevronLeft className="size-4" />
                </button>
                <span className="text-[14px] font-medium leading-5 text-[#0a0a0a]" aria-live="polite">
                    {monthTitle(month)}
                </span>
                <button
                    type="button"
                    aria-label="Mois suivant"
                    disabled={!!bounds.max && startOfMonth(addMonths(month, 1)) > bounds.max}
                    onClick={() => onMonth(1)}
                    className={cn(nav, nextClassName)}
                >
                    <ChevronRight className="size-4" />
                </button>
            </div>
            <div className="mt-1.5 grid grid-cols-7" aria-hidden>
                {["Lu", "Ma", "Me", "Je", "Ve", "Sa", "Di"].map((d) => (
                    <span key={d} className="flex h-7 items-center justify-center text-[12px] font-medium text-[#737373]">
                        {d}
                    </span>
                ))}
            </div>
            <div className="grid grid-cols-7 gap-y-1">
                {monthCells(month).map((d, i) => {
                    if (!d) return <span key={i} className="h-8" aria-hidden />;
                    const isStart = !!start && isSameDay(d, start);
                    const isEnd = !!last && isSameDay(d, last);
                    const edge = isStart || isEnd;
                    const ranged = !!start && !!last && !isSameDay(start, last) && d >= start && d <= last;
                    const isToday = isSameDay(d, today);
                    return (
                        <div key={i} className="relative flex h-8 justify-center">
                            {ranged && (
                                <span
                                    aria-hidden
                                    className={cn(
                                        "absolute inset-y-0 bg-blue-100",
                                        isStart ? "left-1/2" : "left-0",
                                        isEnd ? "right-1/2" : "right-0",
                                        i % 7 === 0 && !isStart && "rounded-l-lg",
                                        i % 7 === 6 && !isEnd && "rounded-r-lg",
                                    )}
                                />
                            )}
                            <button
                                type="button"
                                data-day={dayKey(d)}
                                tabIndex={isSameDay(d, tabDay) ? 0 : -1}
                                disabled={isDayOut(d, bounds)}
                                aria-pressed={edge || ranged}
                                aria-current={isToday ? "date" : undefined}
                                aria-label={format(d, "EEEE d MMMM yyyy", { locale: fr })}
                                onClick={() => onPick(d)}
                                onPointerEnter={onHover && (() => onHover(d))}
                                onFocus={onHover && (() => onHover(d))}
                                className={cn(
                                    "relative flex size-8 items-center justify-center rounded-lg text-[13px] font-medium tabular-nums text-[#0a0a0a] transition-colors duration-100",
                                    "disabled:cursor-not-allowed disabled:text-[#c4c4c4]",
                                    FOCUS,
                                    edge ? "bg-blue-300" : !ranged && "enabled:hover:bg-[#ebebeb]",
                                )}
                            >
                                {d.getDate()}
                                {isToday && (
                                    <span aria-hidden className={cn("absolute bottom-[3px] left-1/2 size-1 -translate-x-1/2 rounded-full", edge ? "bg-[#0a0a0a]" : "bg-blue-500")} />
                                )}
                            </button>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

/** Arrow keys on the day grid. `reveal` must bring the target's month on screen. */
export function onDayKeys(e: ReactKeyboardEvent<HTMLElement>, bounds: DayBounds, reveal: (day: Date) => void) {
    const from = parseValue((e.target as HTMLElement).dataset.day);
    const to = from && keyTarget(e.key, from);
    if (!to) return;
    e.preventDefault();
    const next = clampDay(to, bounds);
    const root = e.currentTarget;
    reveal(next);
    requestAnimationFrame(() => root.querySelector<HTMLElement>(`[data-day="${dayKey(next)}"]`)?.focus());
}

/** The Tab stop of the visible months: the wanted day, or their first open day. */
export function tabStop(wanted: Date, months: Date[], bounds: DayBounds): Date {
    const day = clampDay(wanted, bounds);
    return months.some((m) => isSameMonth(m, day)) ? day : clampDay(startOfMonth(months[0]), bounds);
}

/** Editable chip ("08/12/2026", "14:30"): read on Enter or when leaving it, undone when it makes no sense. */
export function ChipInput({
    label,
    text,
    placeholder,
    onCommit,
    className,
}: {
    label: string;
    text: string;
    placeholder: string;
    /** False when the typed text is refused. */
    onCommit: (typed: string) => boolean;
    className?: string;
}) {
    const [typed, setTyped] = useState<string | null>(null);
    const [refused, setRefused] = useState(false);
    const commit = () => {
        if (typed === null) return;
        if (typed.trim() !== text) setRefused(!onCommit(typed));
        setTyped(null);
    };
    return (
        <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label={label}
            aria-invalid={refused || undefined}
            placeholder={placeholder}
            value={typed ?? text}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
                setTyped(e.target.value);
                setRefused(false);
            }}
            onBlur={commit}
            onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                commit();
            }}
            className={cn(
                "h-8 rounded-[10px] border border-[#e5e5e5] bg-white px-2 text-[13px] font-medium tabular-nums text-[#0a0a0a] shadow-xs outline-none transition-colors duration-100 placeholder:text-[#8a8a8a] focus:border-[#a3a3a3]",
                refused && "border-danger focus:border-danger",
                className,
            )}
        />
    );
}
