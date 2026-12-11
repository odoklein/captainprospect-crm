// ============================================
// GET /api/sdr/emails/to-send — my « Envoi mail » calls of the last 14 days
// with no email after them yet (lib/email/promised.ts), each with what the
// cockpit needs to open the prospect (lib/search/open-prospect).
// ============================================

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, successResponse, withErrorHandler } from '@/lib/api-utils';
import { promisedEmails } from '@/lib/email/promised';
import type { ProspectHit } from '@/lib/search/prospects';

const DAYS = 14;

export const GET = withErrorHandler(async (req: NextRequest) => {
    const session = await requireAuth(req);
    const summary = await promisedEmails({ since: new Date(Date.now() - DAYS * 86_400_000), sdrId: session.user.id, take: 200 });

    const companyIds = [...new Set(summary.open.map((o) => o.company?.id).filter((x): x is string => !!x))];
    const companies = companyIds.length
        ? await prisma.company.findMany({
              where: { id: { in: companyIds } },
              select: {
                  id: true,
                  name: true,
                  industry: true,
                  website: true,
                  country: true,
                  phone: true,
                  list: { select: { id: true, name: true, mission: { select: { id: true, name: true } } } },
                  contacts: { select: { id: true, firstName: true, lastName: true, title: true, phone: true, email: true, linkedin: true } },
              },
          })
        : [];
    const byId = new Map(companies.map((c) => [c.id, c]));

    // One row per prospect: the latest promise only
    const seen = new Set<string>();
    const items = summary.open.flatMap((o) => {
        const company = o.company ? byId.get(o.company.id) : undefined;
        if (!company) return [];
        const key = o.contact?.id ?? `company:${company.id}`;
        if (seen.has(key)) return [];
        seen.add(key);
        const contact = o.contact ? company.contacts.find((c) => c.id === o.contact!.id) : undefined;
        const hit: ProspectHit = {
            contactId: contact?.id ?? null,
            companyId: company.id,
            name: contact ? [contact.firstName, contact.lastName].filter(Boolean).join(' ') || company.name : company.name,
            firstName: contact?.firstName ?? null,
            lastName: contact?.lastName ?? null,
            companyName: company.name,
            title: contact?.title ?? null,
            phone: contact?.phone ?? company.phone,
            email: contact?.email ?? o.company?.email ?? null,
            linkedin: contact?.linkedin ?? null,
            company: { id: company.id, name: company.name, industry: company.industry, website: company.website, country: company.country, phone: company.phone },
            listId: company.list.id,
            listName: company.list.name,
            missionId: company.list.mission.id,
            missionName: company.list.mission.name,
            matchedOn: 'name',
        };
        return [{ actionId: o.actionId, at: o.at, note: o.note, mission: o.mission, hasEmail: !!hit.email, prospect: hit }];
    });

    return successResponse({ days: DAYS, promised: summary.promised, kept: summary.kept, items });
});
