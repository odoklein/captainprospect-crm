import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ownershipDb, releaseSdrFromMission } from '@/lib/ownership/service';
import {
    successResponse,
    errorResponse,
    requireRole,
    withErrorHandler,
    validateRequest,
} from '@/lib/api-utils';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { checkSeatFor } from '@/lib/license/server';
import { usesSeat } from '@/lib/license/resolve';
import { invalidateUserSessionCache, revokeAllUserSessions } from "@/lib/user-session";
import { updateCredential } from "@/lib/vault/service";

// ============================================
// GET /api/users/[id] - Get user details
// ============================================

export const GET = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    await requireRole(['MANAGER'], request);
    const { id } = await params;

    const user = await prisma.user.findUnique({
        where: { id },
        select: {
            id: true,
            email: true,
            name: true,
            role: true,
            isActive: true,
            alloPhoneNumber: true,
            onoffPhoneNumber: true,
            twilioCallerId: true,
            kavkomExtension: true,
            kavkomCallerId: true,
            createdAt: true,
            updatedAt: true,
            lastSignInAt: true,
            lastSignInIp: true,
            lastSignInCountry: true,
            lastConnectedAt: true,
            preferences: true,
            clientId: true,
            client: {
                select: {
                    id: true,
                    name: true,
                },
            },
            _count: {
                select: {
                    assignedMissions: true,
                    actions: true,
                },
            },
        },
    });

    if (!user) {
        return errorResponse('Utilisateur non trouvé', 404);
    }

    // Get user's permission overrides
    const userPermissions = await prisma.userPermission.findMany({
        where: { userId: id },
        include: {
            permission: true,
        },
    });

    return successResponse({
        ...user,
        permissionOverrides: userPermissions.map(up => ({
            code: up.permission.code,
            name: up.permission.name,
            granted: up.granted,
        })),
    });
});

// ============================================
// PUT /api/users/[id] - Update user
// ============================================

const updateUserSchema = z.object({
    name: z.string().min(2).optional(),
    email: z.string().email().optional(),
    role: z.enum(['SDR', 'MANAGER', 'CLIENT', 'DEVELOPER', 'BUSINESS_DEVELOPER']).optional(),
    password: z.string().min(6).optional(),
    clientId: z.string().nullable().optional(),
    alloPhoneNumber: z.string().nullable().optional(),
    onoffPhoneNumber: z.string().nullable().optional(),
    // E.164 Twilio number presented to prospects by the in-app softphone; empty = workspace default.
    twilioCallerId: z
        .string()
        .transform((v) => v.replace(/[\s.-]/g, ''))
        .refine((v) => v === '' || /^\+[1-9]\d{6,14}$/.test(v), 'Numéro Twilio au format international (+33…)')
        .nullable()
        .optional(),
    // Kavkom (lib/kavkom): the extension « Appeler » rings first, and the number shown to prospects.
    kavkomExtension: z
        .string()
        .transform((v) => v.trim())
        .refine((v) => v === '' || /^\d{2,7}$/.test(v), 'Extension Kavkom : 2 à 7 chiffres (ex. 1001)')
        .nullable()
        .optional(),
    kavkomCallerId: z
        .string()
        .transform((v) => v.replace(/[\s.-]/g, ''))
        .refine((v) => v === '' || /^\+[1-9]\d{6,14}$/.test(v), 'Numéro présenté au format international (+33…)')
        .nullable()
        .optional(),
    preferences: z
        .object({
            sdrFeedback: z
                .object({
                    promptTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).optional(),
                    requiredDaily: z.boolean().optional(),
                })
                .optional(),
        })
        .optional(),
});

