"use client";

// « Ne pas contacter » > Ajouter: find the company, then say why. One panel whose
// content changes, instead of a search window followed by a second window.

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, ChevronRight, Search } from "@/components/icons";
import { Button, Chip, Drawer, EmptyState, Field, IconButton, Input, SegmentedControl, Skeleton, Textarea, useToast } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { EXCLUSION_DURATIONS, MAX_EXCLUSION_REASON_LENGTH } from "@/lib/exclusions/constants";
import { usePortalAccess } from "@/lib/client-portal/use-portal-access";
import { cn } from "@/lib/utils";

interface PickedCompany { id: string; name: string; contactCount: number }

/** In the client's words; the team's own presets speak about « le client ». */
const REASONS = ["Déjà client chez nous", "Nous sommes déjà en contact", "L'entreprise ne veut plus être appelée", "Hors cible"];

const contacts = (n: number) => (n === 0 ? "Aucun contact" : `${n} contact${n > 1 ? "s" : ""}`);

export function ExcludeCompanyPanel({ isOpen, onClose, onDone }: { isOpen: boolean; onClose: () => void; onDone: () => void }) {
    const toast = useToast();
    const { data: access } = usePortalAccess();
    const [typed, setTyped] = useState("");
    const [query, setQuery] = useState("");
    const [company, setCompany] = useState<PickedCompany | null>(null);
    const [reason, setReason] = useState("");
    const [duration, setDuration] = useState("permanent");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const timer = window.setTimeout(() => setQuery(typed.trim()), 200);
        return () => window.clearTimeout(timer);
    }, [typed]);

    // A client whose companies are not shown must type the name (the server says so too).
    const tooShort = !access?.portalShowDatabase && query.length < 3;
    const { data, isPending, isError, isPlaceholderData, refetch } = useQuery({
        queryKey: ["client", "company-names", query],
        queryFn: async ({ signal }): Promise<PickedCompany[]> => {
            const res = await fetch(`/api/client/database?view=names&q=${encodeURIComponent(query)}`, { signal });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) throw new Error(json?.error ?? "Réessayez dans un instant.");
            return json.data.companies ?? [];
        },
        enabled: isOpen && !tooShort,
        placeholderData: (previous) => previous,
        retry: 1,
    });

    const reset = () => { setTyped(""); setQuery(""); setCompany(null); setReason(""); setDuration("permanent"); };
    const close = () => { onClose(); reset(); };

    const save = async () => {
        if (!company) return;
        setSaving(true);
        try {
            const res = await fetch("/api/client/exclusions", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ target: "COMPANY", companyId: company.id, reason: reason.trim(), duration }),
            });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) throw new Error(json?.error ?? "Réessayez dans un instant.");
            toast.success("C'est noté", `${json.data.label} ne sera plus contactée.`);
            reset();
            onDone();
        } catch (err) {
            toast.error("L'entreprise n'a pas été ajoutée", err instanceof Error ? err.message : undefined);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Drawer
            isOpen={isOpen}
            onClose={close}
            closeOnOverlay={!company}
            title={company ? company.name : "Ne plus contacter une entreprise"}
            description={company ? contacts(company.contactCount) : "Cherchez-la dans votre base."}
            headerLeft={company ? <IconButton icon={ArrowLeft} label="Choisir une autre entreprise" size="sm" onClick={() => setCompany(null)} /> : undefined}
            footer={company ? (
                <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={close} disabled={saving}>Annuler</Button>
                    <Button onClick={() => void save()} isLoading={saving} disabled={reason.trim().length < 3}>Ne plus contacter</Button>
                </div>
            ) : undefined}
        >
            {company ? (
                <div key="why" className="space-y-5 duration-200 animate-in fade-in slide-in-from-right-4">
                    <Field label="Pourquoi ?" required>
                        <div className="space-y-2">
                            <div className="flex flex-wrap gap-1.5">
                                {REASONS.map((r) => <Chip key={r} selected={reason === r} onClick={() => setReason(r)}>{r}</Chip>)}
                            </div>
                            <Textarea value={reason} onChange={(e) => setReason(e.target.value.slice(0, MAX_EXCLUSION_REASON_LENGTH))} rows={3} placeholder="Ou écrivez votre raison" aria-label="Pourquoi ?" />
                        </div>
                    </Field>
                    <Field label="Pendant combien de temps ?">
                        <SegmentedControl sliding ariaLabel="Durée" value={duration} onChange={setDuration} options={EXCLUSION_DURATIONS.map((d) => ({ value: d.value, label: d.label }))} />
                    </Field>
                    <p className="text-[13px] leading-5 text-ink-3">L&apos;équipe arrête tout de suite les appels et les emails vers cette entreprise. Vous pourrez revenir en arrière.</p>
                </div>
            ) : (
                <div key="who" className="space-y-3">
                    <Input type="search" autoFocus icon={<Search className="size-4" aria-hidden />} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Nom de l'entreprise" aria-label="Nom de l'entreprise" />
                    {tooShort ? (
                        <p className="px-1 text-[13px] text-ink-3">Tapez au moins 3 lettres de son nom.</p>
                    ) : isError ? (
                        <EmptyState variant="inline" icon={Search} title="La recherche n'a pas abouti" action={<Button variant="secondary" size="sm" onClick={() => void refetch()}>Réessayer</Button>} />
                    ) : isPending ? (
                        <div className="space-y-2" aria-busy="true">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 rounded-[10px]" />)}</div>
                    ) : data.length === 0 ? (
                        <EmptyState variant="inline" icon={Search} title="Aucune entreprise trouvée" description="Elle est peut-être déjà dans la liste. Pour une entreprise absente de votre base, importez un fichier." />
                    ) : (
                        <ul className={cn(BOARD_CARD, "divide-y divide-line-subtle overflow-hidden transition-opacity duration-150", isPlaceholderData && "opacity-60")}>
                            {data.map((c) => (
                                <li key={c.id}>
                                    <button type="button" onClick={() => setCompany(c)} className="group flex w-full items-center gap-3 px-3.5 py-2.5 text-left outline-none transition-colors duration-150 hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus">
                                        <Building2 className="size-4 shrink-0 text-ink-3" aria-hidden />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-medium text-ink">{c.name}</span>
                                            <span className="block text-xs text-ink-3">{contacts(c.contactCount)}</span>
                                        </span>
                                        <ChevronRight className="size-4 shrink-0 text-ink-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </Drawer>
    );
}
