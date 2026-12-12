"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, LifeBuoy, Paperclip, Plus, Send } from "@/components/icons";
import { cn } from "@/lib/utils";
import { Button, Drawer, Input, Select, EmptyState, LoadError, useToast } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { TicketAttachmentsField, useTicketAttachments } from "@/components/tickets/TicketAttachmentsField";
import { TICKET_CATEGORY_LABELS, formatTicketRef } from "@/lib/tickets/constants";
import { TicketStatusBadge } from "@/components/tickets/TicketBadges";
import type { TicketCategory, TicketStatus, TicketValidation } from "@prisma/client";

interface RequestItem {
    id: string;
    number: number;
    title: string;
    description?: string | null;
    category: TicketCategory;
    validation: TicketValidation;
    rejectionReason: string | null;
    createdAt: string;
    updatedAt?: string;
    completedAt?: string | null;
    status: TicketStatus;
    assignee: { name: string } | null;
    _count: { attachments: number; comments?: number };
}

const CATEGORY_OPTIONS = Object.entries(TICKET_CATEGORY_LABELS).map(([value, label]) => ({ value, label }));

const VALIDATION_LABELS: Record<TicketValidation, { label: string; className: string }> = {
    PENDING: { label: "En attente de validation", className: "bg-warning-soft text-warning-ink" },
    ACCEPTED: { label: "Acceptée", className: "bg-success-soft text-success-ink" },
    REJECTED: { label: "Refusée", className: "bg-danger-soft text-danger-ink" },
    NOT_REQUIRED: { label: "Demande", className: "bg-surface-3 text-ink-2" },
};

const CARD = "rounded-card border border-transparent bg-surface shadow-edge";

const STEPS = ["Envoyée", "Acceptée", "En cours", "Terminée"] as const;

/** How far a request has gone: 1 sent, 2 accepted, 3 being worked on, 4 done. */
function stepOf(req: { validation: TicketValidation; status: TicketStatus }): number {
    if (req.status === "COMPLETED") return 4;
    if (req.validation === "PENDING" || req.validation === "REJECTED") return 1;
    return req.status === "NEW" || req.status === "TODO" ? 2 : 3;
}

/** The four steps of a request, so the requester sees where it stands without asking. */
function RequestSteps({ req, className }: { req: { validation: TicketValidation; status: TicketStatus }; className?: string }) {
    const reached = stepOf(req);
    return (
        <ol className={cn("grid grid-cols-4 gap-2", className)} aria-label={`Avancement : ${STEPS[reached - 1]}`}>
            {STEPS.map((label, index) => {
                const done = index < reached;
                return (
                    <li key={label} aria-current={index === reached - 1 ? "step" : undefined}>
                        <span className={cn("block h-1.5 rounded-full", done ? "bg-primary" : "bg-surface-3")} />
                        <span className={cn("mt-1.5 block text-[12px]", done ? "font-medium text-ink" : "text-ink-4")}>{label}</span>
                    </li>
                );
            })}
        </ol>
    );
}

function formatDay(iso: string): string {
    return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
}

/**
 * Support Technique, sales-team side: file a request and follow it. The board
 * itself stays out of reach: a requester only ever sees what they sent.
 * `?ticket=<id>` (from a notification) opens that request.
 */
export default function SupportTechniquePage() {
    // useSearchParams needs a Suspense boundary.
    return (
        <Suspense fallback={null}>
            <SupportTechniqueView />
        </Suspense>
    );
}

