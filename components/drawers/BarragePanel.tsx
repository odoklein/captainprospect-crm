"use client";

// What can follow « Barrage / mauvais interlocuteur », both optional: take this
// person out of the queue, and note the right one. The right contact is added to
// the company; the person on screen is never overwritten, and the result stays
// logged on them.

import { useId, useState } from "react";
import { ArrowRight, Check, ChevronDown, UserPlus } from "@/components/icons";
import { Button, Checkbox, Input } from "@/components/ui";
import { cn } from "@/lib/utils";

const EMPTY = { firstName: "", lastName: "", phone: "", email: "" };
type Person = typeof EMPTY;

const FIELDS: { key: keyof Person; label: string; type?: string }[] = [
    { key: "firstName", label: "Prénom" },
    { key: "lastName", label: "Nom" },
    { key: "phone", label: "Téléphone", type: "tel" },
    { key: "email", label: "Email", type: "email" },
];

export function BarragePanel({
    companyId,
    personName,
    wrongPerson,
    onWrongPerson,
    onDraft,
    onAdded,
    onOpenContact,
}: {
    companyId: string;
    /** The contact on screen; null when the call was to the company. */
    personName: string | null;
    wrongPerson: boolean;
    onWrongPerson: (wrong: boolean) => void;
    /** True while a contact is typed but not added yet. */
    onDraft: (pending: boolean) => void;
    onAdded: () => void;
    onOpenContact?: (contactId: string) => void;
}) {
    const id = useId();
    const [open, setOpen] = useState(false);
    const [person, setPerson] = useState<Person>(EMPTY);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [added, setAdded] = useState<{ id: string; name: string } | null>(null);

    const change = (next: Person) => {
        setPerson(next);
        setError(null);
        onDraft(Object.values(next).some((v) => v.trim()));
    };

    const save = async () => {
        if (saving) return;
        if (!person.firstName.trim() && !person.lastName.trim()) return setError("Indiquez un prénom ou un nom.");
        if (!person.phone.trim() && !person.email.trim()) return setError("Indiquez un téléphone ou un email.");
        setSaving(true);
        const body = Object.fromEntries(Object.entries(person).map(([k, v]) => [k, v.trim() || undefined]));
        const json = await fetch("/api/contacts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, ...body }) })
            .then((r) => r.json())
            .catch(() => null);
        setSaving(false);
        if (!json?.success || !json.data?.id) return setError(json?.error ?? "Le contact n'a pas pu être ajouté. Réessayez.");
        setAdded({ id: json.data.id, name: [person.firstName, person.lastName].map((v) => v.trim()).filter(Boolean).join(" ") });
        change(EMPTY);
        setOpen(false);
        onAdded();
    };

    return (
        <div className="space-y-3 rounded-card bg-surface-2 p-3.5">
            {personName && (
                <Checkbox
                    checked={wrongPerson}
                    onChange={(e) => onWrongPerson(e.target.checked)}
                    label={`Retirer ${personName} de la file`}
                    description="Ce n'est pas la bonne personne. La société reste à appeler."
                />
            )}

            <p role="status" className={cn("flex items-center gap-2 text-[13px] text-ink-2", !added && "sr-only")}>
                {added && (
                    <>
                        <Check className="size-4 shrink-0 text-success" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{added.name} est dans la société.</span>
                    </>
                )}
            </p>

            <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" size="sm" aria-expanded={open} aria-controls={`${id}-form`} onClick={() => setOpen((v) => !v)} className="gap-1.5">
                    <UserPlus className="size-4" aria-hidden />
                    {added ? "Ajouter un autre contact" : "Ajouter le bon contact"}
                    <ChevronDown className={cn("size-4 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} aria-hidden />
                </Button>
                {added && onOpenContact && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => onOpenContact(added.id)} className="gap-1.5">
                        Ouvrir sa fiche
                        <ArrowRight className="size-4" aria-hidden />
                    </Button>
                )}
            </div>

            {open && (
                <div
                    id={`${id}-form`}
                    role="group"
                    aria-label="Le bon contact"
                    className="space-y-3"
                    onKeyDown={(e) => {
                        if (e.key !== "Enter" || e.ctrlKey || e.metaKey || (e.target as HTMLElement).tagName !== "INPUT") return;
                        e.preventDefault();
                        void save();
                    }}
                >
                    <div className="grid grid-cols-2 gap-2.5">
                        {FIELDS.map((f, i) => (
                            <Input key={f.key} size="sm" label={f.label} type={f.type ?? "text"} autoComplete="off" autoFocus={i === 0} value={person[f.key]} onChange={(e) => change({ ...person, [f.key]: e.target.value })} />
                        ))}
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <p className={cn("text-[12px]", error ? "font-medium text-danger-ink" : "text-ink-3")} role={error ? "alert" : undefined}>
                            {error ?? "Un nom, et un téléphone ou un email."}
                        </p>
                        <Button type="button" variant="primary" size="sm" isLoading={saving} onClick={() => void save()} className="shrink-0">
                            Ajouter
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}
