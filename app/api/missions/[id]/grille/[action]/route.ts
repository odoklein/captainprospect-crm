import { NextRequest } from 'next/server';
import { z } from 'zod';
import { successResponse, errorResponse, requireRole, withErrorHandler } from '@/lib/api-utils';
import { moveGrille } from '@/lib/grille/service';
import { assertGrilleAccess } from '../_access';

// ============================================
// Moves the open version of a mission's grille.
//   POST /propose          chef de mission: the draft goes to the client (must be complete)
//   POST /withdraw         chef de mission: back to draft
//   POST /accept           a user of the mission's client: becomes the version in force
//   POST /request-changes  a user of the mission's client: { comment } — back to draft
// ============================================

const ACTIONS = {
    propose: 'propose',
    withdraw: 'withdraw',
    accept: 'accept',
    'request-changes': 'requestChanges',
} as const;

const bodySchema = z.object({ comment: z.string().max(20_000).nullish() }).nullish();

export const POST = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string; action: string }> }) => {
    const session = await requireRole(['MANAGER', 'CLIENT'], request);
    const { id, action } = await params;
    const move = ACTIONS[action as keyof typeof ACTIONS];
    if (!move) return errorResponse('Action inconnue', 404);

    await assertGrilleAccess(id, session.user);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return errorResponse('Requête invalide', 400);

    const user = { id: session.user.id, role: session.user.role, name: session.user.name ?? null };
    return successResponse(await moveGrille(id, move, user, parsed.data?.comment ?? null));
});
