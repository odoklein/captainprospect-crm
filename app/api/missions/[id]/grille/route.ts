import { NextRequest } from 'next/server';
import { z } from 'zod';
import { successResponse, errorResponse, requireRole, withErrorHandler } from '@/lib/api-utils';
import { getGrilleState, saveDraft } from '@/lib/grille/service';
import { CRITERION_KINDS } from '@/lib/grille/rules';
import { signedGrilleRequired } from '@/lib/grille/enforce';
import { assertGrilleAccess, GRILLE_READ_ROLES } from './_access';

// ============================================
// Mission grille (lib/grille).
//   GET — { current, open, history, signedRequired } as the role may see it
//         (signedRequired: this instance refuses to activate a mission without a grille in force)
//   PUT — chef de mission: writes the open draft, or starts the next version
//         { target: { sectors, companySizes, zones, functions, notes? }, criteria: [{ kind, label, guidance? }], changeNote? }
//         An empty `criteria` with no open version starts from the accepted version.
// ============================================

export const GET = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const session = await requireRole(GRILLE_READ_ROLES, request);
    const { id } = await params;
    await assertGrilleAccess(id, session.user);
    const [state, signedRequired] = await Promise.all([getGrilleState(id, session.user.role), signedGrilleRequired()]);
    return successResponse({ ...state, signedRequired });
});

const list = z.array(z.string()).max(200).optional();
const putSchema = z.object({
    target: z
        .object({ sectors: list, companySizes: list, zones: list, functions: list, notes: z.string().max(20_000).optional() })
        .optional(),
    criteria: z
        .array(z.object({ kind: z.enum(CRITERION_KINDS), label: z.string().max(2_000), guidance: z.string().max(20_000).nullish() }))
        .max(200)
        .default([]),
    changeNote: z.string().max(20_000).nullish(),
});

export const PUT = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const session = await requireRole(['MANAGER'], request);
    const { id } = await params;
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return errorResponse(parsed.error.issues[0]?.message ?? 'Grille invalide', 400);
    return successResponse(await saveDraft(id, session.user, parsed.data));
});
