// ============================================
// GRILLE NOTICES (pure) — who is told about a move, and in which words.
//   propose          → the client's users: a version waits for their reading
//   accept           → the mission's chefs de mission: the version is in force
//   requestChanges   → the mission's chefs de mission, with the client's comment
//   withdraw         → nobody (the client had not answered yet)
// lib/grille/notify.ts finds the people and writes the notifications.
// ============================================

import type { GrilleAction } from "./rules";

export type GrilleNotice = {
    audience: "client" | "managers";
    title: string;
    message: string;
    type: "info" | "success" | "warning";
    link: string;
};

export function clientGrillePath(missionId: string): string {
    return `/client/portal/grille?mission=${encodeURIComponent(missionId)}`;
}

export function managerGrillePath(missionId: string): string {
    return `/manager/missions/${encodeURIComponent(missionId)}?tab=grille`;
}

const COMMENT_PREVIEW = 160;

export function grilleNotice(
    action: Exclude<GrilleAction, "edit">,
    ctx: { missionId: string; missionName: string; version: number; actorName: string | null; comment?: string | null },
): GrilleNotice | null {
    const who = ctx.actorName?.trim() || "Le client";
    switch (action) {
        case "propose":
            return {
                audience: "client",
                title: `Grille à lire : ${ctx.missionName}`,
                message: `La version ${ctx.version} de la grille vous est proposée. Une fois acceptée, c'est sur elle que les RDV seront jugés.`,
                type: "info",
                link: clientGrillePath(ctx.missionId),
            };
        case "accept":
            return {
                audience: "managers",
                title: `Grille acceptée : ${ctx.missionName}`,
                message: `${who} a accepté la version ${ctx.version}. Elle est en vigueur.`,
                type: "success",
                link: managerGrillePath(ctx.missionId),
            };
        case "requestChanges": {
            const comment = (ctx.comment ?? "").trim();
            const preview = comment.length > COMMENT_PREVIEW ? `${comment.slice(0, COMMENT_PREVIEW - 1)}…` : comment;
            return {
                audience: "managers",
                title: `Changements demandés : ${ctx.missionName}`,
                message: `${who} demande des changements à la version ${ctx.version}${preview ? ` : « ${preview} »` : "."}`,
                type: "warning",
                link: managerGrillePath(ctx.missionId),
            };
        }
        default:
            return null;
    }
}
