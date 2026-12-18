"use client";

// Chef de mission: the « Grille » of a mission. Writes the draft, proposes it,
// withdraws it, reads the client's answer, the version in force and the history.
// Self-contained (one missionId), so it can sit on its own page or in a tab.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ClipboardCheck, MessageSquare, PenLine, Undo2 } from "@/components/icons";
import { Badge, Button, Callout, ConfirmModal, EmptyState, Skeleton, useToast } from "@/components/ui";
import { contentOf, formatDay, formatMoment } from "@/lib/grille/view";
import { cn } from "@/lib/utils";
import { fetchGrille, grilleKey, moveGrille, saveGrilleDraft, type GrilleDraftBody, type GrilleStatePayload, type GrilleView } from "./api";
import { GrilleContentView } from "./GrilleContentView";
import { GrilleDiffList } from "./GrilleDiffList";
import { GrilleEditor } from "./GrilleEditor";
import { acceptedLine, GrilleHistory } from "./GrilleHistory";

export function GrilleManagerPanel({ missionId, className }: { missionId: string; className?: string }) {
    const queryClient = useQueryClient();
    const { success, error: showError } = useToast();
    const [blankDraft, setBlankDraft] = useState(false);
    const [confirm, setConfirm] = useState<null | { kind: "propose"; body: GrilleDraftBody; dirty: boolean } | { kind: "withdraw" }>(null);

    const query = useQuery({
        queryKey: grilleKey(missionId),
        queryFn: ({ signal }) => fetchGrille(missionId, signal),
    });
    const refresh = () => queryClient.invalidateQueries({ queryKey: grilleKey(missionId) });

    const save = useMutation({
        mutationFn: (body: GrilleDraftBody | { criteria: []; changeNote?: null }) => saveGrilleDraft(missionId, body),
        onSuccess: (view) => {
            queryClient.setQueryData<GrilleStatePayload>(grilleKey(missionId), (prev) => (prev ? { ...prev, open: view } : prev));
            setBlankDraft(false);
        },
    });

    const move = useMutation({
        mutationFn: async (args: { kind: "propose"; body: GrilleDraftBody; dirty: boolean } | { kind: "withdraw" }) => {
            if (args.kind === "propose" && args.dirty) await saveGrilleDraft(missionId, args.body);
            return moveGrille(missionId, args.kind);
        },
        onSuccess: (view, args) => {
            setConfirm(null);
            setBlankDraft(false);
            void refresh();
            if (args.kind === "propose") success("Grille proposée", `La version ${view.version} est chez le client. Il est prévenu dans son espace.`);
            else success("Proposition retirée", `La version ${view.version} est de nouveau un brouillon.`);
        },
        onError: (err: Error) => {
            setConfirm(null);
            void refresh();
            showError("Action refusée", err.message);
        },
    });

    const saveDraft = async (body: GrilleDraftBody): Promise<boolean> => {
        try {
            await save.mutateAsync(body);
            success("Brouillon enregistré", "Le client ne le voit pas tant qu'il n'est pas proposé.");
            return true;
        } catch (err) {
            showError("Brouillon non enregistré", (err as Error).message);
            return false;
        }
    };

    const startNextVersion = async () => {
        try {
            await save.mutateAsync({ criteria: [], changeNote: null });
        } catch (err) {
            showError("Nouvelle version impossible", (err as Error).message);
        }
    };

    if (query.isPending) {
        return (
            <div className={cn("space-y-4", className)} aria-busy="true" aria-label="Chargement de la grille">
                <Skeleton className="h-16 w-full rounded-card" />
                <Skeleton className="h-96 w-full rounded-card" />
            </div>
        );
    }
    if (query.isError) {
        return (
            <EmptyState
                icon={AlertTriangle}
                title="La grille n'a pas pu être chargée"
                description={query.error.message}
                action={<Button onClick={() => void query.refetch()}>Réessayer</Button>}
            />
        );
    }

    const { current, open, history, signedRequired } = query.data;
    const accepted = [current, ...history].filter((v): v is GrilleView => Boolean(v));
    const lastVersion = Math.max(0, ...accepted.map((v) => v.version), open?.version ?? 0);
    const base = current ? contentOf(current) : null;

    return (
        <div className={cn("space-y-6", className)}>
            <InForceStrip current={current} signedRequired={signedRequired} />

            {open?.status === "DRAFT" && (
                <>
                    {open.changesRequestedComment && (
                        <Callout tone="warning" icon={MessageSquare} title={`Le client demande des changements${open.changesRequestedAt ? ` (${formatMoment(open.changesRequestedAt)})` : ""}`}>
                            <p className="whitespace-pre-line">{open.changesRequestedComment}</p>
                        </Callout>
                    )}
                    <GrilleEditor
                        key={open.id}
                        version={open.version}
                        initial={contentOf(open)}
                        initialChangeNote={open.changeNote}
                        base={base}
                        baseVersion={current?.version ?? null}
                        saving={save.isPending}
                        proposing={move.isPending}
                        onSave={saveDraft}
                        onPropose={async (body, dirty) => setConfirm({ kind: "propose", body, dirty })}
                    />
                </>
            )}

            {!open && blankDraft && (
                <GrilleEditor
                    version={lastVersion + 1}
                    initial={null}
                    initialChangeNote={null}
                    base={base}
                    baseVersion={current?.version ?? null}
                    saving={save.isPending}
                    proposing={move.isPending}
                    onSave={saveDraft}
                    onPropose={async (body) => setConfirm({ kind: "propose", body, dirty: true })}
                    onDiscard={() => setBlankDraft(false)}
                />
            )}

            {open?.status === "PROPOSED" && (
                <section className="rounded-card border border-transparent bg-surface shadow-edge" aria-labelledby="grille-proposed-title">
                    <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line-subtle px-6 py-5">
                        <div className="min-w-0 flex-1">
                            <h3 id="grille-proposed-title" className="flex flex-wrap items-center gap-2 text-[16px] font-semibold text-ink">
                                Version {open.version}
                                <Badge variant="info" size="sm">Chez le client</Badge>
                            </h3>
                            <p className="mt-0.5 text-[13px] text-ink-3">
                                Proposée le {formatMoment(open.proposedAt)}. Elle ne peut plus être modifiée tant que le client n&apos;a pas répondu.
                            </p>
                        </div>
                        <Button variant="secondary" size="sm" leftIcon={<Undo2 className="size-3.5" aria-hidden />} onClick={() => setConfirm({ kind: "withdraw" })} disabled={move.isPending}>
                            Retirer la proposition
                        </Button>
                    </header>
                    <div className="space-y-6 px-6 py-6">
                        {open.changeNote && (
                            <div>
                                <p className="text-[13px] font-semibold text-ink-2">Votre note pour le client</p>
                                <p className="mt-1 whitespace-pre-line text-[14px] text-ink-2">{open.changeNote}</p>
                            </div>
                        )}
                        {open.changesRequestedComment && (
                            <div>
                                <p className="text-[13px] font-semibold text-ink-2">
                                    Dernière demande du client{open.changesRequestedAt ? `, le ${formatDay(open.changesRequestedAt)}` : ""}
                                </p>
                                <p className="mt-1 whitespace-pre-line text-[14px] text-ink-2">{open.changesRequestedComment}</p>
                            </div>
                        )}
                        <div>
                            <p className="text-[13px] font-semibold text-ink-2">Ce qui change</p>
                            <GrilleDiffList className="mt-1" before={base} after={contentOf(open)} beforeLabel={current ? `la version ${current.version}, en vigueur` : undefined} />
                        </div>
                        <GrilleContentView content={contentOf(open)} />
                    </div>
                </section>
            )}

            {!open && !blankDraft && current && (
                <section className="rounded-card border border-transparent bg-surface shadow-edge" aria-labelledby="grille-current-title">
                    <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line-subtle px-6 py-5">
                        <div className="min-w-0 flex-1">
                            <h3 id="grille-current-title" className="flex flex-wrap items-center gap-2 text-[16px] font-semibold text-ink">
                                Version {current.version}
                                <Badge variant="success" size="sm">En vigueur</Badge>
                            </h3>
                            <p className="mt-0.5 text-[13px] text-ink-3">{acceptedLine(current)}. Les RDV sont jugés sur cette version.</p>
                        </div>
                        <Button variant="secondary" size="sm" leftIcon={<PenLine className="size-3.5" aria-hidden />} isLoading={save.isPending} onClick={() => void startNextVersion()}>
                            Préparer la version {lastVersion + 1}
                        </Button>
                    </header>
                    <div className="px-6 py-6">
                        <GrilleContentView content={contentOf(current)} />
                    </div>
                </section>
            )}

            {!open && !blankDraft && !current && (
                <EmptyState
                    icon={ClipboardCheck}
                    title="Pas encore de grille pour cette mission"
                    description="La grille dit ce qu'est un bon RDV : la cible, de 3 à 6 critères obligatoires vérifiés à l'écoute, les critères souhaités et les motifs d'exclusion. Écrivez-la avec le client, puis proposez-la-lui."
                    action={<Button onClick={() => setBlankDraft(true)}>Écrire la grille</Button>}
                />
            )}

            <GrilleHistory versions={accepted} />

            <ConfirmModal
                isOpen={confirm?.kind === "propose"}
                onClose={() => setConfirm(null)}
                onConfirm={() => confirm && move.mutate(confirm)}
                title={`Proposer la version ${open?.version ?? lastVersion + 1} au client ?`}
                message="Les utilisateurs du client sont prévenus dans leur espace. Ils peuvent l'accepter ou demander des changements. Pour la modifier d'ici là, il faudra retirer la proposition."
                confirmText="Proposer au client"
                isLoading={move.isPending}
            />
            <ConfirmModal
                isOpen={confirm?.kind === "withdraw"}
                onClose={() => setConfirm(null)}
                onConfirm={() => move.mutate({ kind: "withdraw" })}
                title="Retirer la proposition ?"
                message="La version redevient un brouillon que vous pouvez modifier. Le client ne la voit plus."
                confirmText="Retirer"
                variant="warning"
                isLoading={move.isPending}
            />
        </div>
    );
}

function InForceStrip({ current, signedRequired }: { current: GrilleView | null; signedRequired: boolean }) {
    if (current) {
        return (
            <p className="text-[14px] text-ink-2">
                <span className="font-semibold text-ink">Version en vigueur : {current.version}.</span> {acceptedLine(current)}.
            </p>
        );
    }
    return signedRequired ? (
        <Callout tone="warning" title="Aucune version acceptée par le client">
            Tant qu&apos;une version n&apos;est pas acceptée, la mission ne peut pas être activée et aucun appel ne peut démarrer.
        </Callout>
    ) : (
        <p className="text-[14px] text-ink-3">Aucune version n&apos;est encore acceptée par le client.</p>
    );
}