function SupportTechniqueView() {
    const toast = useToast();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const ticketParam = searchParams.get("ticket");

    const [requests, setRequests] = useState<RequestItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [openId, setOpenId] = useState<string | null>(null);
    const handledTicket = useRef<string | null>(null);

    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [category, setCategory] = useState<string>("BUG");
    const attachments = useTicketAttachments();

    const fetchRequests = useCallback(async () => {
        setLoadFailed(false);
        try {
            const response = await fetch("/api/tickets/requests");
            const result = await response.json().catch(() => null);
            if (!response.ok || !result?.success) throw new Error(result?.error || "requests");
            setRequests(result.data);
        } catch {
            setLoadFailed(true);
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchRequests();
    }, [fetchRequests]);

    // A notification link (?ticket=…) opens that request and brings it into view.
    useEffect(() => {
        if (!ticketParam || isLoading || handledTicket.current === ticketParam) return;
        handledTicket.current = ticketParam;
        if (requests.some((r) => r.id === ticketParam)) {
            setOpenId(ticketParam);
            requestAnimationFrame(() => document.getElementById(`request-${ticketParam}`)?.scrollIntoView({ block: "center" }));
        } else if (!loadFailed) {
            toast.info("Demande introuvable", "Elle n'est plus dans vos demandes. Voici la liste à jour.");
        }
    }, [ticketParam, isLoading, loadFailed, requests, toast]);

    const closeDetail = () => {
        setOpenId(null);
        if (ticketParam) {
            const next = new URLSearchParams(searchParams.toString());
            next.delete("ticket");
            const qs = next.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        }
    };

    const closeForm = () => {
        if (isSaving) return;
        setIsFormOpen(false);
    };

    const submit = async () => {
        if (title.trim().length < 3) {
            toast.error("Titre trop court", "Donnez un titre de 3 caractères au moins.");
            return;
        }
        if (description.trim().length < 10) {
            toast.error("Description trop courte", "Décrivez le problème en quelques mots (10 caractères au moins).");
            return;
        }

        setIsSaving(true);
        try {
            const response = await fetch("/api/tickets/requests", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    title: title.trim(),
                    description: description.trim(),
                    category,
                }),
            });
            const result = await response.json().catch(() => null);
            if (!response.ok || !result?.success) throw new Error(result?.error || "Demande non envoyée");

            // The request exists from here on: a failed screenshot must not
            // make the user resubmit (and duplicate) it.
            const { failed } = await attachments.uploadAll(result.data.id);
            if (failed > 0) {
                toast.warning(
                    "Demande envoyée sans toutes les captures",
                    `${failed} capture${failed > 1 ? "s n'ont" : " n'a"} pas pu être jointe${failed > 1 ? "s" : ""}. Envoyez-${failed > 1 ? "les" : "la"} à votre manager depuis Équipe en citant ${formatTicketRef(result.data.number)}.`,
                );
            } else {
                toast.success("Demande envoyée", "Vous serez prévenu dès qu'elle est acceptée, puis terminée.");
            }

            setTitle("");
            setDescription("");
            setCategory("BUG");
            attachments.clear();
            setIsFormOpen(false);
            await fetchRequests();
        } catch (error) {
            toast.error(
                "Demande non envoyée",
                error instanceof Error && error.message !== "Demande non envoyée"
                    ? error.message
                    : "Vérifiez votre connexion, puis renvoyez-la. Votre texte est conservé.",
            );
        } finally {
            setIsSaving(false);
        }
    };

    const open = requests.find((r) => r.id === openId) ?? null;

    return (
        <div className="mx-auto w-full max-w-4xl space-y-6 p-5 sm:p-8">
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.02em] text-ink">Support technique</h1>
                    <p className="mt-1 max-w-[60ch] text-[14px] text-ink-3">
                        Signalez un bug ou demandez une amélioration. Vous suivez ici chaque demande, de
                        l&apos;envoi à la clôture.
                    </p>
                </div>
                <Button onClick={() => setIsFormOpen(true)} className="active:scale-[0.96]">
                    <Plus className="h-4 w-4" absoluteStrokeWidth aria-hidden /> Nouvelle demande
                </Button>
            </header>

            <Drawer
                isOpen={isFormOpen}
                onClose={closeForm}
                title="Nouvelle demande"
                description="Elle est validée, puis traitée. Vous êtes prévenu à chaque étape."
                size="md"
                // A typed description is easy to lose to a stray click outside.
                closeOnOverlay={false}
                footer={
                    <div className="flex justify-end gap-2">
                        <Button variant="secondary" onClick={closeForm} disabled={isSaving}>
                            Annuler
                        </Button>
                        <Button onClick={submit} isLoading={isSaving}>
                            <Send className="h-4 w-4" absoluteStrokeWidth aria-hidden /> Envoyer
                        </Button>
                    </div>
                }
            >
                <div className="space-y-5">
                    <Input
                        label="Titre"
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        placeholder="Ex : Le filtre de la liste ne conserve pas la sélection"
                    />
                    <Select label="Catégorie" options={CATEGORY_OPTIONS} value={category} onChange={setCategory} />
                    <div>
                        <label htmlFor="support-description" className="mb-1.5 block text-[14px] font-medium text-ink-2">
                            Description
                        </label>
                        <textarea
                            id="support-description"
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            rows={6}
                            placeholder="Ce que vous faisiez, ce qui s'est passé, ce que vous attendiez…"
                            className="w-full rounded-control border border-line bg-surface px-4 py-2.5 text-[14px] text-ink placeholder:text-ink-4 focus:border-primary-400 focus:outline-none focus:ring-4 focus:ring-primary-500/12"
                        />
                    </div>
                    <TicketAttachmentsField controller={attachments} active={isFormOpen} disabled={isSaving} />
                </div>
            </Drawer>

            {/* Detail of one request: opened from the list or from a notification. */}
            <Drawer
                isOpen={!!open}
                onClose={closeDetail}
                title={open ? `${formatTicketRef(open.number)} ${open.title}` : "Demande"}
                size="md"
            >
                {open && (
                    <div className="space-y-5 text-[14px]">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-semibold", VALIDATION_LABELS[open.validation].className)}>
                                {VALIDATION_LABELS[open.validation].label}
                            </span>
                            {open.validation === "ACCEPTED" && <TicketStatusBadge status={open.status} />}
                        </div>
                        {open.validation !== "REJECTED" && <RequestSteps req={open} />}
                        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                            <dt className="text-ink-3">Catégorie</dt>
                            <dd className="text-ink">{TICKET_CATEGORY_LABELS[open.category]}</dd>
                            <dt className="text-ink-3">Envoyée le</dt>
                            <dd className="text-ink">{formatDay(open.createdAt)}</dd>
                            {open.validation === "ACCEPTED" && (
                                <>
                                    <dt className="text-ink-3">Suivi</dt>
                                    <dd className="text-ink">{open.assignee?.name ? `Pris en charge par ${open.assignee.name}` : "En attente d'attribution"}</dd>
                                </>
                            )}
                            {open.completedAt && (
                                <>
                                    <dt className="text-ink-3">Terminée le</dt>
                                    <dd className="text-ink">{formatDay(open.completedAt)}</dd>
                                </>
                            )}
                            {open.updatedAt && (
                                <>
                                    <dt className="text-ink-3">Mise à jour le</dt>
                                    <dd className="text-ink">{formatDay(open.updatedAt)}</dd>
                                </>
                            )}
                            {open._count.attachments > 0 && (
                                <>
                                    <dt className="text-ink-3">Captures</dt>
                                    <dd className="tabular-nums text-ink">{open._count.attachments}</dd>
                                </>
                            )}
                        </dl>
                        {open.validation === "REJECTED" && (
                            <p className="rounded-panel bg-danger-soft px-3 py-2 text-[13px] text-danger-ink">
                                Motif du refus : {open.rejectionReason?.trim() || "aucun motif précisé"}
                            </p>
                        )}
                        {open.description && (
                            <section aria-labelledby="request-description">
                                <h3 id="request-description" className="mb-1 text-[13px] font-semibold text-ink-2">
                                    Votre description
                                </h3>
                                <p className="whitespace-pre-line rounded-panel bg-surface-2 px-3 py-2 text-[14px] text-ink">{open.description}</p>
                            </section>
                        )}
                    </div>
                )}
            </Drawer>

            {isLoading ? (
                <div className="space-y-2" role="status" aria-label="Chargement de vos demandes">
                    {[0, 1, 2].map((i) => (
                        <div key={i} className={cn(CARD, "h-[76px] animate-pulse motion-reduce:animate-none")} />
                    ))}
                </div>
            ) : loadFailed ? (
                <LoadError what="vos demandes" onRetry={() => void fetchRequests()} />
            ) : requests.length === 0 ? (
                <EmptyState
                    icon={LifeBuoy}
                    title="Aucune demande"
                    description="Un bug, une idée d'amélioration ? Envoyez votre première demande."
                    action={
                        <Button onClick={() => setIsFormOpen(true)}>
                            <Plus className="h-4 w-4" absoluteStrokeWidth aria-hidden /> Nouvelle demande
                        </Button>
                    }
                />
            ) : (
                <ul className="space-y-3">
                    {requests.map((req) => {
                        const badge = VALIDATION_LABELS[req.validation];
                        const highlighted = req.id === ticketParam;
                        return (
                            <li
                                key={req.id}
                                id={`request-${req.id}`}
                                className={cn(CARD, "scroll-mt-24 p-5", highlighted && "ring-2 ring-primary-400")}
                            >
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-[12px] text-ink-3">{formatTicketRef(req.number)}</span>
                                    <button
                                        type="button"
                                        onClick={() => setOpenId(req.id)}
                                        className={cn("inline-flex min-w-0 items-center gap-1 rounded-[6px] text-left text-[14px] font-semibold text-ink hover:underline underline-offset-2", FOCUS_RING)}
                                    >
                                        <span className="truncate">{req.title}</span>
                                        <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" absoluteStrokeWidth aria-hidden />
                                    </button>
                                    <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-[12px] font-semibold", badge.className)}>{badge.label}</span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
                                    <span>
                                        {TICKET_CATEGORY_LABELS[req.category]}, le {formatDay(req.createdAt)}
                                    </span>
                                    {req._count.attachments > 0 && (
                                        <span className="inline-flex items-center gap-1">
                                            <Paperclip className="h-3 w-3" absoluteStrokeWidth aria-hidden />
                                            {req._count.attachments} capture{req._count.attachments > 1 ? "s" : ""}
                                        </span>
                                    )}
                                    {/* Once accepted, the request is real work: show where it
                                        stands so the requester doesn't have to ask. */}
                                    {req.validation === "ACCEPTED" && (
                                        <>
                                            <TicketStatusBadge status={req.status} />
                                            <span>
                                                {req.assignee?.name ? `Pris en charge par ${req.assignee.name}` : "En attente d'attribution"}
                                            </span>
                                        </>
                                    )}
                                </div>
                                {req.validation !== "REJECTED" && <RequestSteps req={req} className="mt-4 max-w-md" />}
                                {req.validation === "REJECTED" && req.rejectionReason && (
                                    <p className="mt-2 rounded-panel bg-danger-soft px-3 py-2 text-[12px] text-danger-ink">
                                        Motif du refus : {req.rejectionReason}
                                    </p>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
