"use client";

// ============================================
// INLINE FIELD — one fact of the fiche, edited where it is read.
//
// At rest: a quiet chip (icon + value). An empty fact is a dashed « + Taille »
// chip, so a gap is an invitation, never a dead end. Click or Entrée opens a
// field in place; Entrée or leaving the field saves, Échap cancels. The new
// value shows at once and comes back if the save fails. Focus returns to the
// chip, and a live region says « Enregistré » for screen readers.
// ============================================

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "@/components/icons";
import { ArrowUpRight, Check, Loader2, Plus } from "@/components/icons";
import { FIELD_BASE, FIELD_ERROR, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";

const MOTION = "transition-[background-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] motion-reduce:transition-none";

export interface InlineFieldProps {
    /** What the fact is (« Secteur »): the empty chip, the field's label and its tooltip. */
    label: string;
    icon?: LucideIcon;
    value: string | null | undefined;
    /** Throws to refuse the value; the message is shown and the old value comes back. */
    onSave: (next: string) => Promise<void>;
    /** Returns a message when the value cannot be saved as typed. */
    validate?: (next: string) => string | null;
    placeholder?: string;
    inputMode?: "text" | "email" | "tel" | "url";
    /** How the saved value reads at rest (e.g. a phone number spaced out). */
    format?: (value: string) => string;
    /** Opens the value elsewhere (a website): an arrow beside the chip, not the chip itself. */
    href?: string | null;
    /** `title`: the record's name, large and without chip. `row`: a full-width value in a label/value list. */
    variant?: "chip" | "title" | "row";
    /** Field width while editing. */
    inputClassName?: string;
    className?: string;
    /** Shown before the value at rest (e.g. a local time after a country). */
    suffix?: ReactNode;
}

export function InlineField({
    label,
    icon: Icon,
    value,
    onSave,
    validate,
    placeholder,
    inputMode = "text",
    format,
    href,
    variant = "chip",
    inputClassName,
    className,
    suffix,
}: InlineFieldProps) {
    const id = useId();
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(value ?? "");
    const [optimistic, setOptimistic] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [announce, setAnnounce] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);
    const chipRef = useRef<HTMLButtonElement>(null);
    // Escape and Enter both blur the field: only the first exit counts.
    const settled = useRef(false);

    const shown = (optimistic ?? value ?? "").trim();

    // A new value from the server replaces the optimistic one.
    useEffect(() => {
        setOptimistic(null);
    }, [value]);

    useEffect(() => {
        if (!editing) return;
        settled.current = false;
        const el = inputRef.current;
        el?.focus();
        el?.select();
    }, [editing]);

    const open = () => {
        setDraft(shown);
        setError(null);
        setEditing(true);
    };
    const close = () => {
        settled.current = true;
        setEditing(false);
        setError(null);
        requestAnimationFrame(() => chipRef.current?.focus());
    };
    const commit = async () => {
        if (settled.current) return;
        const next = draft.trim();
        if (next === shown) return close();
        const problem = validate?.(next) ?? null;
        if (problem) {
            setError(problem);
            inputRef.current?.focus();
            return;
        }
        settled.current = true;
        setOptimistic(next);
        setEditing(false);
        setSaving(true);
        try {
            await onSave(next);
            setAnnounce(`${label} enregistré`);
        } catch (e) {
            setOptimistic(null);
            setAnnounce(e instanceof Error ? e.message : `${label} non enregistré`);
        } finally {
            setSaving(false);
            requestAnimationFrame(() => chipRef.current?.focus());
        }
    };

    const live = (
        <span className="sr-only" role="status" aria-live="polite">
            {announce}
        </span>
    );

    if (editing) {
        return (
            <span className={cn("inline-flex min-w-0 flex-col", variant !== "chip" && "w-full", className)}>
                <span className="inline-flex min-w-0 items-center gap-1">
                    <label htmlFor={id} className="sr-only">
                        {label}
                    </label>
                    <input
                        id={id}
                        ref={inputRef}
                        value={draft}
                        inputMode={inputMode === "url" ? "url" : inputMode}
                        type={inputMode === "email" ? "email" : inputMode === "tel" ? "tel" : "text"}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={placeholder ?? label}
                        aria-invalid={!!error}
                        aria-describedby={error ? `${id}-error` : undefined}
                        onChange={(e) => {
                            setDraft(e.target.value);
                            if (error) setError(null);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") {
                                e.preventDefault();
                                void commit();
                            } else if (e.key === "Escape") {
                                e.preventDefault();
                                e.stopPropagation();
                                close();
                            }
                        }}
                        onBlur={() => void commit()}
                        className={cn(
                            FIELD_BASE,
                            error && FIELD_ERROR,
                            variant === "title"
                                ? "h-9 w-full min-w-0 text-[16px] font-semibold"
                                : variant === "row"
                                  ? "h-7 w-full min-w-0 flex-1 px-2 text-[12.5px]"
                                  : "h-7 w-44 min-w-0 px-2 text-[13px]",
                            inputClassName,
                        )}
                    />
                    <button
                        type="button"
                        // Keeps the field focused so the click saves once, through commit.
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void commit()}
                        aria-label={`Enregistrer ${label.toLowerCase()}`}
                        className={cn("grid shrink-0 place-items-center rounded-control bg-ink text-surface hover:bg-ink/90", variant === "title" ? "size-9" : "size-7", MOTION, FOCUS_RING)}
                    >
                        <Check size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                    </button>
                </span>
                {error && (
                    <span id={`${id}-error`} className="mt-1 text-[12px] leading-4 text-danger-ink">
                        {error}
                    </span>
                )}
            </span>
        );
    }

    if (variant === "title") {
        return (
            <span className={cn("inline-flex min-w-0 max-w-full items-center", className)}>
                <button
                    ref={chipRef}
                    type="button"
                    onClick={open}
                    title={`Modifier ${label.toLowerCase()}`}
                    className={cn(
                        "group/title -mx-1.5 inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-control px-1.5 py-0.5 text-left hover:bg-surface-2",
                        MOTION,
                        "active:scale-100",
                        FOCUS_RING,
                    )}
                >
                    <span className="truncate text-[16px] font-semibold leading-6 tracking-[-0.01em] text-ink">{shown || placeholder || label}</span>
                    <span className="sr-only">, modifier {label.toLowerCase()}</span>
                    {saving ? (
                        <Loader2 size={14} className="shrink-0 animate-spin text-ink-4" aria-hidden />
                    ) : (
                        <PencilHint />
                    )}
                </button>
                {live}
            </span>
        );
    }

    const filled = shown.length > 0;
    if (variant === "row") {
        return (
            <span className={cn("flex w-full min-w-0 items-center gap-0.5", className)}>
                <button
                    ref={chipRef}
                    type="button"
                    onClick={open}
                    title={filled ? `Modifier ${label.toLowerCase()}` : `Ajouter ${label.toLowerCase()}`}
                    className={cn(
                        "group/title -mx-1.5 flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-control px-1.5 text-left text-[12.5px] hover:bg-surface-2",
                        MOTION,
                        "active:scale-100",
                        FOCUS_RING,
                    )}
                >
                    {filled ? (
                        <>
                            <span className="sr-only">{label} : </span>
                            <span className="min-w-0 truncate text-ink">{format ? format(shown) : shown}</span>
                            {suffix}
                        </>
                    ) : (
                        <span className="inline-flex min-w-0 items-center gap-1 truncate text-ink-4 group-hover/title:text-ink-2">
                            <Plus size={12} strokeWidth={2} absoluteStrokeWidth className="shrink-0" aria-hidden />
                            Ajouter<span className="sr-only"> {label.toLowerCase()}</span>
                        </span>
                    )}
                    <span className="ms-auto flex shrink-0 items-center">
                        {saving ? <Loader2 size={14} className="animate-spin text-ink-4" aria-hidden /> : filled ? <PencilHint /> : null}
                    </span>
                </button>
                {href && filled && (
                    <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Ouvrir ${shown} dans un nouvel onglet`}
                        title={`Ouvrir ${shown}`}
                        className={cn("grid size-7 shrink-0 place-items-center rounded-control text-ink-4 hover:bg-surface-2 hover:text-ink", MOTION, FOCUS_RING)}
                    >
                        <ArrowUpRight size={14} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                    </a>
                )}
                {live}
            </span>
        );
    }
    return (
        <span className={cn("inline-flex min-w-0 max-w-full items-center", className)}>
            <button
                ref={chipRef}
                type="button"
                onClick={open}
                title={filled ? `${label} : ${shown}. Cliquer pour modifier` : `Ajouter ${label.toLowerCase()}`}
                className={cn(
                    "group/chip inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-control px-2 text-[13px]",
                    MOTION,
                    FOCUS_RING,
                    filled
                        ? "border border-transparent bg-surface-2 text-ink hover:bg-surface-3"
                        : "border border-dashed border-line-strong text-ink-3 hover:border-ink-4 hover:bg-surface-2 hover:text-ink",
                    href && filled && "rounded-e-none",
                )}
            >
                {saving ? (
                    <Loader2 size={14} className="shrink-0 animate-spin text-ink-4" aria-hidden />
                ) : filled ? (
                    Icon && <Icon size={14} strokeWidth={1.75} absoluteStrokeWidth className="shrink-0 text-ink-4" aria-hidden />
                ) : (
                    <Plus size={14} strokeWidth={2} absoluteStrokeWidth className="shrink-0" aria-hidden />
                )}
                {filled ? (
                    <>
                        <span className="sr-only">{label} : </span>
                        <span className="truncate">{format ? format(shown) : shown}</span>
                        {suffix}
                    </>
                ) : (
                    <span className="truncate">{label}</span>
                )}
            </button>
            {href && filled && (
                <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Ouvrir ${shown} dans un nouvel onglet`}
                    title={`Ouvrir ${shown}`}
                    className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-e-control border-s border-surface bg-surface-2 text-ink-4 hover:bg-surface-3 hover:text-ink", MOTION, FOCUS_RING)}
                >
                    <ArrowUpRight size={14} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                </a>
            )}
            {live}
        </span>
    );
}

/** The pencil a title shows on hover and focus, so the name reads as editable without shouting. */
function PencilHint() {
    return (
        <svg viewBox="0 0 24 24" className="size-3.5 shrink-0 text-ink-4 opacity-0 transition-opacity duration-150 group-hover/title:opacity-100 group-focus-visible/title:opacity-100" aria-hidden>
            <path fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-4-4L4 16v4Z" />
        </svg>
    );
}

// ── Validators shared by the fiche ───────────────────────────────────────────

export const validateEmail = (v: string) => (!v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : "Adresse email invalide, par exemple nom@societe.fr");
export const validateWebsite = (v: string) => (!v || /^(https?:\/\/)?[^\s/]+\.[^\s]{2,}$/i.test(v) ? null : "Adresse de site invalide, par exemple societe.fr");
export const validateRequired = (label: string) => (v: string) => (v ? null : `${label} ne peut pas être vide`);
export function validatePhone(v: string): string | null {
    if (!v) return null;
    const digits = v.replace(/\D/g, "");
    return digits.length >= 7 && digits.length <= 15 ? null : "Numéro invalide, par exemple 01 84 60 12 34";
}
