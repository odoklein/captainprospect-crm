"use client";

// ============================================
// CALL STRIP — top of the pane's « Appel » tab. The number that will be
// dialled, read the French way, with what kind of line it is; one call button;
// under it, the other ways to reach the prospect written out (the address, not
// a mystery icon). While this prospect is on the line the strip says so and the
// button hangs up.
// ============================================

import { useRef, useState } from "react";
import { Check, Copy, Globe, Linkedin, Loader2, Mail, Phone, PhoneOff, Plus, Sparkles } from "@/components/icons";
import { FIELD_BASE, FIELD_ERROR } from "@/components/ui/recipes";
import { validatePhone } from "./InlineField";
import { cn } from "@/lib/utils";
import { displayPhone } from "@/lib/sdr-queue/display";

export function ProspectCallStrip({
    phone,
    phoneKind,
    onCall,
    onHangup,
    live,
    email,
    linkedin,
    website,
    who = null,
    hint = null,
    onEmail,
    onAddPhone,
    addPhoneLabel = "Numéro",
    onFindPhone,
    keyHints = false,
    blockedReason = null,
}: {
    phone: string | null;
    phoneKind: "Direct" | "Standard";
    onCall: () => void;
    onHangup: () => void;
    live: boolean;
    email: string | null;
    linkedin: string | null;
    website: string | null;
    /** Whose line is about to ring ("Marie Durand"): shown next to the kind of line. */
    who?: string | null;
    /** Under the number: what else to try (e.g. mobiles behind a switchboard). */
    hint?: string | null;
    /** Opens the pane's email composer (instead of the mail app). */
    onEmail?: () => void;
    /** No number on the fiche: save one typed in place (throws when refused). */
    onAddPhone?: (phone: string) => Promise<void>;
    /** Where a typed number goes (« Ligne directe », « Standard de la société »). */
    addPhoneLabel?: string;
    /** No number: look it up on the web (AI enrichment). */
    onFindPhone?: () => void;
    /** The pane's single-key shortcuts are on: C calls, E writes an email. */
    keyHints?: boolean;
    /** Why this prospect must not be called (exclusion, another SDR's company): the button says so. */
    blockedReason?: string | null;
}) {
    const [copied, setCopied] = useState(false);
    const url = (u: string) => (u.startsWith("http") ? u : `https://${u}`);
    const shown = displayPhone(phone);
    const kind = phoneKind === "Standard" ? "Standard de la société" : shown?.mobile ? "Mobile" : "Ligne directe";
    // Quick actions: a quiet square that fills on hover, beside the call button.
    const quick =
        "grid size-9 shrink-0 place-items-center rounded-control text-ink-3 transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-2 hover:text-ink active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none";
    const pill =
        "cp-press ms-1 inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full ps-3.5 pe-4 text-[13px] font-semibold text-white shadow-edge-lift transition-[filter,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:brightness-110 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 motion-reduce:transition-none";

    // One line: who and which number on the left, the ways to reach them and the
    // call button on the right. 12 px inset around a 36 px pill.
    return (
        <section
            aria-label="Joindre le prospect"
            className={cn(
                "rounded-card border border-transparent py-3 pe-3 ps-4 shadow-edge transition-[background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                live ? "bg-success-soft" : "bg-surface",
            )}
        >
            <div className="flex items-center gap-1">
                <div className="min-w-0 flex-1 pe-2">
                    {shown ? (
                        <>
                            <p className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium leading-4 text-ink-3">
                                {live ? (
                                    <>
                                        <span className="relative flex size-1.5 shrink-0">
                                            <span className="absolute inset-0 rounded-full bg-success opacity-60 motion-safe:animate-ping" />
                                            <span className="relative size-1.5 rounded-full bg-success" />
                                        </span>
                                        <span className="text-success-ink">En appel</span>
                                    </>
                                ) : (
                                    <>
                                        <span className="shrink-0">{kind}</span>
                                        {who && <span className="truncate font-normal text-ink-4">{who}</span>}
                                    </>
                                )}
                            </p>
                            {/* Secondary to the name in the pane header: readable, never louder than who you call. */}
                            <p className="mt-0.5 truncate text-[14px] font-semibold leading-5 text-ink tabular-nums">{shown.text}</p>
                        </>
                    ) : (
                        <AddPhone label={addPhoneLabel} onAdd={onAddPhone} onFind={onFindPhone} />
                    )}
                </div>
                {shown && (
                    <button
                        type="button"
                        onClick={() => {
                            void navigator.clipboard?.writeText(phone ?? "");
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1400);
                        }}
                        className={quick}
                        aria-label={copied ? "Numéro copié" : "Copier le numéro"}
                        title="Copier le numéro"
                    >
                        {copied ? <Check size={16} strokeWidth={2} absoluteStrokeWidth className="text-success" aria-hidden /> : <Copy size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />}
                    </button>
                )}
                {email &&
                    (onEmail ? (
                        <button
                            type="button"
                            onClick={onEmail}
                            className={quick}
                            aria-label={`Écrire à ${email}`}
                            aria-keyshortcuts={keyHints ? "E" : undefined}
                            title={keyHints ? `Écrire à ${email} (E)` : `Écrire à ${email}`}
                        >
                            <Mail size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                        </button>
                    ) : (
                        <a href={`mailto:${email}`} className={quick} aria-label={`Écrire à ${email}`} title={`Écrire à ${email}`}>
                            <Mail size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                        </a>
                    ))}
                {linkedin && (
                    <a href={url(linkedin)} target="_blank" rel="noopener noreferrer" className={quick} aria-label="Profil LinkedIn" title="Profil LinkedIn">
                        <Linkedin size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                    </a>
                )}
                {website && (
                    <a href={url(website)} target="_blank" rel="noopener noreferrer" className={quick} aria-label={`Site web : ${website}`} title={website}>
                        <Globe size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                    </a>
                )}
                {shown &&
                    (live ? (
                        <button type="button" onClick={onHangup} className={cn(pill, "bg-danger focus-visible:ring-danger")}>
                            <PhoneOff size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden /> Raccrocher
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={onCall}
                            aria-keyshortcuts={keyHints ? "C" : undefined}
                            aria-disabled={blockedReason ? true : undefined}
                            aria-describedby={blockedReason ? "strip-call-blocked" : undefined}
                            title={blockedReason ?? (keyHints ? "Appeler (C)" : "Appeler")}
                            className={cn(pill, blockedReason ? "bg-ink-3 hover:brightness-100" : "bg-success", "focus-visible:ring-success")}
                        >
                            <Phone size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden /> Appeler
                        </button>
                    ))}
            </div>
            {blockedReason && !live && shown ? (
                <p id="strip-call-blocked" className="mt-2 text-[12px] leading-4 text-danger-ink text-pretty">
                    {blockedReason}
                </p>
            ) : (
                hint && !live && shown && <p className="mt-2 text-[12px] leading-4 text-ink-3 text-pretty">{hint}</p>
            )}
        </section>
    );
}

