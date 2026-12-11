// ============================================
// DELETE /api/email/scheduled/[id] - cancel a scheduled email not sent yet
// (its author, or a manager)
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
        return NextResponse.json({ success: false, error: 'Non autorisé' }, { status: 401 });
    }
    const { id } = await params;
    const isManager = session.user.role === 'MANAGER' || session.user.role === 'DEVELOPER';
    const res = await prisma.scheduledEmail.updateMany({
        where: { id, status: 'PENDING', ...(isManager ? {} : { sentById: session.user.id }) },
        data: { status: 'CANCELLED' },
    });
    if (res.count === 0) {
        return NextResponse.json({ success: false, error: 'Email déjà parti ou introuvable' }, { status: 409 });
    }
    return NextResponse.json({ success: true });
}
