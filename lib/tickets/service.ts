import { Prisma, type TicketStatus, type TicketValidation, type UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ValidationError } from "@/lib/api-utils";
import { TICKET_STATUS_TRANSITIONS, TICKET_STATUS_LABELS } from "./constants";

type Tx = Prisma.TransactionClient;

/** Shape returned by the internal detail endpoints. */
export const TICKET_DETAIL_INCLUDE = {
    requester: { select: { id: true, name: true, email: true, role: true } },
    assignee: { select: { id: true, name: true, email: true, role: true } },
    client: { select: { id: true, name: true } },
    mission: { select: { id: true, name: true } },
    attachments: {
        where: { deletedAt: null },
        select: { id: true, originalName: true, mimeType: true, size: true, url: true, createdAt: true },
    },
    comments: {
        orderBy: { createdAt: "asc" },
        include: { user: { select: { id: true, name: true, role: true } } },
    },
    history: {
        orderBy: { createdAt: "asc" },
        include: { user: { select: { id: true, name: true, role: true } } },
    },
    releaseChecks: {
        include: { checkedBy: { select: { id: true, name: true } } },
    },
} satisfies Prisma.TicketInclude;

/** Shape returned by the internal list endpoint — no comment/history payload. */
export const TICKET_LIST_INCLUDE = {
    // `role` matters on the board now that the sales team files requests:
    // "who asked, and from which team" is the first triage signal.
    requester: { select: { id: true, name: true, role: true } },
    assignee: { select: { id: true, name: true, role: true } },
    client: { select: { id: true, name: true } },
    _count: { select: { comments: true, attachments: true } },
} satisfies Prisma.TicketInclude;

export function assertStatusTransition(from: TicketStatus, to: TicketStatus) {
    if (from === to) return;
    const allowed = TICKET_STATUS_TRANSITIONS[from] ?? [];
    if (!allowed.includes(to)) {
        throw new ValidationError(
            `Transition impossible : ${TICKET_STATUS_LABELS[from]} → ${TICKET_STATUS_LABELS[to]}`,
        );
    }
}

/**
 * Keeps one release-check row per affected role. Rows for roles that are no
 * longer affected are dropped; existing rows (and their sign-off) are kept.
 */
export async function syncReleaseChecks(tx: Tx, ticketId: string, affectedRoles: UserRole[]) {
    const existing = await tx.ticketReleaseCheck.findMany({
        where: { ticketId },
        select: { id: true, role: true },
    });

    const wanted = new Set(affectedRoles);
    const current = new Set(existing.map((row) => row.role));

    const toCreate = affectedRoles.filter((role) => !current.has(role));
    const toDelete = existing.filter((row) => !wanted.has(row.role)).map((row) => row.id);

    if (toCreate.length) {
        await tx.ticketReleaseCheck.createMany({
            data: toCreate.map((role) => ({ ticketId, role })),
            skipDuplicates: true,
        });
    }
    if (toDelete.length) {
        await tx.ticketReleaseCheck.deleteMany({ where: { id: { in: toDelete } } });
    }
}

/**
 * Roles of the checklist nobody ticked. The checklist is a record, not a gate:
 * closing never waits for it, but the roles left untested are written to the
 * history so the thread says what was skipped.
 */
export async function untestedRoles(tx: Tx, ticketId: string): Promise<UserRole[]> {
    const pending = await tx.ticketReleaseCheck.findMany({
        where: { ticketId, checked: false },
        select: { role: true },
        orderBy: { role: "asc" },
    });
    return pending.map((row) => row.role);
}

/**
 * History rows for one status move. Pure, so the rules are unit-tested:
 *  - working on a pending request accepts it (nobody finishes a request that
 *    is still "à valider");
 *  - finishing with untested roles says which ones.
 */
