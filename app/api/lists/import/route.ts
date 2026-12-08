import { canonicalStatus } from "@/lib/statuses/catalog";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import type { ActionResult, Prisma } from "@prisma/client";
import type { DuplicateStrategy, DuplicateScope } from "@/lib/import/dedup";
import { processBatch, type BatchResult } from "@/lib/import/process";
import type { ActionColumns, ColumnMapping, ImportType } from "@/lib/import/rows";
import { readDelimitedTable } from "@/lib/import/table";
import { rowObject } from "@/lib/import/plan";
import { listReadiness } from "@/lib/lists/readiness";
import { applyActiveExclusionsToList } from "@/lib/exclusions/service";
import { ACTION_RESULT_LABELS } from "@/lib/types";

// ============================================
// LIST IMPORT API
// ============================================
// multipart/form-data: file (CSV, any encoding or delimiter), mappings (JSON), importType.
// Either: listId (add to an existing list) OR missionId + listName (create a list).
// duplicateStrategy: what to do with a company the CRM already has
//   "skip" leaves it out (company, people and past calls), "smart_merge" fills its
//   blanks and adds new people and numbers, "overwrite" takes the file's values.
// duplicateScope: "list" | "mission" — where « already has » is looked up.
// whenAlreadyWorkedOn: "skip" leaves out known companies somebody already called.
// replaceList: archive the list and import into a fresh one.
// startedAt: ISO date given by the first answer. Big files come in several requests
//   (and an interrupted import is resumed): rows created since then belong to this
//   import, not to « what the CRM already had ».
//
// Answers NDJSON: {type:"list"} once the list exists, {type:"progress", processed}
// after each batch that is fully written, then {type:"done"} or {type:"error", processed}.
// ============================================

const BATCH_SIZE = 1000;

