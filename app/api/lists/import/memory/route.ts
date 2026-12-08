import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { headerOverlap } from "@/lib/import/columns";
import { readImportMappings, readImportedAt } from "@/lib/prospection-export/columns";

// ============================================
// POST /api/lists/import/memory — has a file with these columns been imported
// before? Then its column choices are offered again (same supplier, same export).
// Only imports made with the current reader (importConfig.reader = 2) count: the
// older screen forced managers to drop numbers, choices not worth repeating.
// ============================================

const bodySchema = z.object({ headers: z.array(z.string()).min(1).max(500) });
const SAME_FILE = 0.95;

export const POST = withErrorHandler(async (request: NextRequest) => {
    await requireRole(["MANAGER"], request);
    const { headers } = await validateRequest(request, bodySchema);

    const lists = await prisma.list.findMany({
        where: { importConfig: { path: ["reader"], equals: 2 } },
        select: { name: true, importConfig: true },
        orderBy: { createdAt: "desc" },
        take: 60,
    });
    for (const list of lists) {
        const mappings = readImportMappings(list.importConfig);
        if (!mappings || headerOverlap(headers, mappings.map((m) => m.csvColumn)) < SAME_FILE) continue;
        return successResponse({ listName: list.name, importedAt: readImportedAt(list.importConfig)?.toISOString() ?? null, mappings });
    }
    return successResponse(null);
});
