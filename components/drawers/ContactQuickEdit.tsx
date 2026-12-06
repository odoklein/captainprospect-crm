"use client";

// ============================================
// Quick fixes on the call fiche, without opening the edit form:
//   QuickRename     the name in the pane header, edited in place (Entrée saves, Échap cancels)
//   ContactHistory  who changed what on this contact (« Modifications »)
//   patchContact    the PUT every quick fix goes through (it is recorded in the history)
// ============================================

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Loader2, Pencil, X } from "@/components/icons";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";

export async function patchContact(contactId: string, data: Record<string, unknown>): Promise<void> {
    const res = await fetch(`/api/contacts/${contactId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
    });
    const json = await res.json().catch(() => null);
    if (!json?.success) throw new Error(json?.error || "Impossible de mettre à jour le contact");
}

export const contactHistoryKey = (contactId: string | null) => ["contact-history", contactId] as const;

const ICON_BUTTON = cn(
    "grid size-8 shrink-0 place-items-center rounded-control text-ink-3 transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-2 hover:text-ink active:scale-[0.96] disabled:opacity-40 motion-reduce:transition-none",
    FOCUS_RING,
);

export function QuickRename({
    contactId,
    firstName,
    lastName,
    onSaved,
    onError,
    children,
}: {
    contactId: string;
    firstName: string | null;
    lastName: string | null;
    onSaved: () => void;
    onError: (message: string) => void;
    /** The identity shown when not editing. */
    children: ReactNode;
}) {
    const [editing, setEditing] = useState(false);
    const [first, setFirst] = useState(firstName ?? "");
    const [last, setLast] = useState(lastName ?? "");
    const [saving, setSaving] = useState(false);
    const firstRef = useRef<HTMLInputElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!editing) {
            setFirst(firstName ?? "");
            setLast(lastName ?? "");
        }
    }, [firstName, lastName, editing]);
    useEffect(() => {
        if (editing) firstRef.current?.focus();
    }, [editing]);

    const close = () => {
        setEditing(false);
        requestAnimationFrame(() => buttonRef.current?.focus());
    };
    const save = async () => {
        if (saving) return;
        if (first.trim() === (firstName ?? "") && last.trim() === (lastName ?? "")) return close();
        setSaving(true);
        try {
            await patchContact(contactId, { firstName: first.trim(), lastName: last.trim() });
            onSaved();
            close();
        } catch (e) {
            onError(e instanceof Error ? e.message : "Impossible de renommer le contact");
        } finally {
            setSaving(false);
        }
    };

    if (!editing) {
        return (
            <div className="group/rename flex min-w-0 items-center gap-1">
                <div className="min-w-0 flex-1">{children}</div>
                <button ref={buttonRef} type="button" onClick={() => setEditing(true)} aria-label="Modifier le nom du contact" title="Modifier le nom" className={ICON_BUTTON}>
                    <Pencil size={14} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                </button>
            </div>
        );
    }

    return (
        <form
            className="flex min-w-0 items-center gap-1.5"
            aria-label="Nom du contact"
            onSubmit={(e) => {
                e.preventDefault();
                void save();
            }}
            onKeyDown={(e) => {
                if (e.key === "Escape") {
                    e.stopPropagation();
                    close();
                }
            }}
        >
            <input ref={firstRef} value={first} onChange={(e) => setFirst(e.target.value)} placeholder="Prénom" aria-label="Prénom" className={cn(FIELD_BASE, "h-9 min-w-0 flex-1 text-[14px]")} />
            <input value={last} onChange={(e) => setLast(e.target.value)} placeholder="Nom" aria-label="Nom" className={cn(FIELD_BASE, "h-9 min-w-0 flex-1 text-[14px]")} />
            <button type="submit" disabled={saving} aria-label="Enregistrer le nom" className={cn(ICON_BUTTON, "bg-ink text-surface hover:bg-ink/90 hover:text-surface")}>
                {saving ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Check size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />}
            </button>
            <button type="button" onClick={close} aria-label="Annuler" className={ICON_BUTTON}>
                <X size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
            </button>
        </form>
    );
}

interface HistoryEvent {
    id: string;
    at: string;
    by: string | null;
    summary: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
}

const FIELD_LABELS: Record<string, string> = {
    firstName: "Prénom",
    lastName: "Nom",
    title: "Fonction",
    email: "Email",
    phone: "Numéro principal",
    linkedin: "LinkedIn",
    additionalPhones: "Autres numéros",
    additionalEmails: "Autres emails",
};

function show(value: unknown): string {
    if (Array.isArray(value)) return value.length ? value.join(", ") : "aucun";
    return typeof value === "string" && value ? value : "vide";
}

export function ContactHistory({ contactId }: { contactId: string }) {
    const [open, setOpen] = useState(false);
    const { data: events = [], isLoading } = useQuery({
        queryKey: contactHistoryKey(contactId),
        queryFn: async () => {
            const res = await fetch(`/api/contacts/${contactId}/history`);
            const json = await res.json();
            return (json.success ? json.data.events : []) as HistoryEvent[];
        },
        staleTime: 30_000,
    });

    if (!isLoading && events.length === 0) return null;
    const panelId = `historique-${contactId}`;

    return (
        <div className="border-b border-line-subtle px-4 py-3">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                aria-controls={panelId}
                className={cn("flex w-full items-center gap-2 rounded-control text-left text-[12px] font-medium text-ink-3 hover:text-ink", FOCUS_RING)}
            >
                Modifications
                <span className="tabular-nums">{isLoading ? "" : events.length}</span>
                <ChevronDown size={14} strokeWidth={1.75} absoluteStrokeWidth aria-hidden className={cn("ms-auto transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")} />
            </button>
            {open && (
                <ol id={panelId} className="mt-2 space-y-2">
                    {events.map((e) => (
                        <li key={e.id} className="text-[12px] leading-snug">
                            <p className="text-ink-3 tabular-nums">
                                {new Date(e.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                                {e.by ? `, ${e.by}` : ""}
                            </p>
                            <ul className="mt-0.5 space-y-0.5 text-ink-2">
                                {Object.keys(e.after ?? {}).map((field) => (
                                    <li key={field} className="break-words">
                                        <span className="font-medium text-ink">{FIELD_LABELS[field] ?? field}</span> : {show(e.before?.[field])} <span aria-hidden>→</span>
                                        <span className="sr-only">devient</span> {show(e.after?.[field])}
                                    </li>
                                ))}
                            </ul>
                        </li>
                    ))}
                </ol>
            )}
        </div>
    );
}
