// ============================================
// EMAIL TRACKING PIXEL ROUTE
// GET /api/email/tracking/open?id= - one open hit (lib/email/tracking.ts
// decides whether a person or a machine is behind it)
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { emailSendingService } from '@/lib/email/services/sending-service';
import { hasCrmSession } from '@/lib/email/tracking';

// 1x1 transparent GIF
const TRACKING_PIXEL = Buffer.from(
    'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
    'base64'
);

export async function GET(req: NextRequest) {
    const trackingPixelId = new URL(req.url).searchParams.get('id');

    if (trackingPixelId) {
        const metadata = {
            ipAddress: req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown',
            userAgent: req.headers.get('user-agent') || 'unknown',
            fromCrmUser: hasCrmSession(req.headers.get('cookie')),
        };
        // Awaited: a serverless function may be frozen once it has answered
        await emailSendingService.recordOpen(trackingPixelId, metadata).catch(console.error);
    }

    return new NextResponse(TRACKING_PIXEL, {
        status: 200,
        headers: {
            'Content-Type': 'image/gif',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0',
        },
    });
}
