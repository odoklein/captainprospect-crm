// ============================================
// GRILLE ENFORCEMENT — « pas de mission sans grille signée », shared by every write path.
//
//   grilleForCall(missionId, at)    the version that judges a call made at `at`, or null
//   assertGrilleSigned(missionId)   throws ValidationError when the instance requires a
//                                   signed grille (license feature unsignedMissions off)
//                                   and the mission has none in force
//
// Used by mission activation (app/api/missions/…) and by meeting booking
// (app/api/actions/…, which stores the version on Action.grilleId).
// ============================================

import { prisma } from "@/lib/prisma";
import { ValidationError } from "@/lib/api-utils";
import { hasFeature } from "@/lib/license/server";
import { versionInForce } from "./rules";

export const NO_SIGNED_GRILLE = "La grille de cette mission n'est pas encore acceptée par le client : aucun appel ne peut démarrer.";

/** The grille version a call made at `at` is judged on. Null when none was accepted by then. */
export async function grilleForCall(missionId: string, at: Date = new Date()): Promise<{ id: string; version: number } | null> {
    const versions = await prisma.grille.findMany({
        where: { missionId, status: { in: ["ACCEPTED", "SUPERSEDED"] }, acceptedAt: { lte: at } },
        select: { id: true, version: true, status: true, acceptedAt: true },
    });
    const v = versionInForce(versions, at);
    return v ? { id: v.id, version: v.version } : null;
}

/** Whether this instance refuses missions without a signed grille. Agency instances do not. */
export async function signedGrilleRequired(): Promise<boolean> {
    return !(await hasFeature("unsignedMissions"));
}

/** Throws when a signed grille is required and none is in force; returns the version otherwise (or null when not required). */
export async function assertGrilleSigned(missionId: string, at: Date = new Date()) {
    const grille = await grilleForCall(missionId, at);
    if (!grille && (await signedGrilleRequired())) throw new ValidationError(NO_SIGNED_GRILLE);
    return grille;
}
