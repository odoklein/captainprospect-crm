import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createClientPortalNotification, sendRdvFeedbackRequestEmail } from "@/lib/notifications";
import { DUE_AFTER_START_MIN } from "@/lib/meetings/feedbackReminder";
import { NO_SHOW_REPORT_WINDOW_MS } from "@/lib/meetings/noShowWindow";

// ============================================
// GET /api/cron/meeting-feedback-requests (hourly)
// Once a confirmed RDV is over and the client has said nothing, mail them
// (and the commercial it was booked for) a direct link to give their feedback,
// while the 48 h no-show window is still open. Sent once per RDV and per date:
// the portal notification created alongside (RDV id in its link, created after
// the date) is the marker, so a RDV moved to a new date is asked again.
// ============================================

export async function GET(request: NextRequest) {
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const now = Date.now();
        const meetings = await prisma.action.findMany({
            where: {
                result: "MEETING_BOOKED",
                confirmationStatus: "CONFIRMED",
                meetingFeedback: { is: null },
                callbackDate: {
                    gte: new Date(now - NO_SHOW_REPORT_WINDOW_MS),
                    lte: new Date(now - DUE_AFTER_START_MIN * 60 * 1000),
                },
            },
            select: {
                id: true,
                callbackDate: true,
                channel: true,
                meetingType: true,
                interlocuteurId: true,
                contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } },
                company: { select: { name: true } },
                campaign: { select: { mission: { select: { name: true, clientId: true } } } },
            },
            take: 500,
        });

        let sent = 0;
        for (const m of meetings) {
            const clientId = m.campaign.mission.clientId;
            if (!clientId) continue;
            const link = `/client/portal/meetings?avis=${m.id}`;
            // Once per date: a RDV moved to a new date (its old feedback archived)
            // is asked again once the new date has passed. A request sent for the
            // old date was created before the new date, so it does not count.
            const already = await prisma.notification.findFirst({
                where: { link, ...(m.callbackDate ? { createdAt: { gte: m.callbackDate } } : {}) },
                select: { id: true },
            });
            if (already) continue;

            const contactName = [m.contact?.firstName, m.contact?.lastName].filter(Boolean).join(" ") || "votre prospect";
            const companyName = m.contact?.company?.name ?? m.company?.name ?? null;

            await createClientPortalNotification(clientId, {
                title: "Votre avis sur un RDV",
                message: `Comment s'est passé le RDV avec ${contactName}${companyName ? ` (${companyName})` : ""} ?`,
                type: "info",
                link,
            });
            await sendRdvFeedbackRequestEmail(clientId, {
                contactFirstName: m.contact?.firstName ?? null,
                contactLastName: m.contact?.lastName ?? null,
                companyName,
                missionName: m.campaign.mission.name,
                scheduledAt: m.callbackDate,
                meetingChannel: m.channel,
                meetingType: (m.meetingType as "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | null) ?? null,
                interlocuteurId: m.interlocuteurId ?? undefined,
                // Opens this RDV's « Mon avis » straight away (handled by the portal page).
                portalPath: link,
            });
            sent++;
        }

        return NextResponse.json({ success: true, checked: meetings.length, sent });
    } catch (error) {
        console.error("Meeting feedback request cron error:", error);
        return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
}
