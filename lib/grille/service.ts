// ============================================
// GRILLE SERVICE — reads and moves a mission's grille versions (rules in ./rules).
//
// Every move runs in one transaction. Two partial unique indexes (migration
// 20261214100000_grille) back the rules: one open version (DRAFT or PROPOSED)
// and one ACCEPTED version per mission. Two people acting at once therefore
// cannot both win; the loser gets « la grille a changé entre-temps ».
// ============================================

import { Prisma, type GrilleStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AuthError, NotFoundError, ValidationError } from "@/lib/api-utils";
import {
    draftFrom,
    nextStatus,
    nextVersionNumber,
    normalizeDraft,
    readinessIssues,
    refuseAction,
    type CriterionKind,
    type GrilleAction,
    type GrilleDraftInput,
    type GrilleStatusValue,
} from "./rules";
import { notifyGrilleMove } from "./notify";

const WITH_CRITERIA = {
    criteria: { orderBy: [{ kind: "asc" }, { position: "asc" }] },
    createdBy: { select: { id: true, name: true } },
} satisfies Prisma.GrilleInclude;

type GrilleRow = Prisma.GrilleGetPayload<{ include: typeof WITH_CRITERIA }>;

export type GrilleView = {
    id: string;
    version: number;
    status: GrilleStatusValue;
    target: unknown;
    changeNote: string | null;
    criteria: Array<{ id: string; kind: CriterionKind; position: number; label: string; guidance: string | null }>;
    createdBy: { id: string; name: string | null } | null;
    proposedAt: string | null;
    acceptedAt: string | null;
    acceptedByName: string | null;
    changesRequestedAt: string | null;
    changesRequestedComment: string | null;
    supersededAt: string | null;
    updatedAt: string;
    /** Only for an open version: what is missing before it can be proposed. */
    issues?: string[];
};

function iso(d: Date | null): string | null {
    return d ? d.toISOString() : null;
}

function toView(g: GrilleRow): GrilleView {
    const view: GrilleView = {
        id: g.id,
        version: g.version,
        status: g.status,
        target: g.target,
        changeNote: g.changeNote,
        criteria: g.criteria.map((c) => ({ id: c.id, kind: c.kind, position: c.position, label: c.label, guidance: c.guidance })),
        createdBy: g.createdBy,
        proposedAt: iso(g.proposedAt),
        acceptedAt: iso(g.acceptedAt),
        acceptedByName: g.acceptedByName,
        changesRequestedAt: iso(g.changesRequestedAt),
        changesRequestedComment: g.changesRequestedComment,
        supersededAt: iso(g.supersededAt),
        updatedAt: g.updatedAt.toISOString(),
    };
    if (g.status === "DRAFT" || g.status === "PROPOSED") {
        view.issues = readinessIssues(normalizeDraft({ target: g.target as GrilleDraftInput["target"], criteria: g.criteria, changeNote: g.changeNote }));
    }
    return view;
}

export type GrilleState = {
    /** The accepted version: the one calls are judged on from now. */
    current: GrilleView | null;
    /** The version being written (DRAFT) or waiting for the client (PROPOSED). */
    open: GrilleView | null;
    /** Older versions, newest first. */
    history: GrilleView[];
};

/**
 * What a role sees. A client sees the accepted version, a proposed one, and the history,
 * never a draft still being written. An SDR sees only the version in force.
 */
export async function getGrilleState(missionId: string, role: string): Promise<GrilleState> {
    const rows = await prisma.grille.findMany({ where: { missionId }, include: WITH_CRITERIA, orderBy: { version: "desc" } });
    const current = rows.find((r) => r.status === "ACCEPTED") ?? null;
    let open = rows.find((r) => r.status === "DRAFT" || r.status === "PROPOSED") ?? null;
    let history = rows.filter((r) => r.status === "SUPERSEDED");
    if (role === "CLIENT" && open?.status === "DRAFT") open = null;
    if (role !== "MANAGER" && role !== "CLIENT") {
        open = null;
        history = [];
    }
    return { current: current && toView(current), open: open && toView(open), history: history.map(toView) };
}

function isUniqueViolation(e: unknown): boolean {
    return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

async function guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
        return await fn();
    } catch (e) {
        if (isUniqueViolation(e)) throw new ValidationError("La grille a changé entre-temps. Rechargez la page.");
        throw e;
    }
}

function refuse(action: GrilleAction, status: GrilleStatus | null, role: string) {
    const why = refuseAction(action, status, role);
    if (!why) return;
    // A wrong role is a permission problem; a wrong state is a request the screen can explain.
    if (refuseAction(action, ACTION_FROM[action], role)) throw new AuthError(why, 403);
    throw new ValidationError(why);
}

