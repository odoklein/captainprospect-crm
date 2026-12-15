import { prisma } from "@/lib/prisma";

/**
 * Prospects who just opened an email sent from the CRM: the best moment to
 * call them. Shared by the SDR table queue (/api/sdr/action-queue) and the card
 * view (/api/actions/next): they go to the very top, labelled EMAIL_OPENED.
 *
 * A row qualifies when its contact opened (as a person: lib/email/tracking.ts
 * leaves out scanners, prefetching and CRM users) an outbound email in the last
 * OPEN_WINDOW_DAYS, and that open came after the row's last action. Once the
 * SDR logs anything after the open (a call, a note), the row goes back to its
 * usual place. Company rows without a contact never qualify: emails go to people.
 */
export const OPEN_WINDOW_DAYS = 3;

export interface EmailOpenSignal {
    /** Latest human open of the latest opened email. */
    openedAt: Date;
    /** Human opens of that email. */
    opens: number;
    /** The prospect also clicked a link in it. */
    clicked: boolean;
    subject: string;
    sentById: string | null;
}

export interface OpenHit {
    contactId: string;
    at: Date;
    opens: number;
    clicks: number;
    subject: string;
    sentById: string | null;
}

/** Latest open per contact, kept only when it is newer than the row's last action. */
export function pickEmailOpened(
    rows: Array<{ contact_id: string | null; last_action_created: Date | null }>,
    hits: OpenHit[],
): Map<string, EmailOpenSignal> {
    const latest = new Map<string, OpenHit>();
    for (const h of hits) {
        const prev = latest.get(h.contactId);
        if (!prev || h.at.getTime() > prev.at.getTime()) latest.set(h.contactId, h);
    }
    const out = new Map<string, EmailOpenSignal>();
    for (const r of rows) {
        if (!r.contact_id) continue;
        const h = latest.get(r.contact_id);
        if (!h) continue;
        if (r.last_action_created && new Date(r.last_action_created).getTime() >= h.at.getTime()) continue;
        out.set(r.contact_id, { openedAt: h.at, opens: h.opens, clicked: h.clicks > 0, subject: h.subject, sentById: h.sentById });
    }
    return out;
}

/**
 * Human opens of the last few days, across the CRM. The window keeps this
 * small, so it reads them all and matches the queue rows in memory instead of
 * sending thousands of contact ids to the database.
 */
export async function loadRecentOpenHits(now = new Date()): Promise<OpenHit[]> {
    const since = new Date(now.getTime() - OPEN_WINDOW_DAYS * 86_400_000);
    const events = await prisma.emailEvent.findMany({
        where: {
            type: "OPEN",
            isMachine: false,
            at: { gte: since },
            email: { direction: "OUTBOUND", contactId: { not: null } },
        },
        select: {
            at: true,
            email: { select: { contactId: true, subject: true, humanOpenCount: true, humanClickCount: true, sentById: true } },
        },
        orderBy: { at: "desc" },
        take: 5000,
    });
    return events.map((e) => ({
        contactId: e.email.contactId!,
        at: e.at,
        opens: e.email.humanOpenCount,
        clicks: e.email.humanClickCount,
        subject: e.email.subject,
        sentById: e.email.sentById,
    }));
}

export async function findEmailOpenedRecalls(
    rows: Array<{ contact_id: string | null; last_action_created: Date | null }>,
): Promise<Map<string, EmailOpenSignal>> {
    if (!rows.some((r) => r.contact_id)) return new Map();
    try {
        return pickEmailOpened(rows, await loadRecentOpenHits());
    } catch (err) {
        // The queue must load even if tracking tables are missing (migration not applied).
        console.error("[email-opened] open signals unavailable", err);
        return new Map();
    }
}
