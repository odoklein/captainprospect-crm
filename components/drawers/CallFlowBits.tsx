"use client";

// ============================================
// Small pieces of the calling flow in the prospect pane:
//   CallbackQuickPick — « when to call back » in one tap (Dans 1 h, Demain 9 h…),
//                       the full date picker only for an odd date.
//   UndoStrip         — after an instant result (« Pas de réponse ») the pane has moved
//                       on; this strip says what was saved and offers « Annuler »
//                       for UNDO_SECONDS, with a draining bar.
// ============================================

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, CalendarClock, Loader2, Undo2, X } from "@/components/icons";
import { DateTimePicker } from "@/components/ui";
import { cn } from "@/lib/utils";

export const UNDO_SECONDS = 6;

function toLocalInput(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function at(daysFromNow: number, hour: number): Date {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    d.setHours(hour, 0, 0, 0);
    return d;
}

/** Next working day (Mon–Fri) at `hour`, at least one day ahead. */
function nextWorkday(hour: number, skip = 1): Date {
    const d = at(skip, hour);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    return d;
}

function picks(): { label: string; date: Date }[] {
    const now = new Date();
    const list: { label: string; date: Date }[] = [{ label: "Dans 1 h", date: new Date(now.getTime() + 60 * 60 * 1000) }];
    if (now.getHours() < 13) list.push({ label: "Cet après-midi", date: at(0, 14) });
    list.push({ label: "Demain 9 h", date: nextWorkday(9) });
    list.push({ label: "Demain 14 h", date: nextWorkday(14) });
    list.push({ label: "Dans 1 semaine", date: nextWorkday(9, 7) });
    return list;
}

/** « heure de Paris » on a French computer; otherwise the zone the dates are read in. */
export function timeZoneNote(): string {
    try {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return !zone || zone === "Europe/Paris" ? "heure de Paris" : `heure de votre ordinateur (${zone.replace(/_/g, " ")})`;
    } catch {
        return "heure de Paris";
    }
}

/** « demain à 09:00 », for a datetime-local value. */
export function describeWhen(value: string): string {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    const today = new Date();
    const tomorrow = new Date();
    tomorrow.setDate(today.getDate() + 1);
    const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    if (d.toDateString() === today.toDateString()) return `aujourd'hui à ${time}`;
    if (d.toDateString() === tomorrow.toDateString()) return `demain à ${time}`;
    return `${d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} à ${time}`;
}

const CHIP_MOTION =
    "transition-[transform,background-color,color,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none motion-reduce:active:scale-100";

export function CallbackQuickPick({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    // The list is read again at each render (« Cet après-midi » goes after 13 h); the date of a
    // chip is computed at the click, so « Dans 1 h » is one hour from the click, not from the opening.
    const options = picks();
    const [custom, setCustom] = useState(false);
    const [chosen, setChosen] = useState<{ label: string; value: string } | null>(null);
    const pickedLabel = chosen && chosen.value === value ? chosen.label : null;
    const zone = useMemo(() => timeZoneNote(), []);

    return (
        // 12 px inset around 12 px controls: 24 px outer radius.
        <div role="group" aria-labelledby="callback-pick-title" className="rounded-card border border-transparent bg-amber-50/70 p-3 shadow-edge">
            <div className="mb-2.5 flex items-baseline gap-3 px-1">
                <p id="callback-pick-title" className="flex items-center gap-2 text-[14px] font-semibold text-ink">
                    <CalendarClock size={16} strokeWidth={2} absoluteStrokeWidth className="text-amber-700" aria-hidden />
                    Quand le rappeler ?
                </p>
                <p className="ml-auto truncate text-[13px] font-medium text-amber-800" aria-live="polite">
                    {value ? `${describeWhen(value)}, ${zone}` : ""}
                </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
                {options.map((o) => {
                    const active = pickedLabel === o.label && !custom;
                    return (
                        <button
                            key={o.label}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                                setCustom(false);
                                if (active) {
                                    setChosen(null);
                                    onChange("");
                                    return;
                                }
                                const fresh = toLocalInput(picks().find((p) => p.label === o.label)?.date ?? o.date);
                                setChosen({ label: o.label, value: fresh });
                                onChange(fresh);
                            }}
                            className={cn(
                                "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[13px] font-medium",
                                CHIP_MOTION,
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                                active ? "border-ink bg-ink text-surface" : "border-transparent bg-surface text-ink-2 shadow-edge hover:bg-amber-100/60 hover:text-ink",
                            )}
                        >
                            {active && <Check size={12} strokeWidth={2.5} absoluteStrokeWidth aria-hidden />}
                            {o.label}
                        </button>
                    );
                })}
                <button
                    type="button"
                    aria-pressed={custom}
                    aria-expanded={custom}
                    onClick={() => setCustom((v) => !v)}
                    className={cn(
                        "inline-flex h-8 items-center rounded-full border px-3 text-[13px] font-medium",
                        CHIP_MOTION,
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                        custom ? "border-ink bg-ink text-surface" : "border-transparent text-amber-900 hover:bg-amber-100/70",
                    )}
                >
                    Autre date
                </button>
            </div>
            {!value && !custom && <p className="mt-2 px-1 text-[12px] text-ink-2 text-pretty">Sans choix : la date écrite dans la note, sinon le prochain jour ouvré à 9 h.</p>}
            {custom && (
                <div className="mt-2.5">
                    <DateTimePicker
                        label={`Date et heure du rappel (${zone})`}
                        value={value}
                        onChange={(next) => {
                            setChosen(null);
                            onChange(next);
                        }}
                        placeholder="Choisir la date et l'heure"
                        min={toLocalInput(new Date())}
                    />
                </div>
            )}
        </div>
    );
}

