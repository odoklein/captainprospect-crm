// ============================================
// POST /api/email/quick-send
// One-shot send from the call screen / CRM drawers: optional template with
// {{variable}} substitution for the contact, mission context for the mailbox
// permission (an SDR may use the mission default mailbox), the SDR's
// signature for the mission (lib/email/signature.ts), and linking.
// sendAt (ISO, in the future) schedules it instead (sent by the cron).
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prepareQuickSend, schedulePrepared, sendPrepared } from '@/lib/email/quick-send';

const MAX_SCHEDULE_MS = 30 * 86_400_000;

export async function POST(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: 'Non autorisé' }, { status: 401 });
        }

        const body = await req.json();
        const prepared = await prepareQuickSend(body, { id: session.user.id, role: session.user.role });
        if (!prepared.ok) {
            return NextResponse.json({ success: false, error: prepared.error }, { status: prepared.status });
        }
        const p = prepared.data;

        if (body.sendAt) {
            const sendAt = new Date(body.sendAt);
            const delta = sendAt.getTime() - Date.now();
            if (Number.isNaN(sendAt.getTime()) || delta < 60_000 || delta > MAX_SCHEDULE_MS) {
                return NextResponse.json({ success: false, error: "Date d'envoi invalide" }, { status: 400 });
            }
            const scheduled = await schedulePrepared(p, session.user.id, sendAt);
            return NextResponse.json({
                success: true,
                data: { scheduledId: scheduled.id, sendAt: scheduled.sendAt.toISOString(), subject: p.subject, to: p.to },
            });
        }

        const result = await sendPrepared(p, session.user.id);
        if (!result.success) {
            return NextResponse.json(
                { success: false, error: result.error ? `L'envoi a échoué : ${result.error}` : 'L\'envoi a échoué' },
                { status: 502 },
            );
        }

        return NextResponse.json({
            success: true,
            data: {
                messageId: result.messageId,
                threadId: result.threadId,
                emailId: result.emailId,
                subject: p.subject,
                to: p.to,
            },
        });
    } catch (error) {
        console.error('POST /api/email/quick-send error:', error);
        return NextResponse.json({ success: false, error: 'Erreur serveur' }, { status: 500 });
    }
}
