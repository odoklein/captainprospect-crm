"use client";

/**
 * BoardUI date picker and meeting scheduler, adapted to the CRM
 * (see datePickerParts for the source, licence and what changed).
 *
 * Date only: one click on a day picks it and closes.
 * Date and time: pick a day and a slot (or type them), then Appliquer.
 * No hour is ever assumed: a RDV can't be saved at 09:00 by accident.
 */

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { addMonths, format, isSameDay, isSameMonth, startOfDay, startOfMonth } from "date-fns";
import { fr } from "date-fns/locale";
import { Calendar as CalendarIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { atTime, clampDay, dayKey, dayPresets, isDayOut, isTimeOut, parseTypedDate, parseTypedTime, parseValue, timeSlots } from "@/lib/date-picker/dates";
import { ChipInput, MonthPanel, PICKER_PRIMARY, PICKER_ROW, PICKER_ROW_ACTIVE, PICKER_ROW_IDLE, PICKER_SECONDARY, PickerPopover, onDayKeys, shortDay, tabStop } from "./datePickerParts";

export interface BoardDatePickerProps {
    mode: "date" | "datetime";
    /** "yyyy-MM-dd", or "yyyy-MM-ddTHH:mm" with a time. */
    value?: string;
    onChange: (value: string) => void;
    min?: string;
    max?: string;
    /** Nothing before the moment the calendar is opened. Ignored when `min` is set. */
    fromNow?: boolean;
    placeholder?: string;
    disabled?: boolean;
    /** Hides "Effacer" and blocks the submit of an empty form. */
    required?: boolean;
    invalid?: boolean;
    id?: string;
    name?: string;
    ariaLabel?: string;
    ariaDescribedBy?: string;
    title?: string;
    /** Open as soon as it appears (edit in place). */
    defaultOpen?: boolean;
    /** When the field already shows its own icon. */
    hideIcon?: boolean;
    onClose?: () => void;
    /** Look of the field itself. */
    className?: string;
    style?: CSSProperties;
}

export function BoardDatePicker({
    mode, value, onChange, min, max, fromNow, placeholder, disabled, required, invalid, id, name,
    ariaLabel, ariaDescribedBy, title, defaultOpen = false, hideIcon, onClose, className, style,
}: BoardDatePickerProps) {
    const [open, setOpen] = useState(defaultOpen);
    const trigger = useRef<HTMLButtonElement>(null);
    const textId = useId();
    const current = parseValue(value);
    const text = current
        ? format(current, mode === "datetime" ? "EEE d MMM yyyy, HH:mm" : "d MMM yyyy", { locale: fr })
        : (placeholder ?? (mode === "datetime" ? "Choisir date et heure" : "Choisir une date"));

    const close = (refocus: boolean) => {
        setOpen(false);
        if (refocus) trigger.current?.focus({ preventScroll: true });
        onClose?.();
    };

    return (
        <>
            <button
                ref={trigger}
                type="button"
                id={id}
                name={name}
                title={title}
                disabled={disabled}
                style={style}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-label={ariaLabel ? `${ariaLabel} : ${text}` : undefined}
                aria-describedby={[!ariaLabel && textId, ariaDescribedBy].filter(Boolean).join(" ") || undefined}
                aria-invalid={invalid || undefined}
                onClick={() => (open ? close(true) : setOpen(true))}
                // Some fields bring a class from a plain stylesheet that sets display: block.
                className={cn("inline-flex! cursor-pointer items-center gap-2 text-left disabled:cursor-not-allowed", className)}
            >
                {!hideIcon && <CalendarIcon className="size-4 shrink-0 text-ink-3" aria-hidden />}
                <span id={textId} className={cn("min-w-0 flex-1 truncate tabular-nums", !current && "text-ink-4")}>
                    {text}
                </span>
            </button>
            {/* Keeps the browser's "fill in this field" check that a real input gave. */}
            {required && !value && !disabled && (
                <input required tabIndex={-1} aria-hidden value="" onChange={() => {}} className="pointer-events-none absolute size-px! min-h-0! border-0! p-0! opacity-0" />
            )}
            {open && (
                <Panel
                    anchor={trigger}
                    mode={mode}
                    current={current}
                    min={min}
                    max={max}
                    fromNow={fromNow}
                    clearable={!required && !!current}
                    onCommit={onChange}
                    onClose={close}
                />
            )}
        </>
    );
}

function Panel({
    anchor, mode, current, min, max, fromNow, clearable, onCommit, onClose,
}: {
    anchor: RefObject<HTMLButtonElement | null>;
    mode: "date" | "datetime";
    current: Date | null;
    min?: string;
    max?: string;
    fromNow?: boolean;
    clearable: boolean;
    onCommit: (value: string) => void;
    onClose: (refocus: boolean) => void;
}) {
    const withTime = mode === "datetime";
    const [now] = useState(() => new Date());
    const bounds = useMemo(() => {
        const last = parseValue(max);
        // A plain day as the limit includes that whole day.
        if (last && max?.length === 10) last.setHours(23, 59);
        return { min: parseValue(min) ?? (fromNow ? now : null), max: last };
    }, [min, max, fromNow, now]);

    const [day, setDay] = useState<Date | null>(() => current && startOfDay(current));
    const [time, setTime] = useState<string | null>(() => (current && withTime ? format(current, "HH:mm") : null));
    const [month, setMonth] = useState(() => startOfMonth(clampDay(current ?? now, bounds)));
    const slots = useMemo(() => timeSlots(), []);
    const list = useRef<HTMLDivElement>(null);

    const ready = !!day && !!time && !isDayOut(day, bounds) && !isTimeOut(day, time, bounds);
    const draft = ready ? `${dayKey(day)}T${time}` : null;

    const pickDay = (d: Date) => {
        if (!withTime) {
            onCommit(dayKey(d));
            onClose(true);
            return;
        }
        setDay(d);
        if (!isSameMonth(d, month)) setMonth(startOfMonth(d));
        // The hour chosen for another day may already be past on this one.
        if (time && isTimeOut(d, time, bounds)) setTime(null);
    };

    const pickTime = (t: string) => {
        const d = day ?? clampDay(now, bounds);
        if (isTimeOut(d, t, bounds)) return false;
        if (!day) setDay(d);
        setTime(t);
        return true;
    };

    const apply = () => {
        if (!draft) return;
        onCommit(draft);
        onClose(true);
    };

    // Centre the chosen slot, else start at 09:00 or the first hour still open.
    useEffect(() => {
        const box = list.current;
        if (!box) return;
        const target =
            (time && slots.findLast((s) => s <= time)) ||
            slots.find((s) => s >= "09:00" && !(day && isTimeOut(day, s, bounds)));
        const row = target && box.querySelector<HTMLElement>(`[data-time="${target}"]`);
        if (row) box.scrollTop = time ? row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2 : row.offsetTop - 12;
    }, [day, time, slots, bounds]);

    const presets = dayPresets(now, bounds);
    const clear = clearable && (
        <button
            type="button"
            onClick={() => {
                onCommit("");
                onClose(true);
            }}
            className={cn(PICKER_ROW, PICKER_ROW_IDLE, "text-[#737373]", withTime && "ml-auto py-1 text-[12px]")}
        >
            Effacer
        </button>
    );

    return (
        <PickerPopover
            anchor={anchor}
            label={withTime ? "Choisir date et heure" : "Choisir une date"}
            onDismiss={(reason) => {
                // Clicking away keeps a complete choice, as the previous picker did. Échap and Annuler drop it.
                if (reason === "outside" && draft && (!current || atTime(day!, time!).getTime() !== current.getTime())) onCommit(draft);
                onClose(reason === "escape");
            }}
            className="p-2"
        >
            <div className={cn("w-[280px] max-w-full", withTime && "sm:w-[396px]")}>
                <div className="mb-1.5 flex flex-wrap items-center gap-0.5">
                    {presets.map((p) => (
                        <button
                            key={p.label}
                            type="button"
                            onClick={() => pickDay(p.day)}
                            className={cn(PICKER_ROW, "whitespace-nowrap py-1 text-[12px]", day && isSameDay(day, p.day) ? PICKER_ROW_ACTIVE : PICKER_ROW_IDLE)}
                        >
                            {p.label}
                        </button>
                    ))}
                    {withTime && clear}
                </div>

                <div className={cn("flex gap-2", withTime && "max-sm:flex-col")}>
                    <div onKeyDown={(e) => onDayKeys(e, bounds, (d) => setMonth(startOfMonth(d)))}>
                        <MonthPanel
                            month={month}
                            onMonth={(n) => setMonth((m) => addMonths(m, n))}
                            bounds={bounds}
                            start={day}
                            end={day}
                            tabDay={tabStop(day ?? now, [month], bounds)}
                            today={now}
                            onPick={pickDay}
                        />
                    </div>
                    {withTime && (
                        <div className="relative min-w-0 flex-1 max-sm:h-28">
                            <div
                                ref={list}
                                role="group"
                                aria-label="Heure"
                                className="absolute inset-0 flex flex-col gap-1 overflow-y-auto overscroll-contain py-2 [scrollbar-width:none] max-sm:grid max-sm:grid-cols-4 max-sm:content-start [&::-webkit-scrollbar]:hidden"
                                style={{ maskImage: "linear-gradient(to bottom, transparent, black 12px, black calc(100% - 12px), transparent)" }}
                            >
                                {slots.map((s) => (
                                    <button
                                        key={s}
                                        type="button"
                                        data-time={s}
                                        aria-pressed={s === time}
                                        disabled={!!day && isTimeOut(day, s, bounds)}
                                        onClick={() => pickTime(s)}
                                        onDoubleClick={apply}
                                        className={cn(
                                            PICKER_ROW,
                                            "w-full shrink-0 text-center tabular-nums disabled:cursor-not-allowed disabled:text-[#c4c4c4]",
                                            s === time ? "bg-blue-300" : "enabled:hover:bg-[#e5e5e5]/70",
                                        )}
                                    >
                                        {s}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <ChipInput
                        label="Date, au format jour/mois/année"
                        text={day ? format(day, "dd/MM/yyyy") : ""}
                        placeholder="JJ/MM/AAAA"
                        className="w-[98px]"
                        onCommit={(raw) => {
                            const d = parseTypedDate(raw, now);
                            if (!d || isDayOut(d, bounds)) return false;
                            pickDay(d);
                            return true;
                        }}
                    />
                    {withTime && (
                        <ChipInput
                            label="Heure"
                            text={time ?? ""}
                            placeholder="HH:MM"
                            className="w-[62px]"
                            onCommit={(raw) => {
                                const t = parseTypedTime(raw);
                                return !!t && pickTime(t);
                            }}
                        />
                    )}
                    <div className="ml-auto flex items-center gap-1.5">
                        {!withTime && clear}
                        <button type="button" onClick={() => onClose(true)} className={PICKER_SECONDARY}>
                            Annuler
                        </button>
                        {withTime && (
                            <button type="button" onClick={apply} disabled={!draft} className={PICKER_PRIMARY}>
                                Appliquer
                            </button>
                        )}
                    </div>
                </div>
                <p className="sr-only" aria-live="polite">
                    {withTime && day ? (time ? `${shortDay(day)} à ${time}` : `${shortDay(day)}, choisissez une heure`) : ""}
                </p>
            </div>
        </PickerPopover>
    );
}

export default BoardDatePicker;
