// « Contact principal »: the first contact created on a company. A contact who is
// alone on their company is its principal too, so every company with people has
// one, without a field anyone has to fill in (or can fill in wrong).

import { prisma } from "@/lib/prisma";

export async function principalContactIdOf(companyId: string): Promise<string | null> {
    const first = await prisma.contact.findFirst({
        where: { companyId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
    });
    return first?.id ?? null;
}
