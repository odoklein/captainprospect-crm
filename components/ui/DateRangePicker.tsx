"use client";

/**
 * BoardUI date range picker, adapted to the CRM
 * (see datePickerParts for the source, licence and what changed).
 * Two months side by side with quick choices; one month on a narrow window.
 */

import { useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { addMonths, differenceInCalendarDays, format, isSameDay, isSameMonth, startOfMonth } from "date-fns";
import { CalendarRange } from "@/components/icons";
import { cn } from "@/lib/utils";
import { clampDay, dayKey, isDayOut, parseTypedDate, parseValue, pickInRange, rangePresets, type DayRange } from "@/lib/date-picker/dates";
import { ChipInput, MonthPanel, PICKER_PRIMARY, PICKER_ROW, PICKER_ROW_ACTIVE, PICKER_ROW_IDLE, PICKER_SECONDARY, PickerPopover, onDayKeys, shortDay, tabStop } from "./datePickerParts";
import { FIELD_BASE } from "./recipes";

export interface DateRangePickerProps {
    /** "yyyy-MM-dd", or "" for no limit on that side. */
    from: string;
    to: string;
    onChange: (from: string, to: string) => void;
    min?: string;
    max?: string;
    /** Accept "since" and "until": only one of the two dates. */
    allowOpen?: boolean;
    /** Shows "Effacer", which calls this (or empties both dates). */
    clearable?: boolean;
    onClear?: () => void;
    placeholder?: string;
    /** Trigger content, when the caller already words the period. */
    children?: ReactNode;
    /** Small print under the calendar. */
    note?: ReactNode;
    ariaLabel?: string;
    className?: string;
    style?: CSSProperties;
}

export function rangeLabel(from: string, to: string, empty: string): string {
    const a = parseValue(from);
    const b = parseValue(to);
    if (a && b) return isSameDay(a, b) ? shortDay(a) : `${shortDay(a)} → ${shortDay(b)}`;
    if (a) return `Depuis le ${shortDay(a)}`;
    if (b) return `Jusqu'au ${shortDay(b)}`;
    return empty;
}

export function DateRangePicker({ placeholder = "Choisir une période", children, ariaLabel = "Période", className, style, ...panel }: DateRangePickerProps) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const text = rangeLabel(panel.from, panel.to, placeholder);
    const close = (refocus: boolean) => {
        setOpen(false);
        if (refocus) trigger.current?.focus({ preventScroll: true });
    };
    return (
        <>
            <button
                ref={trigger}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-label={`${ariaLabel} : ${text}`}
                onClick={() => setOpen((v) => !v)}
                style={style}
                className={cn("inline-flex cursor-pointer items-center gap-2 whitespace-nowrap text-left", className ?? cn(FIELD_BASE, "h-9 w-auto px-3 text-[13px]"))}
            >
                {children ?? (
                    <>
                        <CalendarRange className="size-4 shrink-0 text-ink-3" aria-hidden />
                        <span className={cn("min-w-0 truncate tabular-nums", !panel.from && !panel.to && "text-ink-4")}>{text}</span>
                    </>
                )}
            </button>
            {open && <Panel anchor={trigger} label={ariaLabel} onClose={close} {...panel} />}
        </>
    );
}

