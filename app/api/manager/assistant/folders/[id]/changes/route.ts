// ============================================
// GET  /api/manager/assistant/folders/[id]/changes — every version of the client's mission memory
// POST /api/manager/assistant/folders/[id]/changes — add the next version of one card
//
// Versions are never edited nor deleted: a correction is a new version.
// ============================================

import { NextRequest } from "next/server";
import { z } from "zod";
import { requireRole, successResponse, validateRequest } from "@/lib/api-utils";
import { assistantRoute, readIds } from "@/lib/assistant/conversations/http";
import { loadViewer } from "@/lib/assistant/conversations/service";
import { CHANGE_CONTENT_MAX, CHANGE_NOTE_MAX, MEMORY_SECTION_IDS } from "@/lib/assistant/mission-memory/logic";
import { addFolderChange, listFolderChanges } from "@/lib/assistant/mission-memory/service";

export const dynamic = "force-dynamic";

export const GET = assistantRoute<{ id: string }>(async (request: NextRequest, { params }) => {
    const session = await requireRole(["MANAGER"], request);
    await loadViewer(session.user.id);
    const { id } = await readIds(params, "id");
    return successResponse(await listFolderChanges(id));
});

const PostBody = z
    .object({
        section: z.enum(MEMORY_SECTION_IDS),
        // A little over the limit, so the rule answers with its own message.
        content: z.string().max(CHANGE_CONTENT_MAX * 2),
        note: z.string().max(CHANGE_NOTE_MAX * 2).nullable().optional(),
        effectiveOn: z.string().max(10),
        baseVersion: z.number().int().min(0),
    })
    .strict();

export const POST = assistantRoute<{ id: string }>(async (request: NextRequest, { params }) => {
    const session = await requireRole(["MANAGER"], request);
    const viewer = await loadViewer(session.user.id);
    const { id } = await readIds(params, "id");
    const body = await validateRequest(request, PostBody);
    return successResponse(await addFolderChange(id, body, viewer), 201);
});
