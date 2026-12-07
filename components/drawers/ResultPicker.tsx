"use client";

// ============================================
// RESULT PICKER — how the call ended, in one key.
//
// Six compact tiles for what SDRs log all day — no answer, call back later,
// gatekeeper, refusal, wants an email, meeting — each with an icon, a short
// plain-French line and its key (1–6). Everything else a mission configures
// folds under « Autres résultats » (remembered per browser); a result picked
// there stays visible. Selection reads by outline + check mark, never by
// colour alone. Keys work while focus is not in a text field.
// ============================================

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { LucideIcon } from "@/components/icons";
import { CalendarCheck2, CalendarClock, Check, ChevronDown, CircleDot, CircleX, Mail, MoreHorizontal, PhoneMissed, Search, ShieldHalf, Sparkles } from "@/components/icons";
import { cn } from "@/lib/utils";

export interface ResultOption {
    value: string;
    label: string;
    title?: string;
}

/** The six tiles, in this order. A mission's own codes slot in by meaning. */
const PRIORITY: string[][] = [
    ["NO_RESPONSE"],
    ["CALLBACK_REQUESTED", "RAPPEL", "RELANCE"],
    ["BARRAGE_STANDARD", "BARRAGE_SECRETAIRE"],
    ["REFUS", "NOT_INTERESTED", "REFUS_CATEGORIQUE", "REFUS_ARGU"],
    ["ENVOIE_MAIL", "MAIL_UNIQUEMENT", "MAIL_DOC"],
    ["MEETING_BOOKED"],
];
/** When a mission lacks one of the above, these fill the gap first. */
const FILLERS = ["INTERESTED", "PROJET_A_SUIVRE"];
const OTHERS_KEY = "cp.results.others";

type Look = { icon: LucideIcon; hint: string; tint: string };

/** Icon, one plain line and a soft tint per kind of result. */
function lookOf(code: string): Look {
    if (code === "NO_RESPONSE") return { icon: PhoneMissed, hint: "Ne décroche pas", tint: "bg-slate-100 text-slate-600" };
    if (code === "RELANCE") return { icon: CalendarClock, hint: "Intérêt, à relancer", tint: "bg-amber-50 text-amber-700" };
    if (["CALLBACK_REQUESTED", "RAPPEL"].includes(code)) return { icon: CalendarClock, hint: "Rappeler plus tard", tint: "bg-amber-50 text-amber-700" };
    if (code.startsWith("BARRAGE")) return { icon: ShieldHalf, hint: "Standard ou secrétaire", tint: "bg-violet-50 text-violet-700" };
    if (code.startsWith("REFUS") || code === "NOT_INTERESTED") return { icon: CircleX, hint: "Pas intéressé", tint: "bg-rose-50 text-rose-700" };
    if (["ENVOIE_MAIL", "MAIL_UNIQUEMENT", "MAIL_DOC"].includes(code)) return { icon: Mail, hint: "Veut recevoir un email", tint: "bg-sky-50 text-sky-700" };
    if (code === "MEETING_BOOKED") return { icon: CalendarCheck2, hint: "Réserver un créneau", tint: "bg-emerald-50 text-emerald-700" };
    if (["INTERESTED", "PROJET_A_SUIVRE"].includes(code)) return { icon: Sparkles, hint: "Intéressé, à suivre", tint: "bg-teal-50 text-teal-700" };
    return { icon: CircleDot, hint: "", tint: "bg-slate-100 text-slate-500" };
}

/** « Rappel (interlocuteur indisponible) » → « Rappel »: the detail stays in the tooltip. */
export function shortLabel(label: string): string {
    const short = label.replace(/\s*\(.*\)\s*$/, "").trim();
    return short || label;
}