export const PUT = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['MANAGER'], request);
    const { id } = await params;
    const data = await validateRequest(request, updateUserSchema);

    // Check user exists
    const existingUser = await prisma.user.findUnique({
        where: { id },
        select: {
            id: true,
            email: true,
            name: true,
            role: true,
            isActive: true,
            clientId: true,
            alloPhoneNumber: true,
            onoffPhoneNumber: true,
            twilioCallerId: true,
            kavkomExtension: true,
            kavkomCallerId: true,
            preferences: true,
        },
    });

    if (!existingUser) {
        return errorResponse('Utilisateur non trouvé', 404);
    }

    // Moving an active client-portal user to a staff role takes a seat
    if (data.role && existingUser.isActive && !usesSeat(existingUser.role) && usesSeat(data.role)) {
        const seats = await checkSeatFor(data.role);
        if (!seats.ok) return errorResponse(seats.message, 403);
    }

    // Check email uniqueness if changing
    if (data.email && data.email !== existingUser.email) {
        const emailExists = await prisma.user.findUnique({
            where: { email: data.email },
        });
        if (emailExists) {
            return errorResponse('Cet email est déjà utilisé', 400);
        }
    }

    // Prepare update data
    const updateData: any = {};
    if (data.name) updateData.name = data.name;
    if (data.email) updateData.email = data.email;
    if (data.role) updateData.role = data.role;
    if (data.clientId !== undefined) updateData.clientId = data.clientId;
    if (data.alloPhoneNumber !== undefined) {
        updateData.alloPhoneNumber = data.alloPhoneNumber?.trim() || null;
    }
    if (data.onoffPhoneNumber !== undefined) {
        updateData.onoffPhoneNumber = data.onoffPhoneNumber?.trim() || null;
    }
    if (data.twilioCallerId !== undefined) {
        updateData.twilioCallerId = data.twilioCallerId || null;
    }
    if (data.kavkomExtension !== undefined) {
        const ext = data.kavkomExtension || null;
        if (ext) {
            const holder = await prisma.user.findFirst({ where: { kavkomExtension: ext, NOT: { id } }, select: { name: true } });
            if (holder) return errorResponse(`L'extension Kavkom ${ext} est déjà attribuée à ${holder.name}`, 409);
        }
        updateData.kavkomExtension = ext;
    }
    if (data.kavkomCallerId !== undefined) {
        updateData.kavkomCallerId = data.kavkomCallerId || null;
    }
    if (data.password) {
        updateData.password = await bcrypt.hash(data.password, 10);
    }
    if (data.preferences?.sdrFeedback !== undefined) {
        const currentPrefs = (existingUser.preferences as Record<string, unknown> | null) ?? {};
        const currentSdrFeedback =
            (currentPrefs.sdrFeedback as Record<string, unknown> | undefined) ?? {};
        updateData.preferences = {
            ...currentPrefs,
            sdrFeedback: {
                ...currentSdrFeedback,
                ...data.preferences.sdrFeedback,
            },
        };
    }

    const updatedUser = await prisma.user.update({
        where: { id },
        data: updateData,
        select: {
            id: true,
            email: true,
            name: true,
            role: true,
            isActive: true,
            alloPhoneNumber: true,
            onoffPhoneNumber: true,
            twilioCallerId: true,
            kavkomExtension: true,
            kavkomCallerId: true,
            preferences: true,
            clientId: true,
            createdAt: true,
            updatedAt: true,
        },
    });
    invalidateUserSessionCache(id);

    // A portal login kept in the vault follows the account, so the vault never
    // shows (or e-mails) a password or address that no longer works.
    const emailChanged = !!data.email && data.email !== existingUser.email;
    if (data.password || emailChanged) {
        const stored = await prisma.vaultCredential.findMany({
            where: { userId: id, type: 'PORTAL' },
            select: { id: true },
        });
        for (const credential of stored) {
            await updateCredential(
                credential.id,
                { ...(data.password && { password: data.password }), ...(emailChanged && { login: data.email }) },
                session.user.id,
            );
        }
    }

    // Audit: a role change is its own action (it's the privilege-escalation event
    // worth filtering for); everything else collapses into one UPDATE. Passwords
    // are never logged — only a passwordChanged flag.
    if (data.role && data.role !== existingUser.role) {
        audit(request, session, {
            action: AUDIT_ACTIONS.ROLE_CHANGE,
            entityType: 'User',
            entityId: id,
            summary: `Rôle de ${updatedUser.name} : ${existingUser.role} → ${updatedUser.role}`,
            before: { role: existingUser.role },
            after: { role: updatedUser.role },
        });
    }

    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    if (data.name && data.name !== existingUser.name) {
        before.name = existingUser.name;
        after.name = updatedUser.name;
    }
    if (data.email && data.email !== existingUser.email) {
        before.email = existingUser.email;
        after.email = updatedUser.email;
    }
    if (data.clientId !== undefined && data.clientId !== existingUser.clientId) {
        before.clientId = existingUser.clientId;
        after.clientId = updatedUser.clientId;
    }
    if (data.alloPhoneNumber !== undefined && updatedUser.alloPhoneNumber !== existingUser.alloPhoneNumber) {
        before.alloPhoneNumber = existingUser.alloPhoneNumber;
        after.alloPhoneNumber = updatedUser.alloPhoneNumber;
    }
    if (data.onoffPhoneNumber !== undefined && updatedUser.onoffPhoneNumber !== existingUser.onoffPhoneNumber) {
        before.onoffPhoneNumber = existingUser.onoffPhoneNumber;
        after.onoffPhoneNumber = updatedUser.onoffPhoneNumber;
    }
    for (const field of ['kavkomExtension', 'kavkomCallerId'] as const) {
        if (data[field] !== undefined && updatedUser[field] !== existingUser[field]) {
            before[field] = existingUser[field];
            after[field] = updatedUser[field];
        }
    }
    const passwordChanged = !!data.password;
    // The profile form re-sends preferences on every save — only count a real change.
    const preferencesChanged =
        data.preferences !== undefined &&
        JSON.stringify(existingUser.preferences ?? null) !== JSON.stringify(updatedUser.preferences ?? null);
    if (Object.keys(after).length > 0 || passwordChanged || preferencesChanged) {
        audit(request, session, {
            action: AUDIT_ACTIONS.UPDATE,
            entityType: 'User',
            entityId: id,
            summary: `Profil de ${updatedUser.name} modifié`,
            before: Object.keys(before).length > 0 ? before : undefined,
            after: Object.keys(after).length > 0 ? after : undefined,
            metadata: { passwordChanged, preferencesChanged },
        });
    }

    return successResponse(updatedUser);
});

