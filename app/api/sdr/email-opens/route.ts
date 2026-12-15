import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { successResponse, requireRole, withErrorHandler } from "@/lib/api-utils";
import { OPEN_WINDOW_DAYS, pickEmailOpened, type OpenHit } from "@/lib/sdr-queue/email-opened";

// ============================================
// GET /api/sdr/email-opens
// « Ont ouvert votre mail »: prospects who opened an email this SDR sent, in
// the last OPEN_WINDOW_DAYS, with nothing logged on them since the open.
// Same rule as the call queue (lib/sdr-queue/email-opened.ts), where these
// prospects also go to the very top, labelled EMAIL_OPENED.
// ============================================

export const GET = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["SDR", "BUSINESS_DEVELOPER", "BOOKER"], request);
    const since = new Date(Date.now() - OPEN_WINDOW_DAYS * 86_400_000);

    const events = await prisma.emailEvent.findMany({
        where: {
            type: "OPEN",
            isMachine: false,
            at: { gte: since },
            email: { direction: "OUTBOUND", sentById: session.user.id, contactId: { not: null } },
        },
        orderBy: { at: "desc" },
        take: 500,
        select: {
            at: true,
            email: {
                select: {
                    contactId: true, subject: true, humanOpenCount: true, humanClickCount: true, sentById: true,
                    mission: { select: { id: true, name: true } },
                },
            },
        },
    });
    if (events.length === 0) return successResponse({ items: [] });

    const missionOf = new Map<string, { id: string; name: string } | null>();
    const hits: OpenHit[] = events.map((e) => {
        if (!missionOf.has(e.email.contactId!)) missionOf.set(e.email.contactId!, e.email.mission ?? null);
        return {
            contactId: e.email.contactId!,
            at: e.at,
            opens: e.email.humanOpenCount,
            clicks: e.email.humanClickCount,
            subject: e.email.subject,
            sentById: e.email.sentById,
        };
    });
    const contactIds = Array.from(new Set(hits.map((h) => h.contactId)));

    const [contacts, actions] = await Promise.all([
        prisma.contact.findMany({
            where: { id: { in: contactIds } },
            select: {
                id: true, firstName: true, lastName: true, title: true, phone: true,
                company: { select: { id: true, name: true, phone: true } },
            },
        }),
        // Anything logged on the contact since the window opened: a later action closes the signal.
        prisma.action.groupBy({
            by: ["contactId"],
            where: { contactId: { in: contactIds }, createdAt: { gte: since } },
            _max: { createdAt: true },
        }),
    ]);
    const lastAt = new Map(actions.map((a) => [a.contactId, a._max.createdAt ?? null]));
    const signals = pickEmailOpened(
        contactIds.map((id) => ({ contact_id: id, last_action_created: lastAt.get(id) ?? null })),
        hits,
    );

    const items = contacts
        .filter((c) => signals.has(c.id))
        .map((c) => {
            const s = signals.get(c.id)!;
            return {
                contact: { id: c.id, firstName: c.firstName, lastName: c.lastName, title: c.title, phone: c.phone },
                company: c.company,
                mission: missionOf.get(c.id) ?? null,
                openedAt: s.openedAt.toISOString(),
                opens: s.opens,
                clicked: s.clicked,
                subject: s.subject,
            };
        })
        .sort((a, b) => b.openedAt.localeCompare(a.openedAt));

    return successResponse({ items });
});
