"use client";

// « Orienté vers un autre interlocuteur » (anti-doublon §5): the SDR must say
// who the call was pointed to before saving: a contact of the company, a new
// one (added here), or « à identifier ». The one picked becomes the company's
// main contact in the mission and goes first in the queue; the owner of the
// company and an HS status never change.

import { useId, useState } from "react";
import { Check, UserPlus } from "@/components/icons";
import { Button, Input } from "@/components/ui";
import { cn } from "@/lib/utils";

export type RedirectChoice = { contactId: string } | { toIdentify: true };

interface CompanyContact {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    title?: string | null;
}

const EMPTY = { firstName: "", lastName: "", title: "", phone: "", email: "" };
type Person = typeof EMPTY;
const FIELDS: { key: keyof Person; label: string; type?: string }[] = [
    { key: "firstName", label: "Prénom" },
    { key: "lastName", label: "Nom" },
    { key: "title", label: "Fonction" },
    { key: "phone", label: "Téléphone", type: "tel" },
    { key: "email", label: "Email", type: "email" },
];

const nameOf = (c: CompanyContact) => [c.firstName, c.lastName].filter(Boolean).join(" ") || "Sans nom";

export function RedirectPanel({
    companyId,
    calledContactId,
    contacts,
    choice,
    onChoose,
    onAdded,
}: {
    companyId: string;
    /** The person on screen, who pointed elsewhere: not offered. */
    calledContactId: string | null;
    contacts: CompanyContact[];
    choice: RedirectChoice | null;
    onChoose: (choice: RedirectChoice | null) => void;
    onAdded: () => void;
}) {
    const id = useId();
    const [adding, setAdding] = useState(false);
    const [person, setPerson] = useState<Person>(EMPTY);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [added, setAdded] = useState<CompanyContact[]>([]);

    const others = [...contacts, ...added.filter((a) => !contacts.some((c) => c.id === a.id))].filter((c) => c.id !== calledContactId);
    const chosenId = choice && "contactId" in choice ? choice.contactId : null;
    const toIdentify = !!choice && "toIdentify" in choice;

    const save = async () => {
        if (saving) return;
        if (!person.firstName.trim() && !person.lastName.trim()) return setError("Indiquez un prénom ou un nom.");
        setSaving(true);
        const body = Object.fromEntries(Object.entries(person).map(([k, v]) => [k, v.trim() || undefined]));
        const json = await fetch("/api/contacts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, ...body }) })
            .then((r) => r.json())
            .catch(() => null);
        setSaving(false);
        if (!json?.success || !json.data?.id) return setError(json?.error ?? "Le contact n'a pas pu être ajouté. Réessayez.");
        const created = { id: json.data.id as string, firstName: person.firstName.trim(), lastName: person.lastName.trim(), title: person.title.trim() };
        setAdded((list) => [...list, created]);
        setPerson(EMPTY);
        setError(null);
        setAdding(false);
        onChoose({ contactId: created.id });
        onAdded();
    };

    return (
        <fieldset className="space-y-2.5 rounded-card bg-surface-2 p-3.5">
            <legend className="sr-only">Vers qui l'appel a été orienté</legend>
            <p className="text-[13px] font-semibold text-ink">
                Vers qui ? <span className="font-normal text-ink-3">Obligatoire. Il devient le contact principal.</span>
            </p>

            {others.length > 0 && (
                <div role="radiogroup" aria-label="Contacts de la société" className="flex flex-col gap-1">
                    {others.map((c) => (
                        <button
                            key={c.id}
                            type="button"
                            role="radio"
                            aria-checked={chosenId === c.id}
                            onClick={() => onChoose(chosenId === c.id ? null : { contactId: c.id })}
                            className={cn(
                                "flex items-center gap-2 rounded-control px-2.5 py-2 text-left text-[13px] transition-colors active:scale-[0.96]",
                                chosenId === c.id ? "bg-primary-50 text-primary-800 shadow-edge" : "bg-surface hover:bg-surface-3 text-ink-2",
                            )}
                        >
                            <span className={cn("grid size-4 shrink-0 place-items-center rounded-full", chosenId === c.id ? "bg-primary-600 text-white" : "bg-surface-3")} aria-hidden>
                                {chosenId === c.id && <Check className="size-3" />}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-medium">{nameOf(c)}</span>
                            {c.title && <span className="min-w-0 truncate text-[12px] text-ink-3">{c.title}</span>}
                        </button>
                    ))}
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" size="sm" aria-expanded={adding} aria-controls={`${id}-form`} onClick={() => setAdding((v) => !v)} className="gap-1.5">
                    <UserPlus className="size-4" aria-hidden />
                    Nouveau contact
                </Button>
                <Button
                    type="button"
                    variant={toIdentify ? "primary" : "ghost"}
                    size="sm"
                    aria-pressed={toIdentify}
                    onClick={() => onChoose(toIdentify ? null : { toIdentify: true })}
                >
                    À identifier
                </Button>
            </div>

            {adding && (
                <div
                    id={`${id}-form`}
                    role="group"
                    aria-label="Le nouvel interlocuteur"
                    className="space-y-3"
                    onKeyDown={(e) => {
                        if (e.key !== "Enter" || e.ctrlKey || e.metaKey || (e.target as HTMLElement).tagName !== "INPUT") return;
                        e.preventDefault();
                        void save();
                    }}
                >
                    <div className="grid grid-cols-2 gap-2.5">
                        {FIELDS.map((f, i) => (
                            <Input key={f.key} size="sm" label={f.label} type={f.type ?? "text"} autoComplete="off" autoFocus={i === 0} value={person[f.key]} onChange={(e) => { setPerson({ ...person, [f.key]: e.target.value }); setError(null); }} />
                        ))}
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <p className={cn("text-[12px]", error ? "font-medium text-danger-ink" : "text-ink-3")} role={error ? "alert" : undefined}>
                            {error ?? "Un nom suffit. Le téléphone viendra plus tard si vous ne l'avez pas."}
                        </p>
                        <Button type="button" variant="primary" size="sm" isLoading={saving} onClick={() => void save()} className="shrink-0">
                            Ajouter et choisir
                        </Button>
                    </div>
                </div>
            )}
        </fieldset>
    );
}
