// ============================================
// /api/users/me/email-signature — the signed-in user's email identity
// GET: job title, personal signature, and for each of their missions the
//      signature prospects see (and where it comes from).
// PUT: { jobTitle?, emailSignature? }
// ============================================

import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { requireAuth, successResponse, validateRequest, withErrorHandler } from '@/lib/api-utils';
import { resolveSender, SIGNATURE_SOURCE_LABELS } from '@/lib/email/signature';

export const GET = withErrorHandler(async (req: NextRequest) => {
    const session = await requireAuth(req);
    const userId = session.user.id;
    const [user, assignments] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { name: true, jobTitle: true, emailSignature: true, phone: true, kavkomCallerId: true } }),
        prisma.sDRAssignment.findMany({
            where: { sdrId: userId, mission: { isActive: true } },
            select: { mission: { select: { id: true, name: true, defaultMailboxId: true, client: { select: { name: true } } } } },
            take: 20,
        }),
    ]);

    const missions = await Promise.all(
        assignments.map(async ({ mission }) => {
            const r = await resolveSender({ senderId: userId, missionId: mission.id, mailboxId: mission.defaultMailboxId });
            return {
                id: mission.id,
                name: mission.name,
                clientName: mission.client?.name ?? null,
                signatureHtml: r.signatureHtml,
                signatureLabel: r.source ? SIGNATURE_SOURCE_LABELS[r.source] : null,
                usesPersonal: r.source === 'user' || r.source === null,
                fromName: r.fromName,
                missingFields: r.missingFields,
            };
        }),
    );

    return successResponse({
        name: user?.name ?? '',
        jobTitle: user?.jobTitle ?? '',
        emailSignature: user?.emailSignature ?? '',
        phone: user?.kavkomCallerId || user?.phone || '',
        missions,
    });
});

const putSchema = z.object({
    jobTitle: z.string().max(120).nullable().optional(),
    emailSignature: z.string().max(2000).nullable().optional(),
});

export const PUT = withErrorHandler(async (req: NextRequest) => {
    const session = await requireAuth(req);
    const body = await validateRequest(req, putSchema);
    const norm = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim() ? v.trim() : null);
    await prisma.user.update({
        where: { id: session.user.id },
        data: { jobTitle: norm(body.jobTitle), emailSignature: norm(body.emailSignature) },
    });
    return successResponse({ ok: true });
});
