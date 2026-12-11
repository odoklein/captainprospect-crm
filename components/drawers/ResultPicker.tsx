"use client";

// ============================================
// RESULT PICKER: how the call ended, in one key.
//
// The call statuses of lib/statuses/catalog.ts, all visible, in three columns
// that answer one question: do we call again, is there a next step, or is it
// over? Nothing is folded and nothing moves, so a status is always at the same
// place. The line under the tiles says when to pick it and what it triggers.
//
// Keys 1 to 9, 0, M, O and S select (top row or keypad, AZERTY included); the key of
// the selected status again confirms. They follow the SDR's switch (lib/sdr/shortcuts). Arrows move the focus only, Space or
// Enter selects: a result can save at once, so it is never picked by passing.
// Selection reads by outline and check mark, never by colour alone.
// ============================================

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { LucideIcon } from "@/components/icons";
import { Ban, CalendarCheck2, CalendarClock, CalendarX2, Check, CircleDot, Copy, Crosshair, Landmark, Mail, MessageSquare, PhoneMissed, PhoneOff, ShieldHalf, Sparkles, ThumbsDown, UserPlus, UserX } from "@/components/icons";
import { CALL_STATUSES, canonicalStatus, STATUS_GROUPS, statusColor, type CallStatus } from "@/lib/statuses/catalog";
import { singleKeyShortcutsOn, useSingleKeyShortcuts } from "@/lib/sdr/shortcuts";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
    NO_RESPONSE: PhoneMissed,
    BARRAGE_STANDARD: ShieldHalf,
    BAD_CONTACT: UserX,
    CALLBACK_REQUESTED: CalendarClock,
    INTERESTED: Sparkles,
    MEETING_BOOKED: CalendarCheck2,
    ENVOIE_MAIL: Mail,
    REFUS: ThumbsDown,
    REFUS_CATEGORIQUE: Ban,
    HORS_CIBLE: Crosshair,
    GERE_PAR_SIEGE: Landmark,
    NUMERO_KO: PhoneOff,
    MEETING_CANCELLED: CalendarX2,
    MAIL_ENVOYE: Mail,
    DOUBLON: Copy,
    CONNECTION_SENT: UserPlus,
    MESSAGE_SENT: MessageSquare,
    REPLIED: MessageSquare,
};

/** Icon of any stored result, older codes included. */
export const resultIcon = (code: string): LucideIcon => ICONS[canonicalStatus(code)] ?? CircleDot;

