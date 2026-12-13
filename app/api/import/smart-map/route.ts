import { NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { AiCallError } from "@/lib/ai/json-call";
import { smartColumns, smartPick, smartResults } from "@/lib/import/smart-ai";

// ============================================
// POST /api/import/smart-map — a small model reads the columns of a file.
//
//   task "columns": a prospect file (list import)        → { columns, history }
//   task "results": the words of past calls              → { results }
//   task "pick":    a meetings file, a blacklist file    → { fields }
//
// The answer is a proposal: the screen checks it against the values before
// using it (lib/import/smart.ts). When the model cannot be reached (no key, no
// credit, too slow) the answer is { ai: false } and the screen keeps its rules:
// an import never waits on the model.
// ============================================

const brief = z.object({
    h: z.string().max(200),
    v: z.array(z.string().max(80)).max(6),
    n: z.number().int().min(0),
    d: z.number().int().min(0).default(0),
});

const bodySchema = z.discriminatedUnion("task", [
    z.object({
        task: z.literal("columns"),
        columns: z.array(brief).min(1).max(200),
        rows: z.number().int().min(0),
        rules: z.array(z.string().max(120)).max(200),
    }),
    z.object({
        task: z.literal("results"),
        words: z.array(z.object({ w: z.string().min(1).max(120), n: z.number().int().min(0) })).min(1).max(80),
    }),
    z.object({
        task: z.literal("pick"),
        form: z.enum(["rdv-manager", "rdv-sdr", "exclusions"]),
        columns: z.array(brief).min(1).max(200),
    }),
]);

export const POST = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["MANAGER", "SDR", "BUSINESS_DEVELOPER", "CLIENT"], request);
    const body = await validateRequest(request, bodySchema);
    // Prospect files are imported by managers; SDRs only import their meetings, clients only their blacklist.
    const form = body.task === "pick" ? body.form : null;
    const allowed = form === "rdv-sdr" ? ["MANAGER", "SDR", "BUSINESS_DEVELOPER"] : form === "exclusions" ? ["MANAGER", "CLIENT"] : ["MANAGER"];
    if (!allowed.includes(session.user.role)) throw new AuthError("Accès non autorisé", 403);
    const userId = session.user.id;

    try {
        if (body.task === "columns") return successResponse({ ai: true, ...(await smartColumns({ ...body, userId })) });
        if (body.task === "results") return successResponse({ ai: true, results: await smartResults({ words: body.words, userId }) });
        return successResponse({ ai: true, fields: await smartPick({ form: body.form, columns: body.columns, userId }) });
    } catch (error) {
        if (!(error instanceof AiCallError)) throw error;
        console.warn(`[import/smart-map] ${body.task}: ${error.toStored()}`);
        return successResponse({ ai: false });
    }
});