/**
 * The strip without a number: say so, then offer the two ways out right here,
 * typing the number (Entrée saves, Échap cancels) or looking it up on the web.
 */
function AddPhone({ label, onAdd, onFind }: { label: string; onAdd?: (phone: string) => Promise<void>; onFind?: () => void }) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const addRef = useRef<HTMLButtonElement>(null);
    const action =
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control px-2.5 text-[13px] font-medium transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none";

    const save = async () => {
        const next = draft.trim();
        const problem = next ? validatePhone(next) : "Saisissez un numéro";
        if (problem) return setError(problem);
        setSaving(true);
        try {
            await onAdd?.(next);
            setEditing(false);
            setDraft("");
        } catch {
            // The pane shows the reason; the field stays open with what was typed.
        } finally {
            setSaving(false);
        }
    };

    if (editing && onAdd) {
        return (
            <form
                className="flex min-w-0 flex-col"
                onSubmit={(e) => {
                    e.preventDefault();
                    void save();
                }}
            >
                <label htmlFor="strip-add-phone" className="text-[12px] font-medium leading-4 text-ink-3">
                    {label}
                </label>
                <div className="mt-1 flex min-w-0 items-center gap-1.5">
                    <input
                        id="strip-add-phone"
                        autoFocus
                        value={draft}
                        type="tel"
                        inputMode="tel"
                        autoComplete="off"
                        placeholder="01 84 60 12 34"
                        aria-invalid={!!error}
                        aria-describedby={error ? "strip-add-phone-error" : undefined}
                        onChange={(e) => {
                            setDraft(e.target.value);
                            if (error) setError(null);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === "Escape") {
                                e.preventDefault();
                                e.stopPropagation();
                                setEditing(false);
                                setError(null);
                                requestAnimationFrame(() => addRef.current?.focus());
                            }
                        }}
                        className={cn(FIELD_BASE, error && FIELD_ERROR, "h-8 w-48 min-w-0 px-2.5 text-[14px] tabular-nums")}
                    />
                    <button type="submit" disabled={saving} className={cn(action, "bg-ink text-surface hover:bg-ink/90 disabled:opacity-60")}>
                        {saving ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Check size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />}
                        Enregistrer
                    </button>
                </div>
                {error && (
                    <p id="strip-add-phone-error" className="mt-1 text-[12px] leading-4 text-danger-ink">
                        {error}
                    </p>
                )}
            </form>
        );
    }

    return (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <div className="min-w-0">
                <p className="text-[12px] font-medium leading-4 text-ink-3">Téléphone</p>
                <p className="mt-0.5 text-[14px] leading-5 text-ink-2">Aucun numéro sur la fiche</p>
            </div>
            {(onAdd || onFind) && (
                <div className="flex items-center gap-1.5">
                    {onAdd && (
                        <button ref={addRef} type="button" onClick={() => setEditing(true)} className={cn(action, "border border-dashed border-line-strong text-ink-2 hover:bg-surface-2 hover:text-ink")}>
                            <Plus size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                            Ajouter un numéro
                        </button>
                    )}
                    {onFind && (
                        <button type="button" onClick={onFind} className={cn(action, "bg-accent-soft text-accent-soft-ink hover:brightness-95")}>
                            <Sparkles size={14} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                            Trouver avec l&apos;IA
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
