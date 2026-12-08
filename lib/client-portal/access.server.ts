import { prisma } from "@/lib/prisma";
import { AuthError } from "@/lib/api-utils";
import { clientMayExport } from "@/lib/client-portal-export";
import { portalVisibleMissionWhere } from "@/lib/portal-visibility";
import { NO_PORTAL_ACCESS, type PortalAccess } from "./access";

type Switch = "portalShowDatabase" | "portalShowCallHistory";

export async function getPortalAccess(clientId: string): Promise<PortalAccess> {
    const [client, email, campaign, portalAllowExport] = await Promise.all([
        prisma.client.findUnique({ where: { id: clientId }, select: { portalShowDatabase: true, portalShowCallHistory: true } }),
        prisma.email.findFirst({
            where: {
                direction: "OUTBOUND",
                status: { not: "DRAFT" },
                mission: { clientId, AND: [portalVisibleMissionWhere()] },
            },
            select: { id: true },
        }),
        prisma.reachInboxCampaignLink.findFirst({ where: { clientId }, select: { id: true } }),
        clientMayExport(clientId),
    ]);
    if (!client) return NO_PORTAL_ACCESS;
    return { ...client, portalAllowExport, hasEmails: Boolean(email || campaign) };
}

export async function portalSwitchIsOn(clientId: string, name: Switch): Promise<boolean> {
    const client = await prisma.client.findUnique({ where: { id: clientId }, select: { portalShowDatabase: true, portalShowCallHistory: true } });
    return client?.[name] === true;
}

/** 403 unless the manager opened this part of the portal to the client. */
export async function requirePortalSwitch(clientId: string, name: Switch): Promise<void> {
    if (!(await portalSwitchIsOn(clientId, name))) {
        throw new AuthError("Cette page n'est pas activée pour votre espace. Contactez votre équipe.", 403);
    }
}
