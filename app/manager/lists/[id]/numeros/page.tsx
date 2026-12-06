"use client";

// Numéros de la liste: the clean-up of pooled numbers (lib/phones/shared.ts).
//   « Mobiles sans contact »: a mobile held only as a company's other number. Give it
//     to one of the company's people, or remove it.
//   « Numéros sur plusieurs fiches »: the same number copied on several records. Keep
//     it on one fiche, or remove it from every list of other numbers.

import { use, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Search, X } from "@/components/icons";
import { useToast } from "@/components/ui";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import type { NumberIssue } from "@/lib/phones/shared";

interface Payload {
    list: { id: string; name: string; missionName: string };
    orphans: NumberIssue[];
    shared: NumberIssue[];
    companyContacts: Record<string, { id: string; name: string }[]>;
}

const PAGE = 60;

const BUTTON = cn(
    "inline-flex h-9 items-center gap-1.5 rounded-control border border-transparent bg-surface px-3 text-[13px] font-medium text-ink-2 shadow-edge transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-2 hover:text-ink active:scale-[0.96] disabled:opacity-40 disabled:active:scale-100 motion-reduce:transition-none",
    FOCUS_RING,
);
const SELECT = cn(FIELD_BASE, "h-9 max-w-[220px] text-[13px]");

function matches(issue: NumberIssue, q: string): boolean {
    if (!q) return true;
    const digits = q.replace(/\D/g, "");
    if (digits.length >= 3 && issue.key.includes(digits.replace(/^0+/, "").replace(/^33/, ""))) return true;
    const text = q.toLowerCase();
    return issue.holders.some((h) => h.name.toLowerCase().includes(text) || h.companyName.toLowerCase().includes(text));
}

