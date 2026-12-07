import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audienceRolesFor, isAudienceLimitedToOwnClients, type TaskAccessUser } from "./access";

/** Clients of the missions an SDR is assigned to, finished and archived missions left out. */
const ownClientWhere = (userId: string) => ({
    missions: {
        some: {
            status: { notIn: ["COMPLETED", "ARCHIVED"] },
            sdrAssignments: { some: { sdrId: userId } },
        },
    },
}) satisfies Prisma.ClientWhereInput;

/** The session user, with what the checks in lib/tasks/access.ts need to know about them. */
export async function withTaskClients(user: { id: string; role: string }): Promise<TaskAccessUser> {
    if (!isAudienceLimitedToOwnClients(user.role)) return { id: user.id, role: user.role };
    const clients = await prisma.client.findMany({ where: ownClientWhere(user.id), select: { id: true } });
    return { id: user.id, role: user.role, clientIds: clients.map((c) => c.id) };
}

/** Same rule as isInAudience (lib/tasks/access.ts), as a filter. */
export function audienceWhere(user: { id: string; role: string }): Prisma.TaskWhereInput {
    return {
        audienceRole: { in: audienceRolesFor(user.role) },
        ...(isAudienceLimitedToOwnClients(user.role) ? { client: ownClientWhere(user.id) } : {}),
    };
}
