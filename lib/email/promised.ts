// ============================================
// PROMISED EMAILS — calls that ended with « Envoi mail » (or the older
// MAIL_DOC / MAIL_UNIQUEMENT) and whether an email really followed.
//
// A promise is kept when, from one hour before the call onwards, the same
// prospect (the contact, or the company for a company-level call) got an
// email from the CRM, a scheduled email, or a « Mail envoyé » note.
// Feeds the manager overview (promis vs envoyés) and the SDR « À envoyer »
// list.
// ============================================

import type { ActionResult, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const EMAIL_PROMISE_RESULTS: ActionResult[] = ["ENVOIE_MAIL", "MAIL_DOC", "MAIL_UNIQUEMENT"];

const GRACE_MS = 60 * 60 * 1000;

export interface PromisedEmail {
    actionId: string;
    at: string;
    sdr: { id: string; name: string };
    mission: { id: string; name: string } | null;
    contact: { id: string; name: string; email: string | null; companyId: string | null; listId: string | null } | null;
    company: { id: string; name: string; email: string | null } | null;
    note: string | null;
    kept: boolean;
}

export interface PromisedSummary {
    since: string;
    promised: number;
    kept: number;
    perSdr: { sdrId: string; name: string; promised: number; kept: number }[];
    /** Promises not kept yet, newest first. */
    open: PromisedEmail[];
}

export async function promisedEmails(opts: { since: Date; sdrId?: string; missionIds?: string[]; take?: number }): Promise<PromisedSummary> {
    const where: Prisma.ActionWhereInput = {
        createdAt: { gte: opts.since },
        result: { in: EMAIL_PROMISE_RESULTS },
        ...(opts.sdrId ? { sdrId: opts.sdrId } : {}),
        ...(opts.missionIds ? { campaign: { missionId: { in: opts.missionIds } } } : {}),
    };
    const actions = await prisma.action.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: opts.take ?? 500,
        select: {
            id: true,
            createdAt: true,
            note: true,
            contactId: true,
            companyId: true,
            sdr: { select: { id: true, name: true } },
            contact: { select: { id: true, firstName: true, lastName: true, email: true, companyId: true, company: { select: { id: true, name: true, listId: true } } } },
            company: { select: { id: true, name: true, customData: true } },
            campaign: { select: { mission: { select: { id: true, name: true } } } },
        },
    });

    const contactIds = new Set<string>();
    const companyIds = new Set<string>();
    for (const a of actions) {
        if (a.contactId) contactIds.add(a.contactId);
        const companyId = a.companyId ?? a.contact?.companyId;
        if (companyId) companyIds.add(companyId);
    }
    const from = new Date(opts.since.getTime() - GRACE_MS);

    const [emails, sentNotes, scheduled] = actions.length
        ? await Promise.all([
              prisma.email.findMany({
                  where: {
                      direction: "OUTBOUND",
                      status: { notIn: ["DRAFT", "FAILED"] },
                      createdAt: { gte: from },
                      OR: [{ contactId: { in: [...contactIds] } }, { contact: { companyId: { in: [...companyIds] } } }],
                  },
                  select: { createdAt: true, contactId: true, contact: { select: { companyId: true } } },
              }),
              prisma.action.findMany({
                  where: {
                      result: "MAIL_ENVOYE",
                      createdAt: { gte: from },
                      OR: [{ contactId: { in: [...contactIds] } }, { companyId: { in: [...companyIds] } }],
                  },
                  select: { createdAt: true, contactId: true, companyId: true, contact: { select: { companyId: true } } },
              }),
              prisma.scheduledEmail.findMany({
                  where: {
                      status: { in: ["PENDING", "SENDING", "SENT"] },
                      createdAt: { gte: from },
                      OR: [{ contactId: { in: [...contactIds] } }, { companyId: { in: [...companyIds] } }],
                  },
                  select: { createdAt: true, contactId: true, companyId: true },
              }),
          ])
        : [[], [], []];

    // Evidence by prospect: latest time an email went (or was planned)
    const byContact = new Map<string, number>();
    const byCompany = new Map<string, number>();
    const add = (map: Map<string, number>, key: string | null | undefined, t: Date) => {
        if (!key) return;
        map.set(key, Math.max(map.get(key) ?? 0, t.getTime()));
    };
    for (const e of emails) {
        add(byContact, e.contactId, e.createdAt);
        add(byCompany, e.contact?.companyId, e.createdAt);
    }
    for (const n of sentNotes) {
        add(byContact, n.contactId, n.createdAt);
        add(byCompany, n.companyId ?? n.contact?.companyId, n.createdAt);
    }
    for (const s of scheduled) {
        add(byContact, s.contactId, s.createdAt);
        add(byCompany, s.companyId, s.createdAt);
    }

    const perSdr = new Map<string, { sdrId: string; name: string; promised: number; kept: number }>();
    const open: PromisedEmail[] = [];
    let kept = 0;
    for (const a of actions) {
        const threshold = a.createdAt.getTime() - GRACE_MS;
        const companyId = a.companyId ?? a.contact?.companyId ?? null;
        const evidence = Math.max(
            a.contactId ? byContact.get(a.contactId) ?? 0 : 0,
            // A company-level call is kept by any email to the company
            !a.contactId && companyId ? byCompany.get(companyId) ?? 0 : 0,
        );
        const isKept = evidence >= threshold;
        if (isKept) kept++;

        const row = perSdr.get(a.sdr.id) ?? { sdrId: a.sdr.id, name: a.sdr.name, promised: 0, kept: 0 };
        row.promised++;
        if (isKept) row.kept++;
        perSdr.set(a.sdr.id, row);

        if (!isKept) {
            const companyEmail = (a.company?.customData as Record<string, unknown> | null)?.companyEmail;
            open.push({
                actionId: a.id,
                at: a.createdAt.toISOString(),
                sdr: a.sdr,
                mission: a.campaign?.mission ?? null,
                contact: a.contact
                    ? {
                          id: a.contact.id,
                          name: [a.contact.firstName, a.contact.lastName].filter(Boolean).join(" ") || "Contact",
                          email: a.contact.email,
                          companyId: a.contact.companyId,
                          listId: a.contact.company?.listId ?? null,
                      }
                    : null,
                company: a.company
                    ? { id: a.company.id, name: a.company.name, email: typeof companyEmail === "string" ? companyEmail : null }
                    : a.contact?.company
                      ? { id: a.contact.company.id, name: a.contact.company.name, email: null }
                      : null,
                note: a.note,
                kept: false,
            });
        }
    }

    return {
        since: opts.since.toISOString(),
        promised: actions.length,
        kept,
        perSdr: [...perSdr.values()].sort((x, y) => y.promised - y.kept - (x.promised - x.kept)),
        open,
    };
}
