"use client";

import { useEffect, useState } from "react";
import { Check, Globe, Loader2, Play, Sparkles } from "@/components/icons";
import { AiMark, Button, Callout, Modal, ModalFooter, SegmentedControl, Textarea } from "@/components/ui";
import Input from "@/components/ui/Input";
import { EYEBROW, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { AI_TEMPLATES } from "@/lib/sourcing/intel";
import type { AiAnswerKind, AiCell, AiColumn, AiWhere, SourcedLead } from "@/lib/sourcing/types";
import { Cell } from "./ResultsGrid";

// ============================================
// New AI column: a ready-made question or your own, tried on 10 companies
// first (answers shown with their source), then run on the selection or on
// every company shown. « web » questions spend one web search per company.
// ============================================

const KIND: { value: AiAnswerKind; label: string }[] = [
    { value: "text", label: "Texte court" },
    { value: "yesno", label: "Oui ou non" },
    { value: "number", label: "Nombre" },
    { value: "choice", label: "Choix" },
];

let n = 0;
const newId = () => `c${Date.now().toString(36)}${(n++).toString(36)}`;

export function AiColumnDialog({
    open,
    onClose,
    sample,
    selectedCount,
    shownCount,
    budgetLeft,
    onTrial,
    onRun,
}: {
    open: boolean;
    onClose: () => void;
    /** First rows on screen, for the trial. */
    sample: SourcedLead[];
    selectedCount: number;
    shownCount: number;
    budgetLeft: number;
    onTrial: (c: AiColumn, ids: string[]) => Promise<Record<string, AiCell>>;
    onRun: (c: AiColumn, scope: "selection" | "shown") => void;
}) {
    const [label, setLabel] = useState("");
    const [question, setQuestion] = useState("");
    const [kind, setKind] = useState<AiAnswerKind>("text");
    const [choices, setChoices] = useState("");
    const [where, setWhere] = useState<AiWhere>("web");
    const [column, setColumn] = useState<AiColumn | null>(null);
    const [trial, setTrial] = useState<Record<string, AiCell> | null>(null);
    const [trying, setTrying] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        setLabel("");
        setQuestion("");
        setKind("text");
        setChoices("");
        setWhere("web");
        setColumn(null);
        setTrial(null);
        setError(null);
    }, [open]);

    // A trial belongs to one question: editing it starts over.
    useEffect(() => {
        setColumn(null);
        setTrial(null);
    }, [question, kind, where, choices]);

    const build = (): AiColumn | null => {
        const ch = choices.split(/,|\n/).map((c) => c.trim()).filter(Boolean).slice(0, 8);
        if (!label.trim() || question.trim().length < 8 || (kind === "choice" && ch.length < 2)) return null;
        return { id: column?.id ?? newId(), label: label.trim().slice(0, 60), question: question.trim().slice(0, 500), kind, where, ...(kind === "choice" ? { choices: ch } : {}) };
    };
    const draft = build();
    const trialIds = sample.slice(0, 10).map((l) => l.id);

    const pick = (t: (typeof AI_TEMPLATES)[number]) => {
        setLabel(t.label);
        setQuestion(t.question);
        setKind(t.kind);
        setWhere(t.where);
        setChoices(t.choices?.join(", ") ?? "");
        setTrial(null);
    };

    const runTrial = async () => {
        if (!draft) return;
        setTrying(true);
        setError(null);
        setColumn(draft);
        try {
            setTrial(await onTrial(draft, trialIds));
        } catch (e) {
            setError(e instanceof Error ? e.message : "Essai impossible");
        } finally {
            setTrying(false);
        }
    };

    const cost = (count: number) => (where === "web" ? `${count} recherche${count > 1 ? "s" : ""} web` : "sans recherche web");

    return (
        <Modal isOpen={open} onClose={trying ? () => {} : onClose} title="Nouvelle colonne IA" description="Une question posée à chaque société. Réponse sourcée, ou « non trouvé »." size="xl">
            <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
                <div>
                    <p className={cn(EYEBROW, "mb-2")}>Modèles</p>
                    <div className="space-y-1">
                        {AI_TEMPLATES.map((t) => (
                            <button
                                key={t.label}
                                type="button"
                                onClick={() => pick(t)}
                                className={cn(
                                    "flex w-full items-start gap-2 rounded-control px-2.5 py-2 text-left transition-colors",
                                    label === t.label ? "bg-primary-50" : "hover:bg-surface-2",
                                    FOCUS_RING,
                                )}
                            >
                                {t.where === "web" ? <Globe className="mt-0.5 size-3.5 shrink-0 text-ink-4" /> : <Sparkles className="mt-0.5 size-3.5 shrink-0 text-ink-4" />}
                                <span className="min-w-0">
                                    <span className="block text-sm font-medium text-ink">{t.label}</span>
                                    <span className="block text-2xs text-ink-4">{t.where === "web" ? "Lit le site et le web" : "Sans recherche web"}</span>
                                </span>
                                {label === t.label && <Check className="ml-auto mt-0.5 size-3.5 shrink-0 text-primary-700" />}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="min-w-0 space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                        <Input label="Nom de la colonne" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="Ex. : Prend des rendez-vous en ligne" />
                        <div className="space-y-1.5">
                            <span className="block text-[13px] font-medium text-ink-2">Où chercher</span>
                            <SegmentedControl<AiWhere>
                                ariaLabel="Où chercher"
                                value={where}
                                onChange={setWhere}
                                options={[
                                    { value: "web", label: "Site et web", icon: Globe },
                                    { value: "known", label: "Déjà trouvé", icon: Sparkles },
                                ]}
                            />
                        </div>
                    </div>
                    <Textarea
                        label="Question"
                        rows={3}
                        maxLength={500}
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        placeholder="Ex. : La société propose-t-elle la prise de rendez-vous en ligne sur son site ?"
                    />
                    <div className="flex flex-wrap items-end gap-4">
                        <div className="space-y-1.5">
                            <span className="block text-[13px] font-medium text-ink-2">Réponse attendue</span>
                            <SegmentedControl<AiAnswerKind> ariaLabel="Réponse attendue" size="sm" value={kind} onChange={setKind} options={KIND} />
                        </div>
                        {kind === "choice" && (
                            <div className="min-w-56 flex-1">
                                <Input label="Choix possibles" value={choices} onChange={(e) => setChoices(e.target.value)} placeholder="Professionnels, Particuliers, Les deux" />
                            </div>
                        )}
                    </div>

                    <div className="rounded-panel border border-line">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
                            <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                                <AiMark className="size-3.5 text-accent" /> Essai sur {trialIds.length} sociétés
                            </p>
                            <Button size="sm" variant="secondary" onClick={() => void runTrial()} disabled={!draft || trying || trialIds.length === 0 || (where === "web" && budgetLeft <= 0)}>
                                {trying ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />} {trial ? "Refaire l'essai" : "Essayer"}
                                <span className="text-ink-4">({cost(trialIds.length)})</span>
                            </Button>
                        </div>
                        {trial ? (
                            <ul className="max-h-64 divide-y divide-line-subtle overflow-y-auto">
                                {sample.slice(0, 10).map((l) => (
                                    <li key={l.id} className="grid grid-cols-[180px_minmax(0,1fr)] gap-3 px-4 py-2">
                                        <span className="truncate text-sm font-medium text-ink">{l.name}</span>
                                        <Cell cell={trial[l.id]} busy={false} />
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="px-4 py-4 text-xs text-ink-3">
                                Vérifiez les réponses sur quelques sociétés avant de lancer sur toute la liste. Une question précise donne de meilleures
                                réponses.
                            </p>
                        )}
                    </div>
                    {error && <Callout tone="danger">{error}</Callout>}
                    {where === "web" && (
                        <p className="text-xs text-ink-3 tabular-nums">
                            Il reste {budgetLeft.toLocaleString("fr-FR")} recherches web sur le plafond de cette recherche. Au-delà, la colonne attend que vous l&apos;augmentiez.
                        </p>
                    )}
                </div>
            </div>
            <ModalFooter>
                <Button variant="ghost" onClick={onClose} disabled={trying}>
                    Annuler
                </Button>
                {selectedCount > 0 && (
                    <Button variant="secondary" disabled={!draft || trying} onClick={() => draft && onRun({ ...draft, id: column?.id ?? draft.id }, "selection")}>
                        Lancer sur la sélection ({selectedCount}, {cost(selectedCount)})
                    </Button>
                )}
                <Button disabled={!draft || trying} onClick={() => draft && onRun({ ...draft, id: column?.id ?? draft.id }, "shown")}>
                    <Play className="size-4" /> Lancer sur les {shownCount.toLocaleString("fr-FR")} affichées
                </Button>
            </ModalFooter>
        </Modal>
    );
}
