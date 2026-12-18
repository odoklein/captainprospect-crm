// ============================================
// GRILLE NOTIFICATIONS — in-app notifications after a move (words in ./notice).
//
// « The mission's chefs de mission »: the engine has no manager per mission, so
// it is the author of the version when that person is an active manager, else
// every active manager (the same fallback as notifyAllManagers).
// Never throws: a move that succeeded stays a success.
// ============================================

import { prisma } from "@/lib/prisma";
import { createClientPortalNotification, createNotification, notifyAllManagers } from "@/lib/notifications";
import type { GrilleAction } from "./rules";
import { grilleNotice } from "./notice";

export async function notifyGrilleMove(
    missionId: string,
    action: Exclude<GrilleAction, "edit">,
    version: { version: number; createdById: string | null },
    actor: { name: string | null },
    comment?: string | null,
): Promise<void> {
    try {
        const mission = await prisma.mission.findUnique({ where: { id: missionId }, select: { name: true, clientId: true } });
        if (!mission) return;
        const notice = grilleNotice(action, { missionId, missionName: mission.name, version: version.version, actorName: actor.name, comment });
        if (!notice) return;
        const { audience, ...params } = notice;

        if (audience === "client") {
            await createClientPortalNotification(mission.clientId, params);
            return;
        }
        const author = version.createdById
            ? await prisma.user.findFirst({ where: { id: version.createdById, role: "MANAGER", isActive: true }, select: { id: true } })
            : null;
        if (author) await createNotification({ ...params, userId: author.id });
        else await notifyAllManagers(params);
    } catch (error) {
        console.error("[notifyGrilleMove] Failed:", error);
    }
}