export function splitResults(options: ResultOption[]): { main: ResultOption[]; others: ResultOption[] } {
    // One entry per label (configs sometimes carry two codes named alike).
    const seen = new Set<string>();
    const unique = options.filter((o) => {
        const k = o.label.trim().toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
    const byCode = new Map(unique.map((o) => [o.value, o]));
    const main: ResultOption[] = [];
    for (const group of PRIORITY) {
        const hit = group.map((c) => byCode.get(c)).find(Boolean);
        if (hit) main.push(hit);
    }
    for (const code of FILLERS) {
        const hit = byCode.get(code);
        if (main.length < 6 && hit && !main.includes(hit)) main.push(hit);
    }
    // Still short of six: the mission's first remaining statuses.
    for (const o of unique) {
        if (main.length >= 6) break;
        if (!main.includes(o)) main.push(o);
    }
    const shortcutCodes = new Set(main.map((option) => option.value));
    return { main, others: options.filter((option) => !shortcutCodes.has(option.value)) };
}

export function ResultPicker({
    options,
    value,
    onChange,
    colorFor,
    keys = true,
}: {
    options: ResultOption[];
    value: string;
    onChange: (code: string) => void;
    /** The status colour (mission config), used for results without a known look. */
    colorFor: (code: string) => string | null;
    /** Number keys select (off when another surface owns the keyboard). */
    keys?: boolean;
}) {
    const { main, others } = useMemo(() => splitResults(options), [options]);
    // Rendered once campaigns have loaded (client-side), so reading storage here is safe.
    const [open, setOpen] = useState(() => {
        try {
            return typeof window !== "undefined" && localStorage.getItem(OTHERS_KEY) === "1";
        } catch {
            return false;
        }
    });
    const toggle = () => {
        setOpen((v) => {
            try {
                localStorage.setItem(OTHERS_KEY, v ? "0" : "1");
            } catch {}
            return !v;
        });
    };
    const pickedOther = others.find((o) => o.value === value);
    // Long lists of mission statuses get a filter; 0 opens the fold and focuses it.
    const [query, setQuery] = useState("");
    const filterRef = useRef<HTMLInputElement>(null);
    const toggleRef = useRef<HTMLButtonElement>(null);
    const searchable = others.length > 6;
    const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const shownOthers = query.trim() ? others.filter((o) => fold(o.label).includes(fold(query.trim()))) : others;
    const openOthers = () => {
        if (!open) toggle();
        requestAnimationFrame(() => (searchable ? filterRef.current : toggleRef.current)?.focus());
    };

    useEffect(() => {
        if (!keys) return;
        const onKey = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
            if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[aria-modal="true"]')) return;
            if (e.key === "0" && others.length > 0) {
                e.preventDefault();
                openOthers();
                return;
            }
            const i = Number(e.key);
            if (Number.isInteger(i) && i >= 1 && i <= main.length) {
                e.preventDefault();
                onChange(main[i - 1].value);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [keys, main, onChange, others.length, open, searchable]);

    // Shared by tiles and chips: listed properties, one curve, 150 ms.
    const motion =
        "transition-[transform,box-shadow,background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none motion-reduce:active:scale-100";

    const tile = (o: ResultOption, k?: number) => {
        const selected = value === o.value;
        const look = lookOf(o.value);
        const Icon = look.icon;
        const known = look.icon !== CircleDot;
        return (
            <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-keyshortcuts={k !== undefined ? String(k) : undefined}
                title={o.title ? `${o.label}\n${o.title}` : o.label}
                onClick={() => onChange(o.value)}
                className={cn(
                    // 8 px inset around an 8 px icon plate: 16 px outer radius.
                    "group relative flex min-h-[52px] min-w-0 items-center gap-2.5 rounded-panel border-[1.5px] p-2 pe-2.5 text-left",
                    motion,
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2",
                    selected
                        ? "border-ink bg-surface shadow-edge-lift"
                        : "border-transparent bg-surface shadow-edge hover:bg-surface-2/60 hover:shadow-edge-hover",
                )}
            >
                <span
                    className={cn("grid size-8 shrink-0 place-items-center rounded-lg", known && look.tint)}
                    style={known ? undefined : ({ background: "color-mix(in oklab, var(--c) 12%, var(--ds-surface))", color: "var(--c)", "--c": colorFor(o.value) ?? "var(--ds-ink-3)" } as CSSProperties)}
                    aria-hidden
                >
                    <Icon size={16} strokeWidth={2} absoluteStrokeWidth />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold leading-4 text-ink">{shortLabel(o.label)}</span>
                    {look.hint && <span className="mt-0.5 block truncate text-[12px] leading-4 text-ink-3">{look.hint}</span>}
                </span>
                <span className="shrink-0" aria-hidden>
                    {selected ? (
                        <span className="grid size-5 place-items-center rounded-full bg-ink text-surface motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:fade-in motion-safe:duration-150">
                            <Check size={12} strokeWidth={2.5} absoluteStrokeWidth />
                        </span>
                    ) : k !== undefined ? (
                        <kbd className="grid h-5 min-w-5 place-items-center rounded-md border border-transparent bg-surface-2 px-1 font-mono text-[12px] font-semibold leading-none text-ink-3 tabular-nums shadow-[inset_0_-1px_0_color-mix(in_oklab,var(--ds-shadow-color)_8%,transparent)]">
                            {k}
                        </kbd>
                    ) : null}
                </span>
            </button>
        );
    };

    const chip = (o: ResultOption) => {
        const selected = value === o.value;
        return (
            <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={selected}
                title={o.title ? `${o.label}\n${o.title}` : o.label}
                onClick={() => onChange(o.value)}
                className={cn(
                    "inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-[13px]",
                    motion,
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                    selected ? "border-ink bg-ink font-semibold text-surface" : "border-transparent bg-surface text-ink-2 shadow-edge hover:bg-surface-2 hover:text-ink",
                )}
            >
                {selected && <Check size={12} strokeWidth={2.5} absoluteStrokeWidth aria-hidden />}
                <span className="truncate">{shortLabel(o.label)}</span>
            </button>
        );
    };

    return (
        <div role="radiogroup" aria-label="Résultat de l'appel" aria-required="true">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{main.map((o, i) => tile(o, keys ? i + 1 : undefined))}</div>
            {others.length > 0 && (
                // 16 px panel; the toggle fills it edge to edge, the chips sit 12 px in.
                <div className="mt-2 rounded-panel border border-transparent bg-surface-2">
                    <button
                        ref={toggleRef}
                        type="button"
                        onClick={toggle}
                        aria-expanded={open}
                        aria-keyshortcuts={keys ? "0" : undefined}
                        aria-controls="result-picker-others"
                        className="flex h-9 w-full items-center gap-2.5 rounded-panel px-3 text-left text-[13px] font-medium text-ink-2 transition-colors duration-150 hover:bg-surface-3/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    >
                        <MoreHorizontal size={16} strokeWidth={2} absoluteStrokeWidth className="shrink-0 text-ink-4" aria-hidden />
                        <span className="flex-1">Autres résultats</span>
                        {!open && pickedOther && (
                            <span className="max-w-[45%] truncate rounded-full bg-ink px-2.5 py-0.5 text-[12px] font-semibold text-surface">{shortLabel(pickedOther.label)}</span>
                        )}
                        <span className="text-[12px] text-ink-4 tabular-nums">{others.length}</span>
                        {keys && (
                            <kbd className="hidden h-5 min-w-5 place-items-center rounded-md bg-surface px-1 font-mono text-[12px] font-semibold leading-none text-ink-3 sm:grid" aria-hidden>
                                0
                            </kbd>
                        )}
                        <ChevronDown size={16} strokeWidth={2} absoluteStrokeWidth className={cn("shrink-0 text-ink-4 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]", open && "rotate-180")} aria-hidden />
                    </button>
                    {open && (
                        <div id="result-picker-others" className="px-2 pb-2">
                            {searchable && (
                                <div className="relative mb-2">
                                    <Search size={14} strokeWidth={1.75} absoluteStrokeWidth className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden />
                                    <input
                                        ref={filterRef}
                                        type="search"
                                        value={query}
                                        onChange={(e) => setQuery(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" && shownOthers.length === 1) {
                                                e.preventDefault();
                                                onChange(shownOthers[0].value);
                                            } else if (e.key === "Escape" && query) {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                setQuery("");
                                            }
                                        }}
                                        placeholder="Filtrer les résultats"
                                        aria-label="Filtrer les autres résultats"
                                        aria-controls="result-picker-others-list"
                                        className="h-8 w-full rounded-control border border-transparent bg-surface ps-8 pe-2.5 text-[13px] text-ink shadow-edge placeholder:text-ink-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                                    />
                                </div>
                            )}
                            <div id="result-picker-others-list" className="flex flex-wrap gap-1.5">
                                {shownOthers.map(chip)}
                                {shownOthers.length === 0 && <p className="px-1 py-1.5 text-[12px] text-ink-3">Aucun résultat ne correspond à « {query.trim()} »</p>}
                            </div>
                            <p className="sr-only" aria-live="polite">
                                {query.trim() ? `${shownOthers.length} résultat${shownOthers.length > 1 ? "s" : ""}` : ""}
                            </p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
