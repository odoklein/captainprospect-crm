"use client";

import { useState, type ReactNode, type Ref } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Download } from "@/components/icons";
import { Button, ConfirmModal, useToast } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import type { ListReach } from "@/lib/lists/stock";
import { cn } from "@/lib/utils";
import { isCallable, ListReadinessNote } from "../ListReadinessNote";
import { api } from "./api";
import { FOCUS, TEXT_ACTION } from "./parts";
import { downloadRejected, type ReviewResult } from "./ReviewStep";
import { num, plural } from "./source";
import type { ImportOutcome, RunState } from "./useImportRun";

const CARD = cn(BOARD_CARD, "mx-auto w-full max-w-[640px]");

/** Step 3: writing, interrupted or done. */
export function RunStep({
    state,
    result,
    fileName,
    isNewList,
    headingRef,
    onResume,
    onRestart,
}: {
    state: Exclude<RunState, { phase: "idle" }>;
    result: ReviewResult;
    fileName: string;
    /** The list was made by this import (new or replacing another): it can be undone. */
    isNewList: boolean;
    headingRef: Ref<HTMLHeadingElement>;
    onResume: () => void;
    onRestart: () => void;
}) {
    return (
        <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-10">
            {state.phase === "done" ? (
                <Done outcome={state.outcome} result={result} fileName={fileName} isNewList={isNewList} headingRef={headingRef} onRestart={onRestart} />
            ) : (
                <Running state={state} headingRef={headingRef} isNewList={isNewList} onResume={onResume} onRestart={onRestart} />
            )}
        </div>
    );
}

function Running({
    state,
    headingRef,
    isNewList,
    onResume,
    onRestart,
}: {
    state: Extract<RunState, { phase: "running" | "stopped" }>;
    headingRef: Ref<HTMLHeadingElement>;
    isNewList: boolean;
    onResume: () => void;
    onRestart: () => void;
}) {
    const stopped = state.phase === "stopped";
    const percent = state.total > 0 ? Math.round((state.processed / state.total) * 100) : 0;
    return (
        <section className={cn(CARD, "p-5 sm:p-6")}>
            <h2 ref={headingRef} tabIndex={-1} className="text-[18px] font-semibold tracking-[-0.015em] text-ink outline-none">
                {stopped ? "L'import s'est arrêté" : "Import en cours"}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
                {stopped ? "Les lignes déjà envoyées sont dans la liste. Reprendre continue avec les suivantes, sans doublon." : "Gardez cette page ouverte jusqu'à la fin."}
            </p>
            <div
                role="progressbar"
                aria-label="Lignes importées"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-valuetext={`${num(state.processed)} lignes sur ${num(state.total)}`}
                className="mt-5 h-2 overflow-hidden rounded-full bg-surface-3"
            >
                <span
                    className={cn(
                        "block h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none",
                        stopped ? "bg-warning" : "bg-primary",
                        // Nothing written yet: a first sliver shows the work has begun.
                        !stopped && state.processed === 0 && "animate-pulse motion-reduce:animate-none",
                    )}
                    style={{ width: `${Math.max(3, percent)}%` }}
                />
            </div>
            <p className="mt-2 text-[13px] tabular-nums text-ink-3">
                {num(state.processed)} sur {plural(state.total, "ligne")}
            </p>
            <div role="alert">
                {stopped && (
                    <p className="mt-4 flex items-start gap-2 rounded-panel bg-warning-soft px-4 py-3 text-[13px] leading-relaxed text-warning-ink">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {state.error}
                    </p>
                )}
            </div>
            {stopped && (
                <div className="mt-5 flex flex-wrap items-center gap-2">
                    <Button onClick={onResume}>Reprendre l&apos;import</Button>
                    {isNewList ? (
                        <UndoImport listId={state.listId} replacedListId={state.replacedListId} onUndone={onRestart} />
                    ) : (
                        <Link href={`/manager/lists/${state.listId}`} className={LINK_BUTTON}>
                            Voir la liste
                        </Link>
                    )}
                </div>
            )}
        </section>
    );
}

const LINK_BUTTON = cn(
    "inline-flex h-10 items-center justify-center rounded-control px-4 text-sm font-semibold text-ink-2 transition-colors duration-150 hover:bg-surface-3 hover:text-ink",
    FOCUS,
);

