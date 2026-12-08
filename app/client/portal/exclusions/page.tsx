"use client";

// Client portal, Prospects > « Ne pas contacter ». Self-service on purpose: when a
// prospect asks not to be called again, it has to take effect before the next
// calling session, not after a support request has reached a manager.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { AlertTriangle, Building2, Plus, RotateCcw, ShieldCheck, Upload, User } from "@/components/icons";
import { Button, ConfirmModal, EmptyState, PageHeader, SegmentedControl, Skeleton, useToast } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { ExcludeCompanyPanel } from "@/components/client/exclusions/ExcludeCompanyPanel";
import { ExclusionImportDialog } from "@/components/exclusions/ExclusionImportDialog";
import { ExclusionImportHistory } from "@/components/exclusions/ExclusionImportHistory";
import { cn } from "@/lib/utils";

interface ClientExclusion {
    id: string;
    target: "COMPANY" | "CONTACT";
    label: string;
    reason: string;
    createdAt: string;
    expiresAt: string | null;
    liftedAt: string | null;
    active: boolean;
}

const KEY = ["client", "exclusions"];
const IMPORTS = "/api/client/exclusions/import";
const day = (iso: string) => format(new Date(iso), "d MMMM yyyy", { locale: fr });

function since(x: ClientExclusion): string {
    if (x.liftedAt) return `Du ${day(x.createdAt)} au ${day(x.liftedAt)}`;
    if (x.expiresAt) return `Du ${day(x.createdAt)} au ${day(x.expiresAt)}`;
    return `Depuis le ${day(x.createdAt)}`;
}

export default function ClientExclusionsPage() {
    const toast = useToast();
    const client = useQueryClient();
    const [view, setView] = useState<"active" | "past">("active");
    const [adding, setAdding] = useState(false);
    const [importing, setImporting] = useState(false);
    const [importsKey, setImportsKey] = useState(0);
    const [lifting, setLifting] = useState<ClientExclusion | null>(null);
    const [saving, setSaving] = useState(false);

    const { data: rows, isError, error, refetch } = useQuery({
        queryKey: KEY,
        queryFn: async ({ signal }): Promise<ClientExclusion[]> => {
            const res = await fetch("/api/client/exclusions", { signal });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) throw new Error(json?.error ?? "Réessayez dans un instant.");
            return json.data;
        },
        gcTime: 30 * 60_000,
        retry: 1,
    });

    // Someone put on or taken off this list changes the companies page and the search too.
    const reload = () => {
        void client.invalidateQueries({ queryKey: KEY });
        void client.invalidateQueries({ queryKey: ["client", "database"] });
        client.removeQueries({ queryKey: ["client", "company-names"] });
    };

    const lift = async () => {
        if (!lifting) return;
        setSaving(true);
        try {
            const res = await fetch(`/api/exclusions/${lifting.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ liftReason: "Réactivation demandée depuis le portail client" }),
            });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) throw new Error(json?.error ?? "Réessayez dans un instant.");
            toast.success("C'est noté", `L'équipe peut de nouveau contacter ${lifting.label}.`);
            setLifting(null);
            reload();
        } catch (err) {
            toast.error("Le changement n'a pas été enregistré", err instanceof Error ? err.message : undefined);
        } finally {
            setSaving(false);
        }
    };

    const active = rows?.filter((r) => r.active) ?? [];
    const past = rows?.filter((r) => !r.active) ?? [];
    const shown = view === "past" && past.length > 0 ? past : active;
    const add = <Button size="sm" leftIcon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>Ajouter</Button>;

    return (
        <div className="mx-auto w-full max-w-[1200px] space-y-4 pb-10">
            <PageHeader
                title="Ne pas contacter"
                subtitle="L'équipe n'appelle plus et n'écrit plus à ces entreprises. L'effet est immédiat."
                actions={
                    <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" leftIcon={<Upload className="size-4" aria-hidden />} onClick={() => setImporting(true)}>Importer une liste</Button>
                        {rows && rows.length > 0 && add}
                    </div>
                }
                className="mb-0"
            />

            {!rows ? (
                isError ? (
                    <EmptyState icon={AlertTriangle} title="La liste n'a pas pu être chargée" description={error.message} action={<Button onClick={() => void refetch()}>Réessayer</Button>} />
                ) : (
                    <div aria-busy="true" aria-label="Chargement de la liste" className={cn(BOARD_CARD, "divide-y divide-line-subtle")}>
                        {[0, 1, 2, 3].map((i) => <div key={i} className="px-4 py-3"><Skeleton className="h-9" /></div>)}
                    </div>
                )
            ) : rows.length === 0 ? (
                <EmptyState icon={ShieldCheck} title="Personne sur cette liste" description="Ajoutez une entreprise que l'équipe ne doit pas appeler : un client actuel, un partenaire, un refus ferme." action={add} />
            ) : (
                <>
                    {past.length > 0 && (
                        <SegmentedControl sliding ariaLabel="Filtrer la liste" value={view} onChange={setView} options={[{ value: "active", label: "En cours", count: active.length }, { value: "past", label: "Terminés", count: past.length }]} />
                    )}
                    {shown.length === 0 ? (
                        <div className={BOARD_CARD}><EmptyState variant="inline" icon={ShieldCheck} title="Personne sur cette liste" description="L'équipe peut contacter toutes vos entreprises." /></div>
                    ) : (
                        <ul key={view} className={cn(BOARD_CARD, "animate-ds-enter divide-y divide-line-subtle overflow-hidden")}>
                            {shown.map((x) => {
                                const Icon = x.target === "COMPANY" ? Building2 : User;
                                return (
                                    <li key={x.id} className="flex items-center gap-3 px-4 py-3 [contain-intrinsic-size:auto_64px] [content-visibility:auto] sm:gap-4">
                                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-ink-2"><Icon className="size-4" aria-hidden /></span>
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-sm font-medium text-ink" title={x.label}>{x.label}</p>
                                            <p className="line-clamp-2 text-[13px] leading-5 text-ink-3">{x.reason}</p>
                                        </div>
                                        <p className="hidden shrink-0 text-[13px] text-ink-3 md:block">{since(x)}</p>
                                        {x.active && (
                                            <Button variant="ghost" size="sm" leftIcon={<RotateCcw className="size-4" aria-hidden />} onClick={() => setLifting(x)} aria-label={`Contacter à nouveau ${x.label}`}>
                                                <span className="max-sm:hidden">Contacter à nouveau</span>
                                            </Button>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </>
            )}

            <ExclusionImportHistory endpoint={IMPORTS} refreshKey={importsKey} />

            <ExcludeCompanyPanel isOpen={adding} onClose={() => setAdding(false)} onDone={() => { setAdding(false); setView("active"); reload(); }} />
            <ExclusionImportDialog isOpen={importing} onClose={() => setImporting(false)} onImported={() => { setImportsKey((k) => k + 1); reload(); }} endpoint={IMPORTS} />
            <ConfirmModal
                isOpen={!!lifting}
                onClose={() => setLifting(null)}
                onConfirm={() => void lift()}
                title={`Contacter à nouveau ${lifting?.label ?? ""} ?`}
                message="L'équipe pourra de nouveau appeler et écrire à ses contacts."
                confirmText="Contacter à nouveau"
                isLoading={saving}
            />
        </div>
    );
}