// ============================================
// DELETE /api/users/[id] - Delete user
// ============================================

export const DELETE = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['MANAGER'], request);
    const { id } = await params;

    // Prevent self-deletion
    if (session.user.id === id) {
        return errorResponse('Vous ne pouvez pas supprimer votre propre compte', 400);
    }

    // Check user exists
    const user = await prisma.user.findUnique({
        where: { id },
        select: { id: true, role: true, name: true, email: true },
    });

    if (!user) {
        return errorResponse('Utilisateur non trouvé', 404);
    }

    // Prevent deleting other managers
    if (user.role === 'MANAGER') {
        return errorResponse('Impossible de supprimer un compte manager', 400);
    }

    // A user who worked here leaves a trail other people rely on: calls and
    // RDVs (Action.sdr has no cascade, so the delete used to fail outright),
    // telephony recordings, HR month records, daily reports. Those cascade or
    // block on delete, so such a user is archived instead: signed out, taken off
    // every mission, unable to log in, with their history intact and still
    // attributed. Only an account that never did anything is really removed.
    const [actions, calls, hrMonths, dailyReports] = await Promise.all([
        prisma.action.count({ where: { sdrId: id } }),
        prisma.telephonyCall.count({ where: { sdrId: id } }),
        prisma.hrMonthRecord.count({ where: { userId: id } }),
        prisma.sdrDailyFeedback.count({ where: { sdrId: id } }),
    ]);
    const hasHistory = actions + calls + hrMonths + dailyReports > 0;

    const archive = async () => {
        const leftMissions = await prisma.sDRAssignment.findMany({ where: { sdrId: id }, select: { missionId: true } });
        await prisma.$transaction([
            prisma.user.update({ where: { id }, data: { isActive: false } }),
            prisma.sDRAssignment.deleteMany({ where: { sdrId: id } }),
        ]);
        // Anti-doublon §6: their companies go back to the pool or to an active SDR.
        for (const { missionId } of leftMissions) {
            await releaseSdrFromMission(ownershipDb, { id: session.user.id, role: session.user.role }, missionId, id)
                .catch((err) => console.error('Portfolio release failed:', err));
        }
        const revokedSessions = await revokeAllUserSessions(id, session.user.id, 'DEACTIVATED').catch(() => 0);
        audit(request, session, {
            action: AUDIT_ACTIONS.STATUS_CHANGE,
            entityType: 'User',
            entityId: id,
            summary: `Utilisateur "${user.name}" (${user.role}) archivé au lieu d'être supprimé : historique conservé`,
            before: { isActive: true },
            after: { isActive: false },
            metadata: { actions, calls, hrMonths, dailyReports, revokedSessions },
        });
        return successResponse({
            archived: true,
            message: `"${user.name}" a un historique (${actions} action${actions > 1 ? 's' : ''}) : le compte est désactivé et retiré des missions, son historique est conservé.`,
        });
    };

    if (hasHistory) return archive();

    try {
        await prisma.user.delete({ where: { id } });
    } catch (err) {
        // Any other row still pointing at the user (no cascade) — archive rather than 500.
        if ((err as { code?: string })?.code === 'P2003') return archive();
        throw err;
    }

    audit(request, session, {
        action: AUDIT_ACTIONS.DELETE,
        entityType: 'User',
        entityId: id,
        summary: `Utilisateur "${user.name}" (${user.role}) supprimé`,
        before: { name: user.name, email: user.email, role: user.role },
    });

    return successResponse({
        message: `Utilisateur "${user.name}" supprimé`,
    });
});