function Done({
    outcome,
    result,
    fileName,
    isNewList,
    headingRef,
    onRestart,
}: {
    outcome: ImportOutcome;
    result: ReviewResult;
    fileName: string;
    isNewList: boolean;
    headingRef: Ref<HTMLHeadingElement>;
    onRestart: () => void;
}) {
    const list = useQuery({
        queryKey: ["import-done", outcome.listId],
        queryFn: () => api<{ name: string; reach: ListReach }>(`/api/lists/${outcome.listId}`),
        staleTime: Infinity,
    });
    const toCall = list.data?.reach.toCall;
    const [activated, setActivated] = useState(false);
    const readiness = outcome.readiness && (activated ? { ...outcome.readiness, listActive: true } : outcome.readiness);
    const skipped = outcome.companiesSkipped;
    const rejected = result.plan.rejected.length;

    const facts: [string, number, ReactNode?][] = [
        ["Sociétés ajoutées", outcome.companiesCreated],
        ["Contacts ajoutés", outcome.contactsCreated],
        ["Fiches complétées", outcome.companiesUpdated + outcome.contactsUpdated],
        ["Appels repris", outcome.actionsCreated],
        ["Sociétés déjà connues, laissées de côté", skipped],
        ["Sociétés avec un rendez-vous déjà pris", outcome.companiesSkippedBooked],
        ["Marqués « ne plus contacter »", outcome.excluded],
        [
            "Lignes sans nom de société",
            rejected,
            <button key="dl" type="button" onClick={() => downloadRejected(result.table, result.plan, fileName)} className={TEXT_ACTION}>
                <Download className="size-3.5" aria-hidden /> Télécharger
            </button>,
        ],
    ];

    return (
        <section className={CARD}>
            <div className="p-5 sm:p-6">
                <span className="inline-flex size-9 items-center justify-center rounded-[10px] bg-success-soft text-success-ink">
                    <Check className="size-5" strokeWidth={2.5} aria-hidden />
                </span>
                <h2 ref={headingRef} tabIndex={-1} className="mt-4 text-balance text-[24px] font-semibold leading-8 tracking-[-0.02em] text-ink outline-none">
                    {toCall === undefined ? "Import terminé" : toCall === 0 ? "Import terminé, personne à appeler" : `${plural(toCall, "prospect prêt", "prospects prêts")} à appeler`}
                </h2>
                <p className="mt-1 text-[13px] text-ink-3">{list.data ? `Dans la liste « ${list.data.name} »` : " "}</p>

                {toCall === 0 && (
                    <Note>Aucun prospect non traité de cette liste n&apos;a de numéro de téléphone. Complétez les numéros dans le fichier, puis importez-le dans cette même liste.</Note>
                )}
                {readiness && (toCall !== 0 || !isCallable(readiness)) && (
                    <ListReadinessNote listId={outcome.listId} readiness={readiness} onActivated={() => setActivated(true)} className="mt-4" />
                )}
                {outcome.exclusionsFailed && (
                    <Note>
                        La vérification « ne plus contacter » n&apos;a pas abouti : des personnes à ne plus appeler peuvent être dans la liste. Prévenez le support avant de lancer les appels.
                    </Note>
                )}

                <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Link
                        href={`/manager/lists/${outcome.listId}`}
                        className={cn(
                            "inline-flex h-10 items-center justify-center rounded-control bg-primary px-4 text-sm font-semibold text-primary-fg transition-[background-color,transform] duration-150 hover:bg-primary-hover active:scale-[0.96]",
                            FOCUS,
                        )}
                    >
                        Voir la liste
                    </Link>
                    <Button variant="secondary" onClick={onRestart}>
                        Importer un autre fichier
                    </Button>
                </div>
            </div>

            <dl className="border-t border-line-subtle px-5 py-2 sm:px-6">
                {facts
                    .filter(([, n]) => n > 0)
                    .map(([label, n, action]) => (
                        <div key={label} className="flex min-h-10 items-center justify-between gap-4 border-b border-line-subtle py-2 last:border-b-0">
                            <dt className="text-[13px] text-ink-2">{label}</dt>
                            <dd className="flex shrink-0 items-center gap-4 text-[13px] font-medium tabular-nums text-ink">
                                {action}
                                {num(n)}
                            </dd>
                        </div>
                    ))}
            </dl>

            {isNewList && (
                <div className="border-t border-line-subtle px-5 py-3 sm:px-6">
                    <UndoImport listId={outcome.listId} replacedListId={outcome.replacedListId} onUndone={onRestart} />
                </div>
            )}
        </section>
    );
}

function Note({ children }: { children: ReactNode }) {
    return (
        <div className="mt-4 flex items-start gap-2 rounded-panel bg-warning-soft px-4 py-3 text-[13px] leading-relaxed text-warning-ink">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="min-w-0">{children}</div>
        </div>
    );
}

function UndoImport({ listId, replacedListId, onUndone }: { listId: string; replacedListId: string | null; onUndone: () => void }) {
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const { success, error } = useToast();
    const queries = useQueryClient();

    const undo = async () => {
        setBusy(true);
        try {
            // The old list comes back first: if something fails, nothing is lost.
            if (replacedListId) await api(`/api/lists/${replacedListId}`, { method: "PATCH", json: { isArchived: false, isActive: true } });
            await api(`/api/lists/${listId}`, { method: "DELETE" });
            void queries.invalidateQueries();
            success("Import annulé", replacedListId ? "L'ancienne liste est de nouveau active." : "La liste a été supprimée.");
            onUndone();
        } catch (e) {
            error("L'import n'a pas pu être annulé", e instanceof Error ? e.message : undefined);
            setBusy(false);
            setAsking(false);
        }
    };

    return (
        <>
            <Button variant="ghost" size="sm" onClick={() => setAsking(true)} className="-ml-3.5 hover:bg-danger-soft hover:text-danger-ink">
                Annuler cet import
            </Button>
            <ConfirmModal
                isOpen={asking}
                onClose={() => !busy && setAsking(false)}
                onConfirm={undo}
                isLoading={busy}
                variant="danger"
                title="Annuler cet import ?"
                message={
                    replacedListId
                        ? "La nouvelle liste est supprimée, avec les appels passés dedans depuis l'import. L'ancienne redevient active."
                        : "La liste est supprimée avec ses prospects, et les appels passés dedans depuis l'import."
                }
                confirmText="Supprimer la liste"
                cancelText="Garder l'import"
            />
        </>
    );
}