/** « Rappel (interlocuteur indisponible) » → « Rappel »: the detail stays in the tooltip. */
export function shortLabel(label: string): string {
    const short = label.replace(/\s*\(.*\)\s*$/, "").trim();
    return short || label;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2";
const MOTION =
    "transition-[transform,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none motion-reduce:active:scale-100";

/** The radio the arrow points at on screen, whatever the layout; null at the edge. */
function neighbour(from: HTMLElement, radios: HTMLElement[], key: string): HTMLElement | null {
    const centre = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const a = centre(from);
    const horizontal = key === "ArrowLeft" || key === "ArrowRight";
    const sign = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
    let best: { el: HTMLElement; score: number } | null = null;
    for (const el of radios) {
        const b = centre(el);
        const along = (horizontal ? b.x - a.x : b.y - a.y) * sign;
        if (el === from || along < 4) continue;
        const score = along + 4 * Math.abs(horizontal ? b.y - a.y : b.x - a.x);
        if (!best || score < best.score) best = { el, score };
    }
    return best?.el ?? null;
}

export function ResultPicker({
    value,
    onChange,
    onConfirm,
    extra = [],
    keys = true,
    acceptKey,
    suggested = null,
}: {
    value: string;
    onChange: (code: string) => void;
    /** The key of the selected status was pressed again. */
    onConfirm?: () => void;
    /** Results outside the ten (LinkedIn missions), shown apart and without a key. */
    extra?: readonly { value: string; label: string }[];
    /** Number keys select (off when another surface owns the keyboard). */
    keys?: boolean;
    /** Read at key time: false drops the key (a save in flight, a prospect that just changed). */
    acceptKey?: () => boolean;
    /** The status the call's summary points to: marked « IA », never selected by itself. */
    suggested?: string | null;
}) {
    const id = useId();
    const rootRef = useRef<HTMLDivElement>(null);
    const [hovered, setHovered] = useState<string | null>(null);
    const [focused, setFocused] = useState<string | null>(null);

    const codes: string[] = [...CALL_STATUSES.map((s) => s.code), ...extra.map((o) => o.value)];
    // One tab stop: the focused radio, else the selected one, else the first.
    const tabStop = focused ?? (codes.includes(value) ? value : codes[0]);
    const shown = CALL_STATUSES.find((s) => s.code === (hovered ?? focused ?? value)) ?? null;

    // Shortcuts switched off in Paramètres > Raccourcis: no key hints either.
    const shortcutsOn = useSingleKeyShortcuts();
    const showKeys = keys && shortcutsOn;

    // The listener reads the latest props through a ref: subscribed once, not at every render.
    const latest = useRef({ value, onChange, onConfirm, acceptKey });
    latest.current = { value, onChange, onConfirm, acceptKey };

    useEffect(() => {
        if (!keys) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
            if (!singleKeyShortcutsOn()) return;
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
            // The physical key: on AZERTY the top row types « & é " » without Shift.
            const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1] ?? (/^\d$/.test(e.key) ? e.key : null);
            // A letter key (M, O, S) without Shift, so typing elsewhere never picks it.
            const letter = !e.shiftKey && /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : null;
            const pressed = digit ?? letter;
            const status = pressed && CALL_STATUSES.find((s) => s.key === pressed);
            if (!status || document.querySelector('[aria-modal="true"], [data-call-keypad="true"]')) return;
            e.preventDefault();
            const { value: current, onChange: change, onConfirm: confirm, acceptKey: accept } = latest.current;
            if (accept && !accept()) return;
            if (status.code === current) confirm?.();
            else change(status.code);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [keys]);

    const onArrows = (e: ReactKeyboardEvent<HTMLDivElement>) => {
        if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
        const radios = [...(rootRef.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
        const from = (e.target as HTMLElement).closest<HTMLElement>('[role="radio"]');
        if (!from || radios.length === 0) return;
        e.preventDefault();
        // The arrows also change the pane's tab and move in the queue: not from here.
        e.stopPropagation();
        const i = radios.indexOf(from);
        const step = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1;
        const next =
            e.key === "Home" ? radios[0]
            : e.key === "End" ? radios[radios.length - 1]
            : neighbour(from, radios, e.key) ?? radios[(i + step + radios.length) % radios.length];
        next.focus();
    };

    const radioProps = (code: string) => ({
        type: "button" as const,
        role: "radio" as const,
        "aria-checked": value === code,
        tabIndex: code === tabStop ? 0 : -1,
        onClick: () => onChange(code),
        onFocus: () => setFocused(code),
        onPointerEnter: () => setHovered(code),
        onPointerLeave: () => setHovered(null),
    });

    const tile = (s: CallStatus) => {
        const selected = value === s.code;
        const Icon = resultIcon(s.code);
        const tall = s.group === "retry";
        const byAi = suggested !== null && canonicalStatus(suggested) === s.code;
        return (
            <button
                key={s.code}
                {...radioProps(s.code)}
                aria-label={byAi ? `${s.label}, suggéré par l'IA` : s.label}
                aria-keyshortcuts={showKeys ? s.key : undefined}
                aria-describedby={`${id}-${s.code}`}
                style={{ "--c": s.color } as CSSProperties}
                className={cn(
                    "relative flex min-h-10 min-w-0 items-center gap-2 rounded-xl border-[1.5px] px-1.5 py-1 text-left",
                    // Side by side, the first column holds two statuses: they take the height of four.
                    tall && "@min-[560px]:flex-1 @min-[560px]:flex-col @min-[560px]:items-start @min-[560px]:justify-between @min-[560px]:p-2",
                    MOTION,
                    FOCUS,
                    selected ? "border-ink bg-surface shadow-edge-lift" : "border-transparent bg-surface shadow-edge hover:bg-surface-2/60 hover:shadow-edge-hover",
                )}
            >
                <span
                    className="grid size-7 shrink-0 place-items-center rounded-lg bg-[color-mix(in_oklab,var(--c)_13%,var(--ds-surface))] text-[color-mix(in_oklab,var(--c)_72%,var(--ds-ink))]"
                    aria-hidden
                >
                    <Icon size={16} strokeWidth={2} absoluteStrokeWidth />
                </span>
                <span className={cn("min-w-0 flex-1 text-[13px] font-semibold leading-4 text-ink", tall && "@min-[560px]:flex-none")}>{s.label}</span>
                <span className={cn("flex shrink-0 items-center gap-1", tall && "@min-[560px]:absolute @min-[560px]:end-2 @min-[560px]:top-2")} aria-hidden>
                    {byAi && <span className="rounded-md bg-accent-50 px-1 text-[11px] font-semibold leading-5 text-accent-700">IA</span>}
                    {selected ? (
                        <span className="grid size-5 place-items-center rounded-full bg-ink text-surface motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-150">
                            <Check size={12} strokeWidth={2.5} absoluteStrokeWidth />
                        </span>
                    ) : showKeys ? (
                        <kbd className="grid size-5 place-items-center rounded-md bg-surface-2 font-mono text-[12px] font-semibold leading-none text-ink-3 tabular-nums">{s.key}</kbd>
                    ) : null}
                </span>
            </button>
        );
    };

    return (
        <div
            ref={rootRef}
            role="radiogroup"
            aria-label="Résultat de l'appel"
            aria-required="true"
            onKeyDown={onArrows}
            onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null);
            }}
            className="@container"
        >
            <div className="grid gap-3 @min-[560px]:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)_minmax(0,1fr)] @min-[560px]:gap-2.5">
                {STATUS_GROUPS.map((g) => (
                    <div key={g.key} role="group" aria-labelledby={`${id}-${g.key}`} className="flex min-w-0 flex-col">
                        <p className="mb-1.5 flex items-baseline gap-1.5 px-0.5 text-[12px] leading-4">
                            <span id={`${id}-${g.key}`} className="shrink-0 font-semibold text-ink-2">{g.label}</span>
                            <span className="truncate text-ink-3">{g.hint}</span>
                        </p>
                        <div className="grid flex-1 grid-cols-2 gap-1.5 @min-[560px]:flex @min-[560px]:flex-col">{CALL_STATUSES.filter((s) => s.group === g.key).map(tile)}</div>
                    </div>
                ))}
            </div>

            {extra.length > 0 && (
                <div role="group" aria-labelledby={`${id}-extra`} className="mt-3">
                    <p id={`${id}-extra`} className="mb-1.5 px-0.5 text-[12px] font-semibold leading-4 text-ink-2">LinkedIn</p>
                    <div className="flex flex-wrap gap-1.5">
                        {extra.map((o) => {
                            const selected = value === o.value;
                            const Icon = selected ? Check : resultIcon(o.value);
                            return (
                                <button
                                    key={o.value}
                                    {...radioProps(o.value)}
                                    className={cn(
                                        "inline-flex min-h-8 items-center gap-1.5 rounded-full border-[1.5px] bg-surface px-3 text-[13px] font-medium text-ink",
                                        MOTION,
                                        FOCUS,
                                        selected ? "border-ink shadow-edge-lift" : "border-transparent shadow-edge hover:bg-surface-2/60",
                                    )}
                                >
                                    <Icon size={14} strokeWidth={2} absoluteStrokeWidth style={selected ? undefined : { color: statusColor(o.value) ?? undefined }} aria-hidden />
                                    {o.label}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Always two lines high, so reading a status never moves the form under it.
                Screen readers get the same words on each radio. */}
            <p className="mt-2.5 min-h-9 px-0.5 text-[13px] leading-[18px] text-ink-3 text-pretty" aria-hidden>
                {shown ? (
                    <>
                        <span className="font-medium text-ink-2">{shown.when}.</span> {shown.then}
                    </>
                ) : (
                    "Survolez un statut pour voir quand l'utiliser et ce qu'il déclenche."
                )}
            </p>
            <div hidden>
                {CALL_STATUSES.map((s) => (
                    <span key={s.code} id={`${id}-${s.code}`}>{`${s.when}. ${s.then}`}</span>
                ))}
            </div>
        </div>
    );
}
