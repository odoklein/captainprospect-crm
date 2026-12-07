/**
 * Who may see, edit or delete a Task — pure, no database (npm run test:tasks).
 *
 * Since the unified task list, a Task may have no project (personal / inbox
 * task). The rules, from widest to narrowest:
 *   - CLIENT users never touch internal tasks;
 *   - a MANAGER sees and changes everything;
 *   - the creator and the assignee see, edit and delete their task;
 *   - the project owner and project admins also delete; any project member edits;
 *   - a session to-do addressed to a role (audienceRole) is editable by that
 *     role — but only a person above deletes it. For an SDR, only when the
 *     to-do's client is one of their missions' clients;
 *   - ALWAYS is what a session to-do gets when nobody chose a role: it goes to
 *     managers and developers, never to the people who call.
 */

export type TaskAudienceRole = "SDR" | "MANAGER" | "DEV" | "ALWAYS";

export interface TaskAccessUser {
    id: string;
    role: string;
    /** Clients of the user's missions; loaded for SDRs only (withTaskClients, lib/tasks/access-user.ts). */
    clientIds?: string[];
}

export interface TaskAccessTarget {
    createdById: string;
    assigneeId: string | null;
    clientId?: string | null;
    audienceRole?: TaskAudienceRole | null;
    project: {
        ownerId: string;
        members: { userId: string; role: string }[];
    } | null;
}

/** UserRole values each audienceRole reaches. */
const AUDIENCE_ROLES: Record<TaskAudienceRole, string[]> = {
    ALWAYS: ["MANAGER", "DEVELOPER"],
    SDR: ["SDR", "BOOKER"],
    MANAGER: ["MANAGER"],
    DEV: ["DEVELOPER"],
};

/** The audienceRole values a user with this role belongs to. */
export function audienceRolesFor(userRole: string): TaskAudienceRole[] {
    return (Object.keys(AUDIENCE_ROLES) as TaskAudienceRole[]).filter((a) => AUDIENCE_ROLES[a].includes(userRole));
}

/** An SDR works for the clients of their missions; a booker works across all of them. */
export function isAudienceLimitedToOwnClients(userRole: string): boolean {
    return userRole === "SDR";
}

function isPersonallyLinked(user: TaskAccessUser, task: TaskAccessTarget): boolean {
    return task.createdById === user.id || task.assigneeId === user.id;
}

function isProjectAdmin(user: TaskAccessUser, task: TaskAccessTarget): boolean {
    if (!task.project) return false;
    return (
        task.project.ownerId === user.id ||
        task.project.members.some((m) => m.userId === user.id && ["owner", "admin"].includes(m.role))
    );
}

function isProjectMember(user: TaskAccessUser, task: TaskAccessTarget): boolean {
    if (!task.project) return false;
    return task.project.ownerId === user.id || task.project.members.some((m) => m.userId === user.id);
}

function isInAudience(user: TaskAccessUser, task: TaskAccessTarget): boolean {
    if (!task.audienceRole || !audienceRolesFor(user.role).includes(task.audienceRole)) return false;
    if (!isAudienceLimitedToOwnClients(user.role)) return true;
    return !!task.clientId && (user.clientIds ?? []).includes(task.clientId);
}

export function canEditTask(user: TaskAccessUser, task: TaskAccessTarget): boolean {
    if (user.role === "CLIENT") return false;
    if (user.role === "MANAGER") return true;
    return isPersonallyLinked(user, task) || isProjectMember(user, task) || isInAudience(user, task);
}

/** Reading follows editing: nobody sees a task they could not tick. */
export const canViewTask = canEditTask;

export function canDeleteTask(user: TaskAccessUser, task: TaskAccessTarget): boolean {
    if (user.role === "CLIENT") return false;
    if (user.role === "MANAGER") return true;
    return isPersonallyLinked(user, task) || isProjectAdmin(user, task);
}

/** Prisma `include` that loads exactly what the checks above read. */
export const TASK_ACCESS_INCLUDE = {
    project: { select: { ownerId: true, members: { select: { userId: true, role: true } } } },
} as const;
