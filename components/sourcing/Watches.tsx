"use client";

import { useEffect, useState } from "react";
import { Bell, Loader2, RotateCcw, Trash2 } from "@/components/icons";
import { Button, Callout, Modal, ModalFooter, SegmentedControl, useToast } from "@/components/ui";
import Input from "@/components/ui/Input";
import { EYEBROW, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { querySummary } from "@/lib/sourcing/intel";
import type { SourceId, SourcingQuery, SourcingWatchView } from "@/lib/sourcing/types";

// ============================================
// « Veilles »: saved searches re-run every week or month. The list sits on
// the start screen; a watch with new companies opens them as results.
// ============================================

const CADENCE = { weekly: "Chaque semaine", monthly: "Chaque mois" } as const;

function ago(iso: string | null) {
    if (!iso) return "Jamais relancée";
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
    return days <= 0 ? "Relancée aujourd'hui" : days === 1 ? "Relancée hier" : `Relancée il y a ${days} jours`;
}

export function WatchList({
    watches,
    onOpen,
    onChange,
}: {
    watches: SourcingWatchView[] | null;
    onOpen: (w: SourcingWatchView) => void;
    onChange: () => void;
}) {
    const { error: showError, success } = useToast();
    const [running, setRunning] = useState<string | null>(null);

    const runNow = async (w: SourcingWatchView) => {
        setRunning(w.id);
        try {
            const res = await fetch(`/api/prospects/sourcing/watches/${w.id}/run`, { method: "POST" });
            const json = await res.json();
            if (!json.success) throw new Error(json.error);
            const added = json.data.added as number;
            success("Veille relancée", added ? `${added} nouvelle${added > 1 ? "s" : ""} société${added > 1 ? "s" : ""}` : "Aucune nouvelle société");
            onChange();
        } catch (e) {
            showError("Veille", e instanceof Error ? e.message : "Relance impossible");
        } finally {
            setRunning(null);
        }
    };

    const remove = async (w: SourcingWatchView) => {
        if (!window.confirm(`Arrêter la veille « ${w.name} » ? Les sociétés déjà importées restent dans leurs listes.`)) return;
        await fetch(`/api/prospects/sourcing/watches/${w.id}`, { method: "DELETE" }).catch(() => null);
        onChange();
    };

    return (
        <div className="rounded-card border border-line bg-surface shadow-card">
            <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
                <p className={cn(EYEBROW, "flex items-center gap-1.5")}>
                    <Bell className="size-3.5" /> Veilles
                </p>
                {watches && watches.length > 0 && <span className="text-xs text-ink-4 tabular-nums">{watches.length}</span>}
            </div>
            {watches === null ? (
                <div className="space-y-2 p-5">
                    {[0, 1].map((i) => (
                        <div key={i} className="h-14 animate-pulse rounded-panel bg-surface-2" />
                    ))}
                </div>
            ) : watches.length === 0 ? (
                <p className="px-5 py-5 text-sm text-ink-3">
                    Aucune veille. Après une recherche, « Enregistrer en veille » la relance chaque semaine et ne vous montre que les nouvelles
                    sociétés.
                </p>
            ) : (
                <ul className="divide-y divide-line-subtle">
                    {watches.map((w) => (
                        <li key={w.id} className="group flex items-start gap-3 px-5 py-3.5">
                            <button type="button" onClick={() => onOpen(w)} className={cn("min-w-0 flex-1 rounded-control text-left", FOCUS_RING)}>
                                <span className="flex items-center gap-2">
                                    <span className="truncate text-sm font-semibold text-ink">{w.name}</span>
                                    {w.newCount > 0 && (
                                        <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-3xs font-bold text-accent-fg tabular-nums">
                                            {w.newCount} nouvelle{w.newCount > 1 ? "s" : ""}
                                        </span>
                                    )}
                                </span>
                                <span className="mt-0.5 block truncate text-xs text-ink-3">{querySummary(w.query)}</span>
                                <span className={cn("mt-0.5 block text-2xs", w.lastError ? "text-warning-ink" : "text-ink-4")}>
                                    {w.lastError ? `Dernière relance en échec : ${w.lastError}` : `${CADENCE[w.cadence]}, ${ago(w.lastRunAt).toLowerCase()}`}
                                </span>
                            </button>
                            <div className="flex shrink-0 items-center gap-0.5">
                                <button
                                    type="button"
                                    onClick={() => void runNow(w)}
                                    disabled={!!running}
                                    aria-label={`Relancer ${w.name} maintenant`}
                                    title="Relancer maintenant"
                                    className={cn("inline-flex size-8 items-center justify-center rounded-control text-ink-3 hover:bg-surface-2 hover:text-ink disabled:opacity-45", FOCUS_RING)}
                                >
                                    {running === w.id ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void remove(w)}
                                    aria-label={`Arrêter ${w.name}`}
                                    title="Arrêter la veille"
                                    className={cn("inline-flex size-8 items-center justify-center rounded-control text-ink-3 hover:bg-danger-soft hover:text-danger", FOCUS_RING)}
                                >
                                    <Trash2 className="size-4" />
                                </button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export function SaveWatchDialog({
    open,
    onClose,
    query,
    sources,
    sentence,
    missionId,
    baselineKeys,
    onSaved,
}: {
    open: boolean;
    onClose: () => void;
    query?: SourcingQuery;
    sources: SourceId[];
    sentence?: string;
    missionId?: string | null;
    baselineKeys: () => string[];
    onSaved: (w: SourcingWatchView) => void;
}) {
    const [name, setName] = useState("");
    const [cadence, setCadence] = useState<"weekly" | "monthly">("weekly");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (open && query) {
            setName(querySummary(query).slice(0, 160));
            setError(null);
        }
    }, [open, query]);

    const save = async () => {
        if (!query) return;
        setSaving(true);
        setError(null);
        try {
            const res = await fetch("/api/prospects/sourcing/watches", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name, query, sources, cadence, sentence: sentence || undefined, missionId: missionId || undefined, baselineKeys: baselineKeys() }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Enregistrement impossible");
            onSaved(json.data as SourcingWatchView);
            onClose();
        } catch (e) {
            setError(e instanceof Error ? e.message : "Enregistrement impossible");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal isOpen={open} onClose={saving ? () => {} : onClose} title="Enregistrer en veille" description="La recherche se relance seule. Seules les sociétés jamais vues apparaissent." size="md">
            <div className="space-y-5">
                <Input label="Nom de la veille" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
                <div className="space-y-1.5">
                    <span className="text-sm font-medium text-ink-2">Fréquence</span>
                    <SegmentedControl<"weekly" | "monthly">
                        ariaLabel="Fréquence"
                        value={cadence}
                        onChange={setCadence}
                        options={[
                            { value: "weekly", label: "Chaque semaine" },
                            { value: "monthly", label: "Chaque mois" },
                        ]}
                    />
                </div>
                <Callout tone="info">
                    Les sociétés affichées aujourd&apos;hui comptent comme déjà vues. Google Maps est plafonné à 600 crédits par relance ; le
                    Registre et Apollo n&apos;ont pas de coût par recherche.
                </Callout>
                {error && <Callout tone="danger">{error}</Callout>}
            </div>
            <ModalFooter>
                <Button variant="ghost" onClick={onClose} disabled={saving}>
                    Annuler
                </Button>
                <Button onClick={() => void save()} disabled={saving || !name.trim()}>
                    {saving ? <Loader2 className="size-4 animate-spin" /> : <Bell className="size-4" />} Enregistrer
                </Button>
            </ModalFooter>
        </Modal>
    );
}
