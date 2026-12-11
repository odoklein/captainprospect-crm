// ============================================
// EMAIL LINK CLICK TRACKING ROUTE
// GET /api/email/tracking/click?t=&u=&s= - records the click, then redirects.
// Only URLs we signed when sending are followed (no open redirect). Old
// unsigned links (eid=…&url=…) were never sent to prospects: they land on a
// plain page instead of redirecting anywhere.
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { emailSendingService } from '@/lib/email/services/sending-service';
import { decodeClickUrl, hasCrmSession, verifyClick } from '@/lib/email/tracking';

function expired() {
    return new NextResponse(
        '<!doctype html><meta charset="utf-8"><title>Lien expiré</title><p style="font:15px system-ui;margin:40px">Ce lien n\'est plus valide.</p>',
        { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
}

export async function GET(req: NextRequest) {
    const params = new URL(req.url).searchParams;
    const token = params.get('t');
    const u = params.get('u');
    const sig = params.get('s');
    if (!token || !u || !sig) return expired();

    const target = decodeClickUrl(u);
    if (!target || !verifyClick(token, target, sig)) return expired();

    await emailSendingService
        .recordClick(token, target, {
            ipAddress: req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown',
            userAgent: req.headers.get('user-agent') || 'unknown',
            fromCrmUser: hasCrmSession(req.headers.get('cookie')),
        })
        .catch(console.error);

    return NextResponse.redirect(target, 302);
}
