"use client";

// Espace client: the grille of one mission. Read the proposed version, accept it
// (after a confirmation that says meetings will be judged on it) or ask for
// changes with a comment; read the version in force and the history.
// The API lets the client in while the mission's portal is still in launch.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, ClipboardCheck, MessageSquare } from "@/components/icons";
import { Badge, Button, Checkbox, EmptyState, Modal, ModalFooter, Skeleton, Textarea, useToast } from "@/components/ui";
import { contentOf, formatMoment } from "@/lib/grille/view";
import { cn } from "@/lib/utils";
import { CLIENT_GRILLES_PREFIX, fetchGrille, grilleKey, moveGrille, type GrilleView } from "./api";
import { GrilleContentView } from "./GrilleContentView";
import { GrilleDiffList } from "./GrilleDiffList";
import { acceptedLine, GrilleHistory } from "./GrilleHistory";

const COMMENT_MAX = 4000;

export function GrilleClientPanel({ missionId, missionName, className }: { missionId: string; missionName: string; className?: string }) {
    const queryClient = useQueryClient();
    const { success, error: showError } = useToast();
    const [dialog, setDialog] = useState<null | "accept" | "changes">(null);
    const [agreed, setAgreed] = useState(false);
    const [comment, setComment] = useState("");

    const query = useQuery({
        queryKey: grilleKey(missionId),
        queryFn: ({ signal }) => fetchGrille(missionId, signal),
    });

    const close = () => {
        setDialog(null);
        setAgreed(false);
    };

    const answer = useMutation({
        mutationFn: (args: { kind: "accept" } | { kind: "request-changes"; comment: string }) =>
            moveGrille(missionId, args.kind, args.kind === "request-changes" ? args.comment : undefined),
        onSuccess: (view, args) => {
            close();
            setComment("");
            void queryClient.invalidateQueries({ queryKey: grilleKey(missionId) });
            void queryClient.invalidateQueries({ queryKey: CLIENT_GRILLES_PREFIX });
            if (args.kind === "accept") success(`Version ${view.version} acceptée`, "Elle est en vigueur. Les RDV sont jugés sur elle à partir de maintenant.");
            else success("Demande envoyée", "Votre cheffe ou chef de mission revient vers vous avec une nouvelle proposition.");
        },
        onError: (err: Error) => {
            close();
            void queryClient.invalidateQueries({ queryKey: grilleKey(missionId) });
            showError("Action refusée", err.message);
        },
    });

    if (query.isPending) {
        return (
            <div className={cn("space-y-4", className)} aria-busy="true" aria-label="Chargement de la grille">
                <Skeleton className="h-24 w-full rounded-card" />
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

    const { current, open, history } = query.data;
    const proposed = open?.status === "PROPOSED" ? open : null;
    const accepted = [current, ...history].filter((v): v is GrilleView => Boolean(v));
    const base = current ? contentOf(current) : null;

    return (
        <div className={cn("space-y-6", className)}>
            {proposed && (
                <section className="rounded-card border border-primary-200 bg-surface shadow-edge" aria-labelledby="grille-proposed-title">
                    <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line-subtle px-6 py-5">
                        <div className="min-w-0 flex-1">
                            <h2 id="grille-proposed-title" className="flex flex-wrap items-center gap-2 text-[17px] font-semibold text-ink">
                                Version {proposed.version} à lire
                                <Badge variant="primary" size="sm">Votre accord est attendu</Badge>
                            </h2>
                            <p className="mt-0.5 text-[13px] text-ink-3">
                                Proposée le {formatMoment(proposed.proposedAt)}
                                {proposed.createdBy?.name ? ` par ${proposed.createdBy.name}` : ""}.
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button variant="secondary" leftIcon={<MessageSquare className="size-4" aria-hidden />} onClick={() => setDialog("changes")}>
                                Demander des changements
                            </Button>
                            <Button variant="primary" leftIcon={<Check className="size-4" aria-hidden />} onClick={() => setDialog("accept")}>
                                Accepter cette version
                            </Button>
                        </div>
                    </header>
                    <div className="space-y-6 px-6 py-6">
                        {proposed.changeNote && (
                            <div>
                                <p className="text-[13px] font-semibold text-ink-2">Note de votre cheffe ou chef de mission</p>
                                <p className="mt-1 whitespace-pre-line text-[14px] text-ink-2">{proposed.changeNote}</p>
                            </div>
                        )}
                        {current && (
                            <div>
                                <p className="text-[13px] font-semibold text-ink-2">Ce qui change</p>
                                <GrilleDiffList className="mt-1" before={base} after={contentOf(proposed)} beforeLabel={`la version ${current.version}, en vigueur`} />
                            </div>
                        )}
                        <GrilleContentView content={contentOf(proposed)} />
                    </div>
                </section>
            )}

            {current && !proposed && (
                <section className="rounded-card border border-transparent bg-surface shadow-edge" aria-labelledby="grille-current-title">
                    <header className="border-b border-line-subtle px-6 py-5">
                        <h2 id="grille-current-title" className="flex flex-wrap items-center gap-2 text-[17px] font-semibold text-ink">
                            Version {current.version}
                            <Badge variant="success" size="sm">En vigueur</Badge>
                        </h2>
                        <p className="mt-0.5 text-[13px] text-ink-3">{acceptedLine(current)}. Chaque RDV est jugé sur la version en vigueur le jour de l&apos;appel.</p>
                    </header>
                    <div className="px-6 py-6">
                        <GrilleContentView content={contentOf(current)} />
                    </div>
                </section>
            )}

            {current && proposed && (
                <p className="text-[14px] text-ink-2">
                    <span className="font-semibold text-ink">Version en vigueur : {current.version}.</span> {acceptedLine(current)}. Elle reste celle des RDV tant que la version {proposed.version} n&apos;est pas acceptée.
                </p>
            )}

            {!current && !proposed && (
                <EmptyState
                    icon={ClipboardCheck}
                    title="La grille est en préparation"
                    description="Votre cheffe ou chef de mission la rédige avec vous. Vous serez prévenu ici dès qu'une version sera prête à lire."
                />
            )}

            <GrilleHistory versions={accepted} />

            <Modal isOpen={dialog === "accept"} onClose={close} title={`Accepter la version ${proposed?.version ?? ""}`} size="md">
                <div className="space-y-3 text-[14px] leading-relaxed text-ink-2">
                    <p>
                        À partir de votre accord, chaque RDV pris pour <span className="font-semibold text-ink">{missionName}</span> sera jugé sur cette version. Un RDV qui ne remplit pas
                        l&apos;un des critères obligatoires est hors cible.
                    </p>
                    {current && <p>Les appels passés avant votre accord restent jugés sur la version {current.version}.</p>}
                    <p>Votre nom et la date de l&apos;accord sont enregistrés avec la version. Toute modification ultérieure fera l&apos;objet d&apos;une nouvelle version, soumise à votre accord.</p>
                    <Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)} label={`J'ai lu la version ${proposed?.version ?? ""} de la grille et je l'accepte.`} />
                </div>
                <ModalFooter>
                    <Button variant="ghost" onClick={close} disabled={answer.isPending}>
                        Annuler
                    </Button>
                    <Button variant="primary" disabled={!agreed} isLoading={answer.isPending} onClick={() => answer.mutate({ kind: "accept" })}>
                        Accepter la version {proposed?.version}
                    </Button>
                </ModalFooter>
            </Modal>

            <Modal isOpen={dialog === "changes"} onClose={close} title="Demander des changements" description="La version revient à votre cheffe ou chef de mission, qui vous en proposera une nouvelle." size="md">
                <Textarea
                    label="Ce qui doit changer"
                    required
                    rows={5}
                    maxLength={COMMENT_MAX}
                    showCount
                    placeholder="Ex. Ajouter les entreprises de 20 à 50 salariés ; retirer le critère sur le budget."
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                />
                <ModalFooter>
                    <Button variant="ghost" onClick={close} disabled={answer.isPending}>
                        Annuler
                    </Button>
                    <Button variant="primary" disabled={!comment.trim()} isLoading={answer.isPending} onClick={() => answer.mutate({ kind: "request-changes", comment: comment.trim() })}>
                        Envoyer la demande
                    </Button>
                </ModalFooter>
            </Modal>
        </div>
    );
}

