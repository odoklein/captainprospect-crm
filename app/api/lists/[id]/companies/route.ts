import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
    successResponse,
    errorResponse,
    requireRole,
    withErrorHandler,
    validateRequest,
} from '@/lib/api-utils';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { canReadMission } from '@/lib/lists/access';

// ============================================
// SCHEMAS
// ============================================

const createCompanySchema = z.object({
    name: z.string().min(1, 'Nom de la société requis'),
    industry: z.string().optional(),
    country: z.string().optional(),
    website: z.string().url().optional().or(z.literal('')),
    size: z.string().optional(),
});

// ============================================
// GET /api/lists/[id]/companies - Get list companies with contacts
//
// Managers read any list. SDRs, BDs and bookers read a list only when its
// mission is in their scope (same rule as /api/sdr/lists):
//   SDR    → missions of today's planning (getSdrMissionScope)
//   BD     → missions they are assigned to
//   BOOKER → every mission
//
// Without `page`: every company of the list with its contacts (manager screens).
// With `page`: one page, searched on the server, plus the list header:
//   ?page=1&pageSize=20&q=…&view=companies|contacts
//   → { items, total, page, pageSize, list }
// ============================================

const READ_ROLES = ['MANAGER', 'SDR', 'BUSINESS_DEVELOPER', 'BOOKER'];


export const GET = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(READ_ROLES, request);
    const { id } = await params;

    const list = await prisma.list.findUnique({
        where: { id },
        select: {
            id: true,
            name: true,
            type: true,
            source: true,
            missionId: true,
            mission: { select: { id: true, name: true, client: { select: { name: true } } } },
            _count: { select: { companies: true } },
        },
    });
    if (!list) {
        return errorResponse('Liste non trouvée', 404);
    }
    if (!(await canReadMission(session.user, list.missionId))) {
        return errorResponse("Vous n'avez pas accès à cette liste", 403);
    }

    const { searchParams } = new URL(request.url);
    if (searchParams.has('page')) {
        const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
        const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') || '20', 10) || 20));
        const q = (searchParams.get('q') || '').trim();
        const view = searchParams.get('view') === 'companies' ? 'companies' : 'contacts';
        const skip = (page - 1) * pageSize;
        const header = {
            id: list.id,
            name: list.name,
            type: list.type,
            source: list.source,
            mission: list.mission,
            _count: list._count,
        };

        if (view === 'contacts') {
            const where: Prisma.ContactWhereInput = {
                company: { listId: id },
                ...(q
                    ? {
                          OR: [
                              { firstName: { contains: q, mode: 'insensitive' } },
                              { lastName: { contains: q, mode: 'insensitive' } },
                              { email: { contains: q, mode: 'insensitive' } },
                              { company: { name: { contains: q, mode: 'insensitive' } } },
                          ],
                      }
                    : {}),
            };
            const [items, total] = await Promise.all([
                prisma.contact.findMany({
                    where,
                    include: { company: { select: { id: true, name: true } } },
                    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
                    skip,
                    take: pageSize,
                }),
                prisma.contact.count({ where }),
            ]);
            return successResponse({ items, total, page, pageSize, list: header });
        }

        const where: Prisma.CompanyWhereInput = {
            listId: id,
            ...(q
                ? {
                      OR: [
                          { name: { contains: q, mode: 'insensitive' } },
                          { industry: { contains: q, mode: 'insensitive' } },
                      ],
                  }
                : {}),
        };
        const [companies, total] = await Promise.all([
            prisma.company.findMany({
                where,
                include: { _count: { select: { contacts: true } } },
                orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
                skip,
                take: pageSize,
            }),
            prisma.company.count({ where }),
        ]);
        const pageExclusionIds = [
            ...new Set(companies.map((c) => c.exclusionId).filter((value): value is string => !!value)),
        ];
        const pageExclusions = pageExclusionIds.length
            ? await prisma.exclusion.findMany({
                  where: { id: { in: pageExclusionIds } },
                  select: { id: true, reason: true, expiresAt: true },
              })
            : [];
        const pageExclusionById = new Map(pageExclusions.map((e) => [e.id, e]));
        const items = companies.map((company) => {
            const exclusion = company.exclusionId ? pageExclusionById.get(company.exclusionId) : null;
            return {
                ...company,
                exclusionReason: exclusion?.reason ?? null,
                exclusionExpiresAt: exclusion?.expiresAt ?? null,
            };
        });
        return successResponse({ items, total, page, pageSize, list: header });
    }

    const companies = await prisma.company.findMany({
        where: { listId: id },
        include: {
            contacts: true,
            _count: {
                select: { contacts: true },
            },
        },
        orderBy: { createdAt: 'desc' },
    });

    // Flatten the exclusion motive onto each row so the list can explain a
    // greyed-out company without one request per line.
    const exclusionIds = [
        ...new Set(companies.map((c) => c.exclusionId).filter((value): value is string => !!value)),
    ];
    const exclusions = exclusionIds.length
        ? await prisma.exclusion.findMany({
              where: { id: { in: exclusionIds } },
              select: { id: true, reason: true, expiresAt: true },
          })
        : [];
    const exclusionById = new Map(exclusions.map((e) => [e.id, e]));

    return successResponse(
        companies.map((company) => {
            const exclusion = company.exclusionId ? exclusionById.get(company.exclusionId) : null;
            return {
                ...company,
                exclusionReason: exclusion?.reason ?? null,
                exclusionExpiresAt: exclusion?.expiresAt ?? null,
            };
        })
    );
});

// ============================================
// POST /api/lists/[id]/companies - Create new company in list
// ============================================

export const POST = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    await requireRole(['MANAGER'], request);
    const { id: listId } = await params;
    const data = await validateRequest(request, createCompanySchema);

    // Verify list exists
    const list = await prisma.list.findUnique({
        where: { id: listId },
    });

    if (!list) {
        return errorResponse('Liste non trouvée', 404);
    }

    // Check if company with same name already exists in this list
    const existingCompany = await prisma.company.findFirst({
        where: {
            listId,
            name: data.name,
        },
    });

    if (existingCompany) {
        return errorResponse('Une société avec ce nom existe déjà dans cette liste', 400);
    }

    // Create company
    const company = await prisma.company.create({
        data: {
            name: data.name,
            industry: data.industry || null,
            country: data.country || null,
            website: data.website || null,
            size: data.size || null,
            listId,
            status: 'INCOMPLETE', // Will be updated when contacts are added
        },
        include: {
            contacts: true,
            _count: {
                select: { contacts: true },
            },
        },
    });

    return successResponse(company, 201);
});