const ACTION_FROM: Record<GrilleAction, GrilleStatusValue> = {
    edit: "DRAFT",
    propose: "DRAFT",
    withdraw: "PROPOSED",
    requestChanges: "PROPOSED",
    accept: "PROPOSED",
};

async function assertMission(missionId: string) {
    const m = await prisma.mission.findUnique({ where: { id: missionId }, select: { id: true } });
    if (!m) throw new NotFoundError("Mission introuvable");
}

/**
 * Writes the open draft (a chef de mission). With no open version, starts version n+1,
 * from the accepted version when there is one and the input leaves criteria empty.
 */
export async function saveDraft(missionId: string, user: { id: string; role: string }, input: GrilleDraftInput): Promise<GrilleView> {
    await assertMission(missionId);
    return guarded(() =>
        prisma.$transaction(async (tx) => {
            const versions = await tx.grille.findMany({ where: { missionId }, include: { criteria: true }, orderBy: { version: "desc" } });
            const open = versions.find((v) => v.status === "DRAFT" || v.status === "PROPOSED") ?? null;
            if (open) refuse("edit", open.status, user.role);
            else if (user.role !== "MANAGER") refuse("edit", "DRAFT", user.role);

            let source = input;
            const accepted = versions.find((v) => v.status === "ACCEPTED");
            if (!open && accepted && !(input.criteria?.length)) source = { ...draftFrom(accepted), changeNote: input.changeNote ?? null };
            const draft = normalizeDraft(source);
            // The client's last request for changes stays on the version: the chef de mission
            // keeps reading it while rewriting, and the history keeps what was asked.
            const data = {
                target: draft.target as Prisma.InputJsonValue,
                changeNote: draft.changeNote,
            };

            let id: string;
            if (open) {
                await tx.grilleCriterion.deleteMany({ where: { grilleId: open.id } });
                await tx.grille.update({ where: { id: open.id }, data });
                id = open.id;
            } else {
                const created = await tx.grille.create({
                    data: { ...data, missionId, version: nextVersionNumber(versions), status: "DRAFT", createdById: user.id },
                    select: { id: true },
                });
                id = created.id;
            }
            if (draft.criteria.length) {
                await tx.grilleCriterion.createMany({ data: draft.criteria.map((c) => ({ ...c, grilleId: id })) });
            }
            return toView(await tx.grille.findUniqueOrThrow({ where: { id }, include: WITH_CRITERIA }));
        }),
    );
}

/**
 * Moves the open version: propose / withdraw (chef de mission), accept / requestChanges
 * (a user of the mission's client: the route checks the client, this checks the role).
 * Accepting supersedes the previous accepted version in the same transaction.
 */
export async function moveGrille(
    missionId: string,
    action: Exclude<GrilleAction, "edit">,
    user: { id: string; role: string; name: string | null },
    comment?: string | null,
): Promise<GrilleView> {
    await assertMission(missionId);
    const moved = await guarded(() =>
        prisma.$transaction(async (tx) => {
            const open = await tx.grille.findFirst({
                where: { missionId, status: { in: ["DRAFT", "PROPOSED"] } },
                include: WITH_CRITERIA,
            });
            refuse(action, open?.status ?? null, user.role);
            if (!open) throw new ValidationError("Aucune version de la grille n'est en cours.");
            const now = new Date();

            if (action === "propose") {
                const issues = toView(open).issues ?? [];
                if (issues.length) throw new ValidationError(issues.join(" "));
            }
            const text = (comment ?? "").trim().slice(0, 4000);
            if (action === "requestChanges" && !text) throw new ValidationError("Dites ce qui doit changer dans la grille.");

            if (action === "accept") {
                // Superseding first: the « one accepted per mission » index would refuse the reverse order.
                await tx.grille.updateMany({ where: { missionId, status: "ACCEPTED" }, data: { status: "SUPERSEDED", supersededAt: now } });
            }

            const data: Prisma.GrilleUpdateInput = { status: nextStatus(action) };
            if (action === "propose") data.proposedAt = now;
            if (action === "withdraw") data.proposedAt = null;
            if (action === "requestChanges") Object.assign(data, { proposedAt: null, changesRequestedAt: now, changesRequestedComment: text });
            if (action === "accept") Object.assign(data, { acceptedAt: now, acceptedBy: { connect: { id: user.id } }, acceptedByName: user.name ?? null });

            return toView(await tx.grille.update({ where: { id: open.id }, data, include: WITH_CRITERIA }));
        }),
    );
    // After the commit: the client is told of a proposal, the chef de mission of the answer.
    await notifyGrilleMove(missionId, action, { version: moved.version, createdById: moved.createdBy?.id ?? null }, user, moved.changesRequestedComment);
    return moved;
}