export function UndoStrip({
    label,
    name,
    busy,
    onUndo,
    onDismiss,
}: {
    label: string;
    name: string;
    busy: boolean;
    onUndo: () => void;
    onDismiss: () => void;
}) {
    const barRef = useRef<HTMLSpanElement>(null);
    // Drain the bar over the undo window (one transform transition, started after mount).
    useEffect(() => {
        const el = barRef.current;
        if (!el) return;
        const id = requestAnimationFrame(() => {
            el.style.transitionDuration = `${UNDO_SECONDS}s`;
            el.style.transform = "scaleX(0)";
        });
        return () => cancelAnimationFrame(id);
    }, []);

    const plate =
        "inline-flex h-8 shrink-0 items-center rounded-lg transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface/70 disabled:opacity-60 motion-reduce:transition-none";

    return (
        // 8 px inset around 8 px buttons on the right: 16 px outer radius.
        <div
            role="status"
            className="relative mb-4 flex items-center gap-3 overflow-hidden rounded-panel border border-transparent bg-ink py-2 pl-3.5 pr-2 text-surface shadow-edge-lift motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:duration-200"
        >
            <Check size={16} strokeWidth={2.5} absoluteStrokeWidth className="shrink-0 text-emerald-300" aria-hidden />
            <p className="flex min-w-0 flex-1 items-baseline gap-2 text-[14px]">
                <span className="shrink-0 font-semibold">{label}</span>
                <span className="truncate text-[13px] text-surface/70">{name}</span>
            </p>
            <button type="button" onClick={onUndo} disabled={busy} className={cn(plate, "gap-1.5 bg-surface/12 ps-2.5 pe-3 text-[13px] font-semibold hover:bg-surface/20")}>
                {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Undo2 size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />}
                Annuler
            </button>
            <button type="button" onClick={onDismiss} aria-label="Fermer" className={cn(plate, "w-8 justify-center text-surface/60 hover:bg-surface/10 hover:text-surface")}>
                <X size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
            </button>
            <span ref={barRef} aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-surface/40 transition-transform ease-linear motion-reduce:hidden" />
        </div>
    );
}
