"use client";

// What the sas decided on one of the SDR's own meetings: the issue, the reason,
// the excerpt, the advice, « J'ai complété » on a « à compléter » within its
// working day, and « Demander une seconde écoute » while the window is open. Only the SDR's own meetings reach here (GET /api/sdr/sas); no
// reviewer, no other SDR, no ranking.

import { useState } from "react";
import { Check, Headphones, Lightbulb, RotateCcw } from "@/components/icons";
import { Button, Textarea } from "@/components/ui";
import { cn } from "@/lib/utils";
import { CHECK_LABELS, COMPLETION_NOTE_MAX, type CriterionCheck, type SasVerdictValue } from "@/lib/sas/rules";
import type { SasSdrOutcomes } from "@/lib/sas/service";
import { useCompleteSasMeeting, useRequestSasAppeal, useSdrSasOutcomes } from "./hooks";
import { formatClock, formatDateTime } from "./format";
import { VerdictChip } from "./SasReviewPanel";

type Outcome = SasSdrOutcomes["outcomes"][number];

const CHIP = "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium";
const CHECK_TONE: Record<CriterionCheck, string> = {
    MET: "border-success-line bg-success-soft text-success-ink",
    MISSING: "border-warning-line bg-warning-soft text-warning-ink",
    CONTRADICTED: "border-danger-line bg-danger-soft text-danger-ink",
};

/** The sas outcome of one meeting, from the SDR's list (shared cache, one request for the page). */
export function useSdrSasOutcome(actionId: string): { outcome: Outcome | null; sasRequired: boolean } {
    const { data } = useSdrSasOutcomes();
    return { outcome: data?.outcomes.find((o) => o.actionId === actionId) ?? null, sasRequired: data?.sasRequired === true };
}

/** Short chip for a meeting card. Nothing on agency instances, nor before the sas has data. */
export function SdrSasChip({ actionId, pending }: { actionId: string; pending: boolean }) {
    const { outcome, sasRequired } = useSdrSasOutcome(actionId);
    if (!sasRequired) return null;
    if (!outcome) {
        return pending ? <span className={cn(CHIP, "border-line bg-surface-2 text-ink-2")}>En attente d&apos;écoute</span> : null;
    }
    return <VerdictChip verdict={outcome.verdict as SasVerdictValue} />;
}

export function SdrSasOutcome({ actionId, pending }: { actionId: string; pending: boolean }) {
    const { outcome, sasRequired } = useSdrSasOutcome(actionId);
    if (!sasRequired) return null;
    if (!outcome) {
        if (!pending) return null;
        return (
            <div className="rounded-panel border border-line bg-surface p-4 text-[13px] text-ink-2">
                <p className="flex items-center gap-2 font-semibold text-ink">
                    <Headphones className="size-4" aria-hidden /> En attente d&apos;écoute au sas
                </p>
                <p className="mt-1 text-[12px] text-ink-3">
                    Un chef de mission écoute l&apos;appel et décide sous un jour ouvré, toujours avant la date du RDV.
                </p>
            </div>
        );
    }
    return <OutcomeCard outcome={outcome} />;
}

