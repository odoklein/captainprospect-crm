// « Contact principal »: the one set for the company in its mission (« Définir
// principal », or named by « Orienté vers un autre interlocuteur », see
// lib/ownership), else the first contact created on the company. A contact who
// is alone on their company is its principal too, so every company with people
// has one.

import { prisma } from "@/lib/prisma";

export async function principalContactIdOf(companyId: string): Promise<string | null> {
    const chosen = await prisma.missionCompany.findFirst({
        where: { companyId, primaryContactId: { not: null } },
        select: { primaryContactId: true },
    });
    if (chosen?.primaryContactId) {
        const stillThere = await prisma.contact.findFirst({ where: { id: chosen.primaryContactId, companyId }, select: { id: true } });
        if (stillThere) return stillThere.id;
    }
    const first = await prisma.contact.findFirst({
        where: { companyId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
    });
    return first?.id ?? null;
}
