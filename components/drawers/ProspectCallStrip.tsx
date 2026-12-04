"use client";

// ============================================
// CALL STRIP — top of the pane's « Appel » tab. The number that will be
// dialled, read the French way, with what kind of line it is; one call button;
// under it, the other ways to reach the prospect written out (the address, not
// a mystery icon). While this prospect is on the line the strip says so and the
// button hangs up.
// ============================================

import { useState } from "react";
import { Check, Copy, Globe, Linkedin, Mail, Phone, PhoneOff } from "lucide-react";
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
}: {
    phone: string | null;
    phoneKind: "Direct" | "Standard";
    onCall: () => void;
    onHangup: () => void;
    live: boolean;
    email: string | null;
    linkedin: string | null;
    website: string | null;
    /** Inside a card that already draws the border (the docked fiche). */
    embedded?: boolean;
    /** Whose line is about to ring ("Marie Durand"): shown next to the kind of line. */
    who?: string | null;
    /** Under the number: what else to try (e.g. mobiles behind a switchboard). */
    hint?: string | null;
    /** Opens the pane's email composer (instead of the mail app). */
    onEmail?: () => void;
}) {
    const [copied, setCopied] = useState(false);
    const url = (u: string) => (u.startsWith("http") ? u : `https://${u}`);
    const shown = displayPhone(phone);
    const kind = phoneKind === "Standard" ? "Standard de la société" : shown?.mobile ? "Mobile" : "Ligne directe";
    // Round quick actions: the ring stays, the plate tints and the glyph darkens on hover.
    const round =
        "grid size-10 shrink-0 place-items-center rounded-full border border-transparent bg-surface text-ink-3 shadow-edge transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-2 hover:text-ink active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none";
    const pill =
        "cp-press inline-flex h-10 shrink-0 items-center gap-2 rounded-full ps-4 pe-5 text-[14px] font-semibold text-white shadow-edge-lift transition-[filter,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:brightness-110 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 motion-reduce:transition-none";

    return (
        <section
            aria-label="Joindre le prospect"
            className={cn(
                "rounded-card border border-transparent p-4 shadow-edge transition-[background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                live ? "bg-success-soft" : "bg-surface",
            )}
        >
            <div className="flex items-center gap-4">
                <div className="min-w-0 flex-1">
                    {shown ? (
                        <>
                            <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink-3">
                                {live ? (
                                    <>
                                        <span className="relative flex size-1.5">
                                            <span className="absolute inset-0 animate-ping rounded-full bg-success opacity-60" />
                                            <span className="relative size-1.5 rounded-full bg-success" />
                                        </span>
                                        <span className="text-success-ink">En appel</span>
                                    </>
                                ) : (
                                    <>
                                        {kind}
                                        {who && <span className="truncate font-normal text-ink-4">{who}</span>}
                                    </>
                                )}
                            </p>
                            {/* Secondary to the name in the pane header: readable, never louder than who you call. */}
                            <p className="mt-1 truncate text-[14px] font-medium leading-snug text-ink-2 tabular-nums">{shown.text}</p>
                            {hint && !live && <p className="mt-2 text-[13px] text-ink-3 text-pretty">{hint}</p>}
                        </>
                    ) : (
                        <>
                            <p className="text-[12px] font-medium text-ink-3">Téléphone</p>
                            <p className="mt-1 text-[14px] text-ink-2">Aucun numéro sur la fiche</p>
                        </>
                    )}
                </div>
                {shown &&
                    (live ? (
                        <button
                            type="button"
                            onClick={onHangup}
                            className={cn(pill, "bg-danger focus-visible:ring-danger")}
                        >
                            <PhoneOff size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden /> Raccrocher
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={onCall}
                            aria-keyshortcuts="C"
                            title="Appeler (C)"
                            className={cn(pill, "bg-success focus-visible:ring-success")}
                        >
                            <Phone size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden /> Appeler
                        </button>
                    ))}
            </div>

            <div className="mt-4 flex items-center gap-2 border-t border-line-subtle pt-4">
                {shown && (
                    <button
                        type="button"
                        onClick={() => {
                            void navigator.clipboard?.writeText(phone ?? "");
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1400);
                        }}
                        className={round}
                        aria-label="Copier le numéro"
                        title="Copier le numéro"
                    >
                        {copied ? <Check size={16} strokeWidth={2} absoluteStrokeWidth className="text-success" /> : <Copy size={16} strokeWidth={1.75} absoluteStrokeWidth />}
                    </button>
                )}
                {email && (
                    onEmail ? (
                        <button type="button" onClick={onEmail} className={round} aria-label={`Écrire à ${email}`} title={`Écrire à ${email}`}>
                            <Mail size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                        </button>
                    ) : (
                        <a href={`mailto:${email}`} className={round} aria-label={`Écrire à ${email}`} title={`Écrire à ${email}`}>
                            <Mail size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                        </a>
                    )
                )}
                {linkedin && (
                    <a href={url(linkedin)} target="_blank" rel="noopener noreferrer" className={round} aria-label="Profil LinkedIn" title="Profil LinkedIn">
                        <Linkedin size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                    </a>
                )}
                {website && (
                    <a href={url(website)} target="_blank" rel="noopener noreferrer" className={round} aria-label={`Site web : ${website}`} title={website}>
                        <Globe size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                    </a>
                )}
                {email && <span className="ml-1 min-w-0 truncate text-[13px] text-ink-3">{email}</span>}
            </div>
        </section>
    );
}