function OutcomeCard({ outcome }: { outcome: Outcome }) {
    const verdict = outcome.verdict as SasVerdictValue;
    return (
        <div className="space-y-3 rounded-panel border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                    <Headphones className="size-4" aria-hidden />
                    {outcome.round === 2 ? "Sas, seconde écoute" : "Sas"}
                    <span className="font-normal text-ink-3">· {formatDateTime(outcome.decidedAt)}</span>
                </p>
                <VerdictChip verdict={verdict} />
            </div>

            {outcome.reasonLabel && <p className="text-[13px] text-ink-2">Motif : {outcome.reasonLabel}</p>}

            {verdict !== "VALIDATED" && outcome.criteria.length > 0 && (
                <ul className="space-y-1">
                    {outcome.criteria.map((c, i) => (
                        <li key={i} className="flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
                            <span className={cn(CHIP, CHECK_TONE[c.check as CriterionCheck])}>{CHECK_LABELS[c.check as CriterionCheck]}</span>
                            <span>{c.label}</span>
                            {typeof c.atSecond === "number" && <span className="text-ink-3">à {formatClock(c.atSecond)}</span>}
                            {c.note && <span className="text-ink-3">— {c.note}</span>}
                        </li>
                    ))}
                </ul>
            )}

            {outcome.excerpt && (
                <blockquote className="border-l-2 border-line pl-3 text-[12px] italic text-ink-2">
                    {outcome.excerpt}
                    {typeof outcome.excerptAt === "number" && <span className="not-italic text-ink-3"> (à {formatClock(outcome.excerptAt)})</span>}
                </blockquote>
            )}

            {outcome.advice && (
                <p className="flex gap-2 rounded-control bg-surface-2 p-3 text-[12px] text-ink-2">
                    <Lightbulb className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    <span>{outcome.advice}</span>
                </p>
            )}

            {verdict === "TO_COMPLETE" && (
                outcome.completedAt ? (
                    <p className="rounded-control bg-surface-2 px-3 py-2 text-[12px] text-ink-2">
                        Complété le {formatDateTime(outcome.completedAt)}
                        {outcome.completionNote ? ` : « ${outcome.completionNote} »` : ""}. Le RDV est de retour au sas.
                    </p>
                ) : outcome.canComplete ? (
                    <CompleteForm actionId={outcome.actionId} due={outcome.toCompleteDue} />
                ) : (
                    <p className="text-[12px] text-ink-3">Le jour ouvré pour compléter est passé : le RDV est de retour au sas.</p>
                )
            )}

            {outcome.history.length > 0 && (
                <div className="border-t border-line pt-2">
                    <p className="text-[12px] font-medium text-ink-2">Décisions précédentes</p>
                    <ul className="mt-1 space-y-0.5 text-[12px] text-ink-3">
                        {outcome.history.map((h) => (
                            <li key={`${h.round}-${h.attempt}`}>
                                {formatDateTime(h.decidedAt)} · {h.round === 2 ? "seconde écoute" : "première écoute"} · {h.verdictLabel.toLowerCase()}
                                {h.reasonLabel ? ` (${h.reasonLabel})` : ""}
                                {h.completedAt ? ` · complété le ${formatDateTime(h.completedAt)}` : ""}
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {outcome.appeal ? (
                <p className="text-[12px] text-ink-3">
                    Seconde écoute demandée le {formatDateTime(outcome.appeal.requestedAt)}
                    {outcome.appeal.decidedAt
                        ? `, faite le ${formatDateTime(outcome.appeal.decidedAt)}. Cette décision est définitive.`
                        : `, faite par une autre personne avant le ${formatDateTime(outcome.appeal.due)}.`}
                </p>
            ) : outcome.canAppeal ? (
                <AppealForm actionId={outcome.actionId} deadline={outcome.appealDeadline} />
            ) : verdict === "NOT_VALIDATED" && outcome.appealDeadline ? (
                <p className="text-[12px] text-ink-3">Le délai pour demander une seconde écoute est passé ({formatDateTime(outcome.appealDeadline)}).</p>
            ) : null}
        </div>
    );
}

function CompleteForm({ actionId, due }: { actionId: string; due: string | null }) {
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState("");
    const complete = useCompleteSasMeeting();
    if (!open) {
        return (
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] text-warning-ink">
                    {due ? `Complétez par un court rappel avant le ${formatDateTime(due)} ; ensuite le RDV revient au sas.` : "Complétez par un court rappel."}
                </p>
                <Button size="sm" className="gap-1.5" onClick={() => setOpen(true)}>
                    <Check className="size-3.5" aria-hidden /> J&apos;ai complété
                </Button>
            </div>
        );
    }
    return (
        <div className="space-y-2">
            <Textarea
                label="Ce que le rappel a confirmé"
                rows={2}
                maxLength={COMPLETION_NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex. : le directeur financier signe, il sera présent au RDV"
            />
            <p className="text-[12px] text-ink-3">Le RDV repasse en tête du sas ; le chef de mission lit votre note avant de décider.</p>
            {complete.error && (
                <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-[12px] text-danger-ink">
                    {complete.error instanceof Error ? complete.error.message : "La demande n'a pas abouti."}
                </p>
            )}
            <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={complete.isPending}>
                    Annuler
                </Button>
                <Button size="sm" isLoading={complete.isPending} disabled={!note.trim() || complete.isPending} onClick={() => complete.mutate({ actionId, note })}>
                    Renvoyer au sas
                </Button>
            </div>
        </div>
    );
}

function AppealForm({ actionId, deadline }: { actionId: string; deadline: string | null }) {
    const [open, setOpen] = useState(false);
    const [comment, setComment] = useState("");
    const appeal = useRequestSasAppeal();
    if (!open) {
        return (
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] text-ink-3">{deadline ? `Possible jusqu'au ${formatDateTime(deadline)}.` : ""}</p>
                <Button variant="secondary" size="sm" className="gap-1.5" onClick={() => setOpen(true)}>
                    <RotateCcw className="size-3.5" aria-hidden /> Demander une seconde écoute
                </Button>
            </div>
        );
    }
    return (
        <div className="space-y-2">
            <Textarea
                label="Pourquoi une seconde écoute ? (facultatif)"
                rows={3}
                maxLength={1000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Le passage à réécouter, ce qui vous semble avoir été mal entendu"
            />
            <p className="text-[12px] text-ink-3">Une autre personne réécoute l&apos;appel sous deux jours ouvrés. Sa décision est définitive. Une seule demande par RDV.</p>
            {appeal.error && (
                <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-[12px] text-danger-ink">
                    {appeal.error instanceof Error ? appeal.error.message : "La demande n'a pas abouti."}
                </p>
            )}
            <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={appeal.isPending}>
                    Annuler
                </Button>
                <Button size="sm" isLoading={appeal.isPending} disabled={appeal.isPending} onClick={() => appeal.mutate({ actionId, comment })}>
                    Envoyer la demande
                </Button>
            </div>
        </div>
    );
}