export default function ListNumbersPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const queryClient = useQueryClient();
    const { success, error: showError } = useToast();
    const [query, setQuery] = useState("");
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const [shown, setShown] = useState({ orphans: PAGE, shared: PAGE });

    const queryKey = ["list-numbers", id];
    const { data, isLoading, error, refetch } = useQuery({
        queryKey,
        queryFn: async () => {
            const res = await fetch(`/api/lists/${id}/numbers`);
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Impossible de charger les numéros");
            return json.data as Payload;
        },
    });

    const orphans = useMemo(() => (data?.orphans ?? []).filter((i) => matches(i, query.trim())), [data, query]);
    const shared = useMemo(() => (data?.shared ?? []).filter((i) => matches(i, query.trim())), [data, query]);

    const apply = async (key: string, body: Record<string, string>, done: string) => {
        setBusyKey(key);
        try {
            const res = await fetch(`/api/lists/${id}/numbers`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ key, ...body }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Action impossible");
            success("Numéro corrigé", done);
            await queryClient.invalidateQueries({ queryKey });
        } catch (e) {
            showError("Erreur", e instanceof Error ? e.message : "Action impossible");
        } finally {
            setBusyKey(null);
        }
    };

    return (
        <div className="mx-auto w-full max-w-[1120px] space-y-6">
            <div className="flex flex-wrap items-center gap-3">
                <Link href={`/manager/lists/${id}`} aria-label="Retour à la liste" className={cn("grid size-9 place-items-center rounded-full border border-transparent bg-surface text-ink-3 shadow-edge transition-colors hover:bg-surface-2 hover:text-ink", FOCUS_RING)}>
                    <ArrowLeft size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                </Link>
                <div className="min-w-0 flex-1">
                    <h1 className="truncate text-[16px] font-semibold text-ink">Numéros de la liste{data ? ` ${data.list.name}` : ""}</h1>
                    <p className="text-[13px] text-ink-3 text-pretty">
                        Les mobiles sans personne derrière et les numéros copiés sur plusieurs fiches. Chaque correction est enregistrée dans l&apos;historique des contacts.
                    </p>
                </div>
                <div className="relative w-full sm:w-[280px]">
                    <Search size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" />
                    <input
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Numéro, contact, société"
                        aria-label="Filtrer les numéros"
                        className={cn(FIELD_BASE, "h-10 pl-9 pr-9 text-[14px] [&::-webkit-search-cancel-button]:hidden")}
                    />
                    {query && (
                        <button type="button" onClick={() => setQuery("")} aria-label="Effacer le filtre" className={cn("absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-ink-4 hover:bg-surface-3 hover:text-ink", FOCUS_RING)}>
                            <X size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                        </button>
                    )}
                </div>
            </div>

            {isLoading ? (
                <ul className="space-y-2" aria-busy="true" aria-label="Chargement des numéros">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <li key={i} className="h-[72px] animate-pulse rounded-panel bg-surface-2" />
                    ))}
                </ul>
            ) : error ? (
                <div className="rounded-card border border-dashed border-line px-6 py-10 text-center">
                    <p className="text-[16px] font-semibold text-ink">{error instanceof Error ? error.message : "Impossible de charger les numéros"}</p>
                    <button type="button" onClick={() => void refetch()} className={cn("mt-4 h-10 rounded-control bg-ink px-4 text-[14px] font-semibold text-surface hover:bg-ink/90", FOCUS_RING)}>
                        Réessayer
                    </button>
                </div>
            ) : data && data.orphans.length === 0 && data.shared.length === 0 ? (
                <div className="rounded-card border border-dashed border-line px-6 py-14 text-center">
                    <p className="text-[16px] font-semibold text-ink">Rien à nettoyer</p>
                    <p className="mx-auto mt-1 max-w-[44ch] text-[14px] text-ink-3 text-pretty">Chaque mobile de cette liste appartient à une personne et aucun numéro n&apos;est copié sur plusieurs fiches.</p>
                </div>
            ) : (
                <>
                    <section aria-labelledby="orphelins-titre" className="space-y-3">
                        <h2 id="orphelins-titre" className="flex items-baseline gap-2 text-[14px] font-semibold text-ink">
                            Mobiles sans contact <span className="text-[13px] font-medium text-ink-3 tabular-nums">{orphans.length}</span>
                        </h2>
                        {orphans.length === 0 ? (
                            <p className="text-[13px] text-ink-3">{query ? "Aucun mobile ne correspond au filtre." : "Aucun mobile sans contact."}</p>
                        ) : (
                            <ul className="space-y-2">
                                {orphans.slice(0, shown.orphans).map((issue) => (
                                    <OrphanRow key={issue.key} issue={issue} contacts={data?.companyContacts[issue.holders[0].companyId] ?? []} busy={busyKey === issue.key} onApply={apply} />
                                ))}
                            </ul>
                        )}
                        {orphans.length > shown.orphans && (
                            <button type="button" className={BUTTON} onClick={() => setShown((s) => ({ ...s, orphans: s.orphans + PAGE }))}>
                                Afficher {Math.min(PAGE, orphans.length - shown.orphans)} de plus
                            </button>
                        )}
                    </section>

                    <section aria-labelledby="partages-titre" className="space-y-3">
                        <h2 id="partages-titre" className="flex items-baseline gap-2 text-[14px] font-semibold text-ink">
                            Numéros sur plusieurs fiches <span className="text-[13px] font-medium text-ink-3 tabular-nums">{shared.length}</span>
                        </h2>
                        {shared.length === 0 ? (
                            <p className="text-[13px] text-ink-3">{query ? "Aucun numéro ne correspond au filtre." : "Aucun numéro copié sur plusieurs fiches."}</p>
                        ) : (
                            <ul className="space-y-2">
                                {shared.slice(0, shown.shared).map((issue) => (
                                    <SharedRow key={issue.key} issue={issue} busy={busyKey === issue.key} onApply={apply} />
                                ))}
                            </ul>
                        )}
                        {shared.length > shown.shared && (
                            <button type="button" className={BUTTON} onClick={() => setShown((s) => ({ ...s, shared: s.shared + PAGE }))}>
                                Afficher {Math.min(PAGE, shared.length - shown.shared)} de plus
                            </button>
                        )}
                    </section>
                </>
            )}
        </div>
    );
}

type Apply = (key: string, body: Record<string, string>, done: string) => Promise<void>;

