// ============================================
// POST /api/email/quick-send/preview
// Same input as /api/email/quick-send, nothing is sent: the rendered subject,
// the signature the prospect will see, the From name, and what still needs
// a look (empty {{variables}}, [placeholders], missing signature fields).
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prepareQuickSend } from '@/lib/email/quick-send';
import { SIGNATURE_SOURCE_LABELS } from '@/lib/email/signature';
import prisma from '@/lib/prisma';

export async function POST(req: NextRequest) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
        return NextResponse.json({ success: false, error: 'Non autorisé' }, { status: 401 });
    }
    const body = await req.json().catch(() => ({}));
    const prepared = await prepareQuickSend(body, { id: session.user.id, role: session.user.role }, { requireContent: false });
    if (!prepared.ok) {
        return NextResponse.json({ success: false, error: prepared.error }, { status: prepared.status });
    }
    const p = prepared.data;
    const mailbox = await prisma.mailbox.findUnique({ where: { id: p.mailboxId }, select: { email: true, displayName: true } });

    return NextResponse.json({
        success: true,
        data: {
            subject: p.subject,
            from: { email: mailbox?.email ?? '', name: p.sender.fromName || mailbox?.displayName || null },
            signatureHtml: p.sender.signatureHtml,
            signatureSource: p.sender.source,
            signatureLabel: p.sender.source ? SIGNATURE_SOURCE_LABELS[p.sender.source] : null,
            missingSignatureFields: p.sender.missingFields,
            emptyVariables: p.emptyVariables,
            placeholders: p.placeholders,
            tracked: p.tracked,
        },
    });
}