export async function POST(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions);

        if (!session || session.user.role !== "MANAGER") {
            return NextResponse.json(
                { success: false, error: "Non autorisé" },
                { status: 401 }
            );
        }

        // Accept multipart/form-data only (no JSON body) to avoid loading full CSV in memory
        const contentType = req.headers.get("content-type") ?? "";
        if (!contentType.includes("multipart/form-data")) {
            return NextResponse.json(
                { success: false, error: "Content-Type doit être multipart/form-data" },
                { status: 400 }
            );
        }

        const formData = await req.formData();
        const file = formData.get("file") as File | null;
        const listIdParam = formData.get("listId") as string | null;
        const missionIdParam = formData.get("missionId") as string | null;
        const listName = formData.get("listName") as string | null;
        const mappingsStr = formData.get("mappings") as string | null;
        const importType: ImportType = formData.get("importType") === "companies-only" ? "companies-only" : "companies-contacts";
        const importActionsStr = formData.get("importActions") as string | null;
        const actionColumnMappingStr = formData.get("actionColumnMapping") as string | null;
        const actionColumnModeStr = formData.get("actionColumnMode") as string | null;
        const actionColumnGroupsStr = formData.get("actionColumnGroups") as string | null;
        const statusMappingsStr = formData.get("statusMappings") as string | null;
        const channelMappingsStr = formData.get("channelMappings") as string | null;
        const whenAlreadyWorkedOn = (formData.get("whenAlreadyWorkedOn") as string) || "add_anyway";
        const assignedSdrIdParam = (formData.get("assignedSdrId") as string | null)?.trim() || null;

        const duplicateStrategyRaw = (formData.get("duplicateStrategy") as string | null) || "smart_merge";
        const duplicateStrategy: DuplicateStrategy = (
            ["smart_merge", "skip", "overwrite"] as const
        ).includes(duplicateStrategyRaw as DuplicateStrategy)
            ? (duplicateStrategyRaw as DuplicateStrategy)
            : "smart_merge";
        const duplicateScope: DuplicateScope =
            (formData.get("duplicateScope") as string | null) === "mission" ? "mission" : "list";
        const startedAtRaw = new Date(String(formData.get("startedAt") ?? ""));
        const startedAt = Number.isNaN(startedAtRaw.getTime()) ? new Date() : startedAtRaw;
        const replaceList = (formData.get("replaceList") as string | null) === "true";

        if (!file || !mappingsStr) {
            return NextResponse.json(
                { success: false, error: "Données manquantes (file, mappings)" },
                { status: 400 }
            );
        }
        const addToExistingList = !!listIdParam?.trim();
        if (addToExistingList) {
            if (!listIdParam?.trim()) {
                return NextResponse.json(
                    { success: false, error: "listId requis pour ajouter à une liste existante" },
                    { status: 400 }
                );
            }
        } else {
            if (!missionIdParam?.trim() || !listName?.trim()) {
                return NextResponse.json(
                    { success: false, error: "Données manquantes (missionId et listName pour une nouvelle liste)" },
                    { status: 400 }
                );
            }
        }

        let mappings: ColumnMapping[];
        try {
            mappings = JSON.parse(mappingsStr) as ColumnMapping[];
        } catch {
            return NextResponse.json(
                { success: false, error: "mappings invalide (JSON attendu)" },
                { status: 400 }
            );
        }

        const importActions = importActionsStr === "true";
        let actionColumnMapping = null as ActionColumns | null;
        let actionColumnMode: "single" | "multi-column" = "single";
        let actionColumnGroups: ActionColumns[] = [];
        let statusMappings: { csvValue: string; actionResult: ActionResult; count: number }[] = [];
        let channelMappings: { csvValue: string; channel: "CALL" | "EMAIL" | "LINKEDIN"; count: number }[] = [];

        if (actionColumnMappingStr) {
            try {
                actionColumnMapping = JSON.parse(actionColumnMappingStr) as typeof actionColumnMapping;
            } catch {
                actionColumnMapping = null;
            }
        }
        if (statusMappingsStr) {
            try {
                statusMappings = (JSON.parse(statusMappingsStr) as typeof statusMappings)
                    .filter((m) => m.actionResult in ACTION_RESULT_LABELS)
                    .map((m) => ({ ...m, actionResult: canonicalStatus(m.actionResult) as ActionResult }));
            } catch {
                statusMappings = [];
            }
        }
        if (channelMappingsStr) {
            try {
                channelMappings = JSON.parse(channelMappingsStr) as typeof channelMappings;
            } catch {
                channelMappings = [];
            }
        }
        if (actionColumnModeStr === "multi-column") {
            actionColumnMode = "multi-column";
        }
        if (actionColumnGroupsStr) {
            try {
                const parsed = JSON.parse(actionColumnGroupsStr) as ActionColumns[];
                actionColumnGroups = Array.isArray(parsed) ? parsed : [];
            } catch {
                actionColumnGroups = [];
            }
        }

        let assignedSdrId = session.user.id;
        if (assignedSdrIdParam) {
            const assignee = await prisma.user.findFirst({
                where: {
                    id: assignedSdrIdParam,
                    isActive: true,
                    role: { in: ["SDR", "BUSINESS_DEVELOPER"] },
                },
                select: { id: true },
            });
            if (!assignee) {
                return NextResponse.json(
                    { success: false, error: "SDR d'assignation invalide" },
                    { status: 400 }
                );
            }
            assignedSdrId = assignee.id;
        }

        // Read before creating anything: an unreadable file must not leave an empty list behind.
        const table = readDelimitedTable(new Uint8Array(await file.arrayBuffer()));
        const nameColumns = mappings.filter((m) => m.targetField === "company.name").map((m) => m.csvColumn);
        if (table.rows.length === 0) {
            return NextResponse.json({ success: false, error: "Le fichier ne contient aucune ligne." }, { status: 400 });
        }
        if (!nameColumns.some((c) => table.headers.includes(c))) {
            return NextResponse.json(
                { success: false, error: "Aucune colonne du fichier ne donne le nom de la société." },
                { status: 400 }
            );
        }

        const importConfig = {
            importType,
            mappings,
            reader: 2,
            importedAt: new Date().toISOString(),
            actionHistory: { importActions, actionColumnMapping, actionColumnMode, actionColumnGroups, statusMappings, channelMappings },
        };

        let list: { id: string; missionId: string };
        let missionId: string;
        let replacedListId: string | null = null;

        if (addToExistingList) {
            const existingList = await prisma.list.findUnique({
                where: { id: listIdParam!.trim() },
                select: { id: true, missionId: true, name: true },
            });
            if (!existingList) {
                return NextResponse.json(
                    { success: false, error: "Liste existante non trouvée" },
                    { status: 404 }
                );
            }

            if (replaceList) {
                // "Clean Replace": archive the old list (kept for history, no longer active)
                // and import into a brand-new list instead of touching its rows in place.
                const created = await prisma.list.create({
                    data: {
                        name: existingList.name,
                        type: "CLIENT",
                        source: "CSV Import (remplacement)",
                        missionId: existingList.missionId,
                        importConfig: { ...importConfig, replacedListId: existingList.id } as unknown as Prisma.InputJsonObject,
                    },
                    select: { id: true, missionId: true },
                });
                await prisma.list.update({
                    where: { id: existingList.id },
                    data: { isArchived: true, isActive: false, archivedAt: new Date() },
                });
                list = created;
                missionId = existingList.missionId;
                replacedListId = existingList.id;
            } else {
                list = existingList;
                missionId = existingList.missionId;
            }
        } else {
            const mission = await prisma.mission.findUnique({
                where: { id: missionIdParam! },
            });
            if (!mission) {
                return NextResponse.json(
                    { success: false, error: "Mission non trouvée" },
                    { status: 404 }
                );
            }
            missionId = missionIdParam!;
            const created = await prisma.list.create({
                data: {
                    name: listName!,
                    type: "CLIENT",
                    source: "CSV Import",
                    missionId,
                    importConfig: importConfig as unknown as Prisma.InputJsonObject,
                },
            });
            list = created;
        }

        const totals: Omit<BatchResult, "errors"> & { errors: string[] } = {
            companiesCreated: 0, companiesUpdated: 0, companiesSkipped: 0, companiesSkippedBooked: 0,
            contactsCreated: 0, contactsUpdated: 0, contactsSkipped: 0, actionsCreated: 0, errors: [],
        };
        const hasStatusColumn =
            actionColumnMode === "multi-column"
                ? actionColumnGroups.some((g) => Boolean(g.statusColumn))
                : Boolean(actionColumnMapping?.statusColumn);
        const history =
            importActions && hasStatusColumn && statusMappings.length > 0
                ? {
                      columns: actionColumnMapping,
                      groups: actionColumnMode === "multi-column" ? actionColumnGroups : [],
                      statuses: statusMappings,
                      channels: channelMappings,
                      sdrId: assignedSdrId,
                  }
                : null;

        const encoder = new TextEncoder();
        const stream = new ReadableStream({
            async start(controller) {
                // The browser may be gone (closed tab): the import still finishes.
                const send = (obj: object) => {
                    try {
                        controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
                    } catch {
                        // nobody is listening any more
                    }
                };
                let processed = 0;
                try {
                    send({ type: "list", listId: list.id, replacedListId, startedAt: startedAt.toISOString() });
                    for (let from = 0; from < table.rows.length; from += BATCH_SIZE) {
                        const rows = table.rows.slice(from, from + BATCH_SIZE).map((cells, i) => ({
                            line: table.lines[from + i],
                            row: rowObject(table.headers, cells),
                        }));
                        const { errors, ...counts } = await processBatch(rows, {
                            listId: list.id,
                            missionId,
                            mappings,
                            importType,
                            strategy: duplicateStrategy,
                            scope: duplicateScope,
                            skipWorked: whenAlreadyWorkedOn === "skip",
                            startedAt,
                            history,
                        });
                        for (const key of Object.keys(counts) as (keyof typeof counts)[]) totals[key] += counts[key];
                        totals.errors.push(...errors);
                        processed += rows.length;
                        send({ type: "progress", percent: Math.round((processed / table.rows.length) * 100), processed });
                    }

                    // Re-arm every "ne plus contacter" rule that reaches this
                    // list. Without this pass a re-upload of the same CSV puts
                    // an excluded company straight back into the SDR queue,
                    // since the freshly created rows carry no action history.
                    let exclusionsApplied = { companies: 0, contacts: 0 };
                    let exclusionsFailed = false;
                    try {
                        exclusionsApplied = await applyActiveExclusionsToList(list.id);
                    } catch (err) {
                        // An import that succeeded must not be reported as failed
                        // because of this pass — but it must be loud, since the
                        // consequence is prospects being called again.
                        exclusionsFailed = true;
                        console.error("Exclusion re-apply after import failed:", err);
                    }

                    send({
                        type: "done",
                        data: {
                            ...totals,
                            listId: list.id,
                            missionId,
                            replacedListId,
                            startedAt: startedAt.toISOString(),
                            exclusionsApplied,
                            exclusionsFailed,
                            errors: totals.errors.length,
                            errorDetails: totals.errors.slice(0, 50),
                            readiness: await listReadiness(list.id).catch(() => null),
                        },
                    });
                } catch (err: unknown) {
                    const message = err instanceof Error ? err.message : "Erreur lors de l'import";
                    console.error("List import error:", err);
                    const { errors: _errors, ...counts } = totals;
                    send({ type: "error", error: message, processed, data: { ...counts, listId: list.id, missionId, replacedListId, startedAt: startedAt.toISOString() } });
                } finally {
                    try {
                        controller.close();
                    } catch {
                        // already closed by the browser
                    }
                }
            },
        });

        return new Response(stream, {
            headers: { "Content-Type": "application/x-ndjson" },
        });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Erreur lors de l'import";
        console.error("List import error:", error);
        return NextResponse.json(
            { success: false, error: message },
            { status: 500 }
        );
    }
}
