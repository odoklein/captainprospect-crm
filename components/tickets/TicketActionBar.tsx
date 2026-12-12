"use client";

import { useState } from "react";
import { CheckCircle2, Hand, RotateCcw } from "@/components/icons";
import { cn } from "@/lib/utils";
import { Button, Modal, ModalFooter, useToast } from "@/components/ui";
import { USER_ROLE_LABELS, formatTicketRef } from "@/lib/tickets/constants";
import type { TicketListItem, TicketReleaseCheck } from "./types";

type ActionTicket = Pick<TicketListItem, "id" | "number" | "title" | "status" | "validation" | "assignee"> & {
    releaseChecks?: TicketReleaseCheck[];
};

interface TicketActionBarProps {
    ticket: ActionTicket;
    currentUserId: string;
    isManager: boolean;
    onRefresh: () => void | Promise<void>;
    /** Opens the full triage dialog (priority, assignee, refusal). Manager only. */
    onTriage?: () => void;
    /** Table rows: the one next step only, no secondary button. */
    compact?: boolean;
    className?: string;
}

/**
 * The next step of a ticket, as one button: accept a request, take a ticket
 * nobody owns, finish it, or reopen it.
 *
 * Finishing is one person's call. The roles left untested are shown before
 * closing and written to the thread, but they never block.
 */
export function TicketActionBar({
    ticket,
    currentUserId,
    isManager,
    onRefresh,
    onTriage,
    compact = false,
    className,
}: TicketActionBarProps) {
    const toast = useToast();
    const [busy, setBusy] = useState<null | "accept" | "take" | "finish" | "reopen">(null);
    const [isFinishOpen, setIsFinishOpen] = useState(false);
    const [note, setNote] = useState("");

    const isMine = ticket.assignee?.id === currentUserId;
    const isPending = ticket.validation === "PENDING";
    const isRejected = ticket.validation === "REJECTED";
    const isDone = ticket.status === "COMPLETED";
    const canMove = isManager || isMine;
    const canTake = !ticket.assignee && !isDone && !isRejected && (!isPending || isManager);
    const untested = (ticket.releaseChecks ?? []).filter((check) => !check.checked);

    const call = async (
        kind: NonNullable<typeof busy>,
        url: string,
        method: "POST" | "PATCH",
        body: unknown,
        done: string,
    ) => {
        setBusy(kind);
        try {
            const response = await fetch(url, {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body ?? {}),
            });
            const result = await response.json().catch(() => null);
            if (!response.ok || !result?.success) throw new Error(result?.error || "Action impossible");
            toast.success(done);
            setIsFinishOpen(false);
            setNote("");
            await onRefresh();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Erreur serveur");
        } finally {
            setBusy(null);
        }
    };

    const accept = () => call("accept", `/api/tickets/${ticket.id}/validate`, "POST", { decision: "ACCEPTED" }, "Demande acceptée");
    const take = () => call("take", `/api/tickets/${ticket.id}/take`, "POST", {}, "Ticket pris : il est à votre nom");
    const finish = () =>
        call("finish", `/api/tickets/${ticket.id}/status`, "PATCH", { status: "COMPLETED", comment: note.trim() || null }, "Ticket terminé");
    const reopen = () => call("reopen", `/api/tickets/${ticket.id}/status`, "PATCH", { status: "IN_PROGRESS" }, "Ticket rouvert");

    const buttons: React.ReactNode[] = [];

    if (isRejected) {
        // A refused request is closed for good: nothing to do here.
    } else if (isDone) {
        if (canMove && !compact) {
            buttons.push(
                <Button key="reopen" size="sm" variant="secondary" onClick={reopen} isLoading={busy === "reopen"} disabled={!!busy}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Rouvrir
                </Button>,
            );
        }
    } else {
        if (isPending && isManager) {
            buttons.push(
                <Button key="accept" size="sm" onClick={accept} isLoading={busy === "accept"} disabled={!!busy}>
                    Accepter
                </Button>,
            );
            if (onTriage && !compact) {
                buttons.push(
                    <Button key="triage" size="sm" variant="secondary" onClick={onTriage} disabled={!!busy}>
                        Trier ou refuser
                    </Button>,
                );
            }
        }
        if (canTake && !(isPending && compact)) {
            buttons.push(
                <Button key="take" size="sm" variant="secondary" onClick={take} isLoading={busy === "take"} disabled={!!busy}>
                    <Hand className="h-3.5 w-3.5" />
                    Je prends
                </Button>,
            );
        }
        if (canMove && !(isPending && compact)) {
            buttons.push(
                <Button key="finish" size="sm" variant="success" onClick={() => setIsFinishOpen(true)} disabled={!!busy}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Terminer
                </Button>,
            );
        }
    }

    if (buttons.length === 0) return null;

    return (
        // Rows open the drawer on click: nothing in here may reach the row.
        <div className={cn("flex flex-wrap items-center gap-2", className)} onClick={(event) => event.stopPropagation()}>
            {buttons}

            <Modal
                isOpen={isFinishOpen}
                onClose={() => (busy ? undefined : setIsFinishOpen(false))}
                title={`Terminer ${formatTicketRef(ticket.number)}`}
                description={ticket.title}
                size="sm"
            >
                <div className="space-y-4">
                    <div>
                        <label htmlFor={`finish-note-${ticket.id}`} className="mb-1.5 block text-sm font-medium text-slate-700">
                            Mot de clôture <span className="font-normal text-slate-400">(facultatif)</span>
                        </label>
                        <textarea
                            id={`finish-note-${ticket.id}`}
                            value={note}
                            onChange={(event) => setNote(event.target.value)}
                            rows={3}
                            maxLength={2000}
                            placeholder="Ce qui a été fait. Le demandeur le lit dans la discussion."
                            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                            autoFocus
                        />
                    </div>
                    {untested.length > 0 && (
                        <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs leading-5 text-slate-600">
                            Non testé : {untested.map((check) => USER_ROLE_LABELS[check.role]).join(", ")}. Le ticket se
                            termine quand même, la discussion le note.
                        </p>
                    )}
                </div>
                <ModalFooter>
                    <Button variant="secondary" onClick={() => setIsFinishOpen(false)} disabled={!!busy}>
                        Annuler
                    </Button>
                    <Button variant="success" onClick={finish} isLoading={busy === "finish"}>
                        Terminer le ticket
                    </Button>
                </ModalFooter>
            </Modal>
        </div>
    );
}

export default TicketActionBar;