function OrphanRow({ issue, contacts, busy, onApply }: { issue: NumberIssue; contacts: { id: string; name: string }[]; busy: boolean; onApply: Apply }) {
    const [contactId, setContactId] = useState(contacts[0]?.id ?? "");
    const company = issue.holders[0];
    return (
        <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-panel border border-transparent bg-surface px-4 py-3 shadow-edge">
            <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-ink tabular-nums">{issue.phone}</p>
                <p className="truncate text-[13px] text-ink-3">
                    Autre numéro de {company.companyName}
                    {issue.holders.length > 1 ? ` et ${issue.holders.length - 1} autre${issue.holders.length > 2 ? "s" : ""} société${issue.holders.length > 2 ? "s" : ""}` : ""}
                </p>
            </div>
            {busy && <Loader2 size={16} className="animate-spin text-ink-3" aria-label="Enregistrement" />}
            {contacts.length > 0 && (
                <>
                    <select value={contactId} onChange={(e) => setContactId(e.target.value)} aria-label={`Contact qui reçoit le ${issue.phone}`} className={SELECT}>
                        {contacts.map((c) => (
                            <option key={c.id} value={c.id}>
                                {c.name}
                            </option>
                        ))}
                    </select>
                    <button type="button" disabled={busy || !contactId} className={BUTTON} onClick={() => void onApply(issue.key, { action: "assign", contactId }, `${issue.phone} attribué au contact.`)}>
                        Attribuer
                    </button>
                </>
            )}
            <button type="button" disabled={busy} className={BUTTON} onClick={() => void onApply(issue.key, { action: "unlink" }, `${issue.phone} retiré des autres numéros.`)}>
                Retirer
            </button>
        </li>
    );
}

function SharedRow({ issue, busy, onApply }: { issue: NumberIssue; busy: boolean; onApply: Apply }) {
    const holderValue = (h: NumberIssue["holders"][number]) => `${h.kind}:${h.id}`;
    const [keep, setKeep] = useState(holderValue(issue.holders.find((h) => h.on === "main") ?? issue.holders[0]));
    return (
        <li className="space-y-2 rounded-panel border border-transparent bg-surface px-4 py-3 shadow-edge">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p className="min-w-0 flex-1 text-[14px] font-semibold text-ink tabular-nums">
                    {issue.phone}
                    <span className="ms-2 text-[13px] font-medium text-ink-3">
                        {issue.holders.length} fiches{issue.mobile ? ", mobile" : ""}
                    </span>
                </p>
                {busy && <Loader2 size={16} className="animate-spin text-ink-3" aria-label="Enregistrement" />}
                <select value={keep} onChange={(e) => setKeep(e.target.value)} aria-label={`Fiche qui garde le ${issue.phone}`} className={SELECT}>
                    {issue.holders.map((h) => (
                        <option key={holderValue(h)} value={holderValue(h)}>
                            {h.kind === "contact" ? `${h.name}, ${h.companyName}` : `${h.companyName} (société)`}
                        </option>
                    ))}
                </select>
                <button
                    type="button"
                    disabled={busy}
                    className={BUTTON}
                    onClick={() => {
                        const [holderKind, holderId] = keep.split(":");
                        void onApply(issue.key, { action: "keep", holderKind, holderId }, `${issue.phone} gardé sur une seule fiche.`);
                    }}
                >
                    Garder ici seulement
                </button>
                <button type="button" disabled={busy} className={BUTTON} onClick={() => void onApply(issue.key, { action: "unlink" }, `${issue.phone} retiré des autres numéros.`)}>
                    Retirer des autres numéros
                </button>
            </div>
            <ul className="flex flex-wrap gap-1.5" aria-label={`Fiches qui ont le ${issue.phone}`}>
                {issue.holders.map((h) => (
                    <li key={holderValue(h)} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-surface-2 px-2.5 text-[12px] text-ink-2">
                        <span className="font-medium text-ink">{h.kind === "contact" ? h.name : h.companyName}</span>
                        {h.kind === "contact" && <span className="text-ink-3">{h.companyName}</span>}
                        <span className={h.on === "main" ? "text-success-ink" : "text-ink-3"}>{h.on === "main" ? "principal" : "autre numéro"}</span>
                    </li>
                ))}
            </ul>
        </li>
    );
}
