"use client";

import { useRef } from "react";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/components/ui/recipes";
import { sanitizeEmailHtml } from "@/components/email/inbox/inbox-utils";

// ============================================
// Pieces shared by the SDR « Ma signature » card, the mission email
// settings and the composer: the rendered signature, and a text area for a
// plain-text signature with buttons that insert {{fields}} at the caret.
// ============================================

export const SIGNATURE_FIELDS: { token: string; label: string }[] = [
    { token: "{{senderName}}", label: "Nom" },
    { token: "{{senderFirstName}}", label: "Prénom" },
    { token: "{{senderTitle}}", label: "Poste" },
    { token: "{{senderPhone}}", label: "Téléphone" },
    { token: "{{senderEmail}}", label: "Email" },
    { token: "{{clientName}}", label: "Client" },
];

/** A rendered signature, as the prospect sees it below the message. */
export function SignaturePreview({ html, empty, className }: { html: string | null | undefined; empty?: string; className?: string }) {
    if (!html) {
        return <p className={cn("text-[13px] text-ink-4", className)}>{empty ?? "Aucune signature"}</p>;
    }
    return (
        <div
            className={cn("text-[13px] leading-relaxed text-ink-2 [&_a]:text-link [&_img]:max-h-12", className)}
            // Built server-side from escaped text (lib/email/signature.ts); sanitized again for mailbox HTML
            dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(html) }}
        />
    );
}

export function SignatureEditor({
    id,
    value,
    onChange,
    placeholder,
    rows = 5,
    onSubmit,
}: {
    id?: string;
    value: string;
    onChange: (v: string) => void;
    placeholder?: string;
    rows?: number;
    /** Ctrl+Entrée (⌘+Entrée) inside the text area. */
    onSubmit?: () => void;
}) {
    const ref = useRef<HTMLTextAreaElement>(null);
    const insert = (token: string) => {
        const el = ref.current;
        if (!el) return onChange(value + token);
        const start = el.selectionStart ?? value.length;
        const end = el.selectionEnd ?? value.length;
        const next = value.slice(0, start) + token + value.slice(end);
        onChange(next);
        requestAnimationFrame(() => {
            el.focus();
            el.setSelectionRange(start + token.length, start + token.length);
        });
    };
    return (
        <div className="overflow-hidden rounded-xl border border-line bg-surface transition-[border-color,box-shadow,background-color] duration-150 hover:bg-surface-2/30 focus-within:border-primary-400 focus-within:bg-surface focus-within:ring-4 focus-within:ring-primary-500/12">
            <textarea
                id={id}
                ref={ref}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => {
                    if (onSubmit && e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        onSubmit();
                    }
                }}
                maxLength={2000}
                rows={rows}
                placeholder={placeholder}
                spellCheck
                className="block w-full resize-y bg-transparent px-3.5 py-2.5 font-mono text-[13px] leading-relaxed text-ink placeholder:font-sans placeholder:text-ink-4 focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-1 border-t border-line-subtle bg-surface-2/60 px-2 py-1.5" role="group" aria-label="Insérer un champ">
                <span className="me-1 text-[12px] text-ink-3">Insérer</span>
                {SIGNATURE_FIELDS.map((f) => (
                    <button
                        key={f.token}
                        type="button"
                        onClick={() => insert(f.token)}
                        title={`Insérer ${f.token}`}
                        className={cn(
                            "h-7 rounded-lg px-2 text-[12px] font-medium text-ink-2 transition-[background-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface hover:text-ink hover:shadow-edge active:scale-[0.96]",
                            FOCUS_RING,
                        )}
                    >
                        {f.label}
                    </button>
                ))}
            </div>
        </div>
    );
}
