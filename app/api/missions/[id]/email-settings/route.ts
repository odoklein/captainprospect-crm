// ============================================
// /api/missions/[id]/email-settings — how the mission's emails go out
// GET: tracking switch, mission signature, each SDR's profile with the
//      signature prospects will see, and the mission templates' triggers.
// PUT: { trackEmailOpens?, emailSignature?, emailSignatureLogoUrl? }
//      or { profile: { userId, displayName?, title?, phone?, signature? } }
// Managers only.
// ============================================

import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from '@/lib/api-utils';
import { resolveSender, SIGNATURE_SOURCE_LABELS } from '@/lib/email/signature';

type Ctx = { params: Promise<{ id: string }> };

const clean = (v: string | null | undefined) => {
    if (v === undefined) return undefined;
    const t = (v ?? '').trim();
    return t ? t : null;
};

export const GET = withErrorHandler(async (req: NextRequest, { params }: Ctx) => {
    await requireRole(['MANAGER', 'DEVELOPER'], req);
    const { id } = await params;
    const mission = await prisma.mission.findUnique({
        where: { id },
        select: {
            id: true,
            name: true,
            client: { select: { name: true } },
            trackEmailOpens: true,
            emailSignature: true,
            emailSignatureLogoUrl: true,
            defaultMailboxId: true,
            sdrAssignments: { select: { sdr: { select: { id: true, name: true, jobTitle: true, phone: true, kavkomCallerId: true } } } },
            senderProfiles: true,
            emailTemplates: { orderBy: { order: 'asc' }, select: { templateId: true, triggerResult: true, template: { select: { name: true } } } },
        },
    });
    if (!mission) return errorResponse('Mission introuvable', 404);

    const sdrs = await Promise.all(
        mission.sdrAssignments.map(async ({ sdr }) => {
            const profile = mission.senderProfiles.find((p) => p.userId === sdr.id) ?? null;
            const resolved = await resolveSender({ senderId: sdr.id, missionId: id, mailboxId: profile?.mailboxId ?? mission.defaultMailboxId });
            return {
                userId: sdr.id,
                name: sdr.name,
                profile: profile
                    ? { displayName: profile.displayName, title: profile.title, phone: profile.phone, signature: profile.signature, mailboxId: profile.mailboxId }
                    : null,
                defaults: { title: sdr.jobTitle, phone: sdr.kavkomCallerId || sdr.phone },
                email: resolved.sender.email,
                signatureHtml: resolved.signatureHtml,
                signatureLabel: resolved.source ? SIGNATURE_SOURCE_LABELS[resolved.source] : null,
                fromName: resolved.fromName,
                missingFields: resolved.missingFields,
            };
        }),
    );

    // Mailboxes a manager can give one SDR for this mission (hybrid setup)
    const mailboxes = await prisma.mailbox.findMany({
        where: { isActive: true },
        select: { id: true, email: true, displayName: true, owner: { select: { name: true } } },
        orderBy: { email: 'asc' },
        take: 200,
    });

    return successResponse({
        missionName: mission.name,
        defaultMailboxId: mission.defaultMailboxId,
        mailboxes: mailboxes.map((m) => ({ id: m.id, email: m.email, displayName: m.displayName, ownerName: m.owner?.name ?? null })),
        clientName: mission.client?.name ?? null,
        trackEmailOpens: mission.trackEmailOpens,
        emailSignature: mission.emailSignature,
        emailSignatureLogoUrl: mission.emailSignatureLogoUrl,
        sdrs: sdrs.sort((a, b) => a.name.localeCompare(b.name, 'fr')),
        templates: mission.emailTemplates.map((t) => ({ templateId: t.templateId, name: t.template.name, triggerResult: t.triggerResult })),
    });
});

const putSchema = z.object({
    trackEmailOpens: z.boolean().optional(),
    emailSignature: z.string().max(2000).nullable().optional(),
    emailSignatureLogoUrl: z
        .string()
        .max(500)
        .refine((v) => !v.trim() || /^https:\/\//i.test(v.trim()), 'Le logo doit être une adresse https://')
        .nullable()
        .optional(),
    profile: z
        .object({
            userId: z.string().min(1),
            displayName: z.string().max(120).nullable().optional(),
            title: z.string().max(120).nullable().optional(),
            phone: z.string().max(40).nullable().optional(),
            signature: z.string().max(2000).nullable().optional(),
            /** This SDR's own mailbox for the mission; null = the mission's shared one */
            mailboxId: z.string().nullable().optional(),
        })
        .optional(),
});

export const PUT = withErrorHandler(async (req: NextRequest, { params }: Ctx) => {
    await requireRole(['MANAGER', 'DEVELOPER'], req);
    const { id } = await params;
    const body = await validateRequest(req, putSchema);

    if (body.profile) {
        const { userId, mailboxId, ...rest } = body.profile;
        if (mailboxId) {
            const mb = await prisma.mailbox.findUnique({ where: { id: mailboxId }, select: { isActive: true } });
            if (!mb?.isActive) return errorResponse('Boîte mail introuvable ou désactivée', 400);
        }
        const assigned = await prisma.sDRAssignment.findUnique({ where: { missionId_sdrId: { missionId: id, sdrId: userId } } });
        if (!assigned) return errorResponse("Ce SDR n'est pas sur la mission", 400);
        const data = {
            displayName: clean(rest.displayName),
            title: clean(rest.title),
            phone: clean(rest.phone),
            signature: clean(rest.signature),
            ...(mailboxId !== undefined ? { mailboxId: mailboxId || null } : {}),
        };
        await prisma.missionSenderProfile.upsert({
            where: { missionId_userId: { missionId: id, userId } },
            create: { missionId: id, userId, ...data },
            update: data,
        });
        return successResponse({ ok: true });
    }

    await prisma.mission.update({
        where: { id },
        data: {
            ...(body.trackEmailOpens !== undefined ? { trackEmailOpens: body.trackEmailOpens } : {}),
            ...(body.emailSignature !== undefined ? { emailSignature: clean(body.emailSignature) } : {}),
            ...(body.emailSignatureLogoUrl !== undefined ? { emailSignatureLogoUrl: clean(body.emailSignatureLogoUrl) } : {}),
        },
    });
    return successResponse({ ok: true });
});