export function statusChangeEntries(
    ticket: { status: TicketStatus; validation: TicketValidation },
    to: TicketStatus,
    untested: UserRole[],
): { entries: HistoryEntry[]; accepts: boolean } {
    const accepts = ticket.validation === "PENDING" && to !== "NEW";
    const entries: HistoryEntry[] = [];
    if (accepts) entries.push({ field: "validation", fromValue: "PENDING", toValue: "ACCEPTED" });
    entries.push({ field: "status", fromValue: ticket.status, toValue: to });
    if (to === "COMPLETED" && untested.length) {
        entries.push({ field: "untestedRoles", fromValue: null, toValue: untested.join(",") });
    }
    return { entries, accepts };
}

/**
 * One status move, the same for the CRM and the Console: transition check,
 * update, history, optional comment. Call inside a transaction.
 */
export async function changeTicketStatus(
    tx: Tx,
    input: {
        ticket: { id: string; status: TicketStatus; validation: TicketValidation };
        to: TicketStatus;
        actorId: string;
        comment?: string | null;
    },
) {
    const { ticket, to, actorId } = input;
    assertStatusTransition(ticket.status, to);

    const untested = to === "COMPLETED" ? await untestedRoles(tx, ticket.id) : [];
    const { entries, accepts } = statusChangeEntries(ticket, to, untested);

    await tx.ticket.update({
        where: { id: ticket.id },
        data: {
            status: to,
            completedAt: to === "COMPLETED" ? new Date() : null,
            ...(accepts ? { validation: "ACCEPTED" as const, validatedAt: new Date(), validatedById: actorId } : {}),
        },
    });
    await recordHistory(tx, ticket.id, actorId, entries);

    const comment = input.comment?.trim();
    if (comment) {
        await tx.ticketComment.create({ data: { ticketId: ticket.id, userId: actorId, content: comment } });
    }
}

export interface HistoryEntry {
    field: string;
    fromValue: string | null;
    toValue: string | null;
}

export async function recordHistory(tx: Tx, ticketId: string, userId: string, entries: HistoryEntry[]) {
    if (!entries.length) return;
    await tx.ticketHistory.createMany({
        data: entries.map((entry) => ({ ticketId, userId, ...entry })),
    });
}

/** Builds history rows by diffing the fields a manager just edited. */
export function diffTicketFields(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    fields: string[],
): HistoryEntry[] {
    const entries: HistoryEntry[] = [];

    for (const field of fields) {
        if (!(field in after)) continue;
        const from = normalise(before[field]);
        const to = normalise(after[field]);
        if (from !== to) {
            entries.push({ field, fromValue: from, toValue: to });
        }
    }

    return entries;
}

function normalise(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return [...value].sort().join(",");
    return String(value);
}

/** Dashboard counters: urgent / blocked / active / overdue. */
export async function getTicketDashboardCounts() {
    const now = new Date();

    const [urgent, blocked, active, overdue, pendingValidation, unassigned] = await Promise.all([
        prisma.ticket.count({
            where: { priority: "URGENT", status: { not: "COMPLETED" }, validation: { not: "PENDING" } },
        }),
        prisma.ticket.count({ where: { status: "BLOCKED" } }),
        prisma.ticket.count({ where: { status: { in: ["TODO", "IN_PROGRESS", "TESTING"] } } }),
        prisma.ticket.count({
            where: { dueDate: { lt: now }, status: { not: "COMPLETED" }, validation: { not: "PENDING" } },
        }),
        // The two counters a manager can actually act on: requests waiting on a
        // ruling, and triaged work nobody owns. Without them the board reports
        // its own state but never asks anything of the person reading it.
        prisma.ticket.count({ where: { validation: "PENDING" } }),
        prisma.ticket.count({
            where: {
                assigneeId: null,
                status: { notIn: ["COMPLETED"] },
                // Same definition as the "Non assignés" tab: pending requests included.
                validation: { not: "REJECTED" },
            },
        }),
    ]);

    return { urgent, blocked, active, overdue, pendingValidation, unassigned };
}
