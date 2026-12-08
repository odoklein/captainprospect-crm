import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import {
    normalizeCompanyName,
    resolveCompanyMatches,
    findClientBookedCompanyNames,
    type CompanyHint,
    type DuplicateScope,
} from "@/lib/import/dedup";

// ============================================
// Before an import: which companies of the file does the CRM already have?
// Uses the same matching as the import itself (lib/import/dedup.ts), so the
// numbers shown before cannot disagree with what happens after.
//
// Takes companies (name, website, phone), never the whole file. The screen sends
// big files in several calls and needs to know WHICH companies match, so each
// match carries the position of the company in the request.
// ============================================

const MAX_COMPANIES = 5000;

export async function POST(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions);
        if (!session || session.user.role !== "MANAGER") {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }

        const body = await req.json().catch(() => null);
        if (!body || !Array.isArray(body.companies) || body.companies.length > MAX_COMPANIES) {
            return NextResponse.json(
                { success: false, error: `companies requis (${MAX_COMPANIES} au plus par appel)` },
                { status: 400 }
            );
        }

        const listIdParam = typeof body.listId === "string" ? body.listId.trim() : "";
        const missionIdParam = typeof body.missionId === "string" ? body.missionId.trim() : "";
        const scope: DuplicateScope = body.duplicateScope === "list" ? "list" : "mission";

        const text = (v: unknown) => (typeof v === "string" ? v : "");
        const indexByName = new Map<string, number>();
        const hints = new Map<string, CompanyHint>();
        (body.companies as { name?: unknown; website?: unknown; phone?: unknown }[]).forEach((c, i) => {
            const key = normalizeCompanyName(text(c?.name));
            if (!key || indexByName.has(key)) return;
            indexByName.set(key, i);
            hints.set(key, { website: text(c.website), phone: text(c.phone) });
        });
        const names = [...indexByName.keys()];
        if (names.length === 0) return NextResponse.json({ success: true, data: { existing: [], booked: [] } });

        let listId = listIdParam;
        let missionId = missionIdParam || null;

        if (listId) {
            const list = await prisma.list.findUnique({
                where: { id: listId },
                select: { id: true, missionId: true },
            });
            if (!list) {
                return NextResponse.json({ success: false, error: "Liste non trouvée" }, { status: 404 });
            }
            missionId = list.missionId;
        } else if (missionId) {
            // Creating a new list: there's no listId yet, so "same list" has no matches —
            // resolveCompanyMatches still needs *a* listId to exclude from the mission-wide
            // query; passing an id that can't match anything ("") keeps the query well-formed.
            listId = "";
        } else {
            return NextResponse.json(
                { success: false, error: "listId ou missionId requis" },
                { status: 400 }
            );
        }

        const matches = await resolveCompanyMatches({ listId, missionId, scope, normalizedNames: names, hints });
        const booked = await findClientBookedCompanyNames({
            missionId,
            normalizedNames: names.filter((n) => !matches.get(n) || matches.get(n)!.crossList),
        });

        const lists = await prisma.list.findMany({
            where: { id: { in: [...new Set([...matches.values()].map((m) => m.listId))] } },
            select: { id: true, name: true },
        });
        const listName = new Map(lists.map((l) => [l.id, l.name]));

        return NextResponse.json({
            success: true,
            data: {
                existing: [...matches.entries()].map(([name, m]) => ({
                    index: indexByName.get(name)!,
                    listName: listName.get(m.listId) ?? null,
                    sameList: !m.crossList,
                    worked: m.hasActions,
                })),
                booked: [...booked].map((name) => indexByName.get(name)!),
            },
        });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Erreur lors de la simulation";
        console.error("Import simulation error:", error);
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