function Panel({
    anchor, label, from, to, onChange, min, max, allowOpen, clearable, onClear, note, onClose,
}: Omit<DateRangePickerProps, "placeholder" | "children" | "ariaLabel" | "className" | "style"> & {
    anchor: RefObject<HTMLButtonElement | null>;
    label: string;
    onClose: (refocus: boolean) => void;
}) {
    const [now] = useState(() => new Date());
    const bounds = useMemo(() => ({ min: parseValue(min), max: parseValue(max) }), [min, max]);
    const [range, setRange] = useState<DayRange>(() => ({ start: parseValue(from), end: parseValue(to) }));
    const [hover, setHover] = useState<Date | null>(null);
    // The end of the range sits in the right-hand month, as most filters look back.
    const [month, setMonth] = useState(() => {
        const a = parseValue(from);
        const b = parseValue(to);
        return startOfMonth(a && b ? a : (a ?? addMonths(clampDay(b ?? now, bounds), -1)));
    });

    const { start, end } = range;
    // While the second day is awaited, the band follows the pointer.
    const shown = start && !end && hover ? pickInRange(range, hover) : range;
    const months = [month, addMonths(month, 1)];
    const complete = start && end;
    const canApply = allowOpen ? !!(start || end) : !!complete;
    const days = complete ? differenceInCalendarDays(end, start) + 1 : 0;

    const reveal = (d: Date) => {
        if (!months.some((m) => isSameMonth(m, d))) setMonth(d < month ? startOfMonth(d) : addMonths(startOfMonth(d), -1));
    };
    const choose = (next: DayRange) => {
        setHover(null);
        setRange(next);
    };
    const typed = (side: "start" | "end") => (raw: string) => {
        if (!raw.trim() && allowOpen) {
            choose({ ...range, [side]: null });
            return true;
        }
        const d = parseTypedDate(raw, now);
        if (!d || isDayOut(d, bounds)) return false;
        const next = { ...range, [side]: d };
        if (next.start && next.end && next.start > next.end) next[side === "start" ? "end" : "start"] = d;
        choose(next);
        reveal(d);
        return true;
    };

    const shared = {
        bounds,
        start: shown.start ?? shown.end,
        end: shown.end ?? shown.start,
        tabDay: tabStop(start ?? end ?? now, months, bounds),
        today: now,
        onMonth: (n: number) => setMonth((m) => addMonths(m, n)),
        onPick: (d: Date) => choose(pickInRange(range, d)),
        onHover: setHover,
    };

    return (
        <PickerPopover anchor={anchor} label={label} onDismiss={(reason) => onClose(reason === "escape")} className="p-2">
            <div className="flex gap-2 max-[760px]:w-[280px] max-[760px]:flex-col">
                <div className="flex w-[124px] shrink-0 flex-col gap-1 pt-1 max-[760px]:w-auto max-[760px]:flex-row max-[760px]:flex-wrap">
                    {rangePresets(now, bounds).map((p) => {
                        const active = start && end && isSameDay(start, p.start) && isSameDay(end, p.end);
                        return (
                            <button
                                key={p.label}
                                type="button"
                                onClick={() => {
                                    choose({ start: p.start, end: p.end });
                                    setMonth(isSameMonth(p.start, p.end) ? addMonths(startOfMonth(p.end), -1) : startOfMonth(p.start));
                                }}
                                className={cn(PICKER_ROW, "text-left", active ? PICKER_ROW_ACTIVE : PICKER_ROW_IDLE)}
                            >
                                {p.label}
                            </button>
                        );
                    })}
                </div>
                <div className="min-w-0">
                    <div className="flex gap-2" onKeyDown={(e) => onDayKeys(e, bounds, reveal)} onPointerLeave={() => setHover(null)}>
                        <MonthPanel month={months[0]} {...shared} nextClassName="min-[761px]:invisible" />
                        <MonthPanel month={months[1]} {...shared} prevClassName="invisible" className="max-[760px]:hidden" />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <ChipInput label="Du" text={start ? format(start, "dd/MM/yyyy") : ""} placeholder="Du" className="w-[98px]" onCommit={typed("start")} />
                        <span className="text-[13px] text-[#737373]" aria-hidden>→</span>
                        <ChipInput label="Au" text={end ? format(end, "dd/MM/yyyy") : ""} placeholder="Au" className="w-[98px]" onCommit={typed("end")} />
                        <span className="px-1 text-[12px] font-medium tabular-nums text-[#737373]" aria-live="polite">
                            {complete ? `${days} jour${days > 1 ? "s" : ""}` : start && !allowOpen ? "Choisissez la fin" : ""}
                        </span>
                        <div className="ml-auto flex items-center gap-1.5">
                            {clearable && (from || to) && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (onClear) onClear();
                                        else onChange("", "");
                                        onClose(true);
                                    }}
                                    className={cn(PICKER_ROW, PICKER_ROW_IDLE, "text-[#737373]")}
                                >
                                    Effacer
                                </button>
                            )}
                            <button type="button" onClick={() => onClose(true)} className={PICKER_SECONDARY}>
                                Annuler
                            </button>
                            <button
                                type="button"
                                disabled={!canApply}
                                onClick={() => {
                                    onChange(start ? dayKey(start) : "", end ? dayKey(end) : "");
                                    onClose(true);
                                }}
                                className={PICKER_PRIMARY}
                            >
                                Appliquer
                            </button>
                        </div>
                    </div>
                    {note && <p className="mt-2 px-1 text-[12px] text-[#737373]">{note}</p>}
                </div>
            </div>
        </PickerPopover>
    );
}

export default DateRangePicker;
