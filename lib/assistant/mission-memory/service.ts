/**
 * Versioned mission memory, database side. Rows are only ever added. The table
 * comes with its own migration: while it is missing, reads answer an empty,
 * `degraded` memory and writes say why they cannot be saved.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { CreateFolderChangeBody, FolderChangesResponse } from "../api-contract";
import { AssistantAccessError, touchFolder } from "../folders/service";
import type { Viewer } from "../folders/rules";
import { optional } from "../store/missing";
import { checkChange, isMemorySection, type MemoryChange, type MemorySectionId } from "./logic";

const UNAVAILABLE = "La mémoire de la mission n'est pas encore activée sur cette instance : applique la migration 20261208100000_add_assistant_mission_memory.";

const SELECT = {
    id: true,
    section: true,
    version: true,
    content: true,
    note: true,
    effectiveOn: true,
    createdAt: true,
    createdBy: { select: { name: true } },
} as const;

type Row = Prisma.AssistantFolderChangeGetPayload<{ select: typeof SELECT }>;

function toChange(row: Row): MemoryChange | null {
    if (!isMemorySection(row.section)) return null;
    return {
        id: row.id,
        section: row.section,
        version: row.version,
        content: row.content,
        note: row.note,
        effectiveOn: row.effectiveOn.toISOString().slice(0, 10),
        createdAt: row.createdAt.toISOString(),
        authorName: row.createdBy?.name ?? null,
    };
}

/** Every version of every card; null when the table is missing. */
export async function readFolderChanges(folderId: string): Promise<MemoryChange[] | null> {
    const rows = await optional<Row[] | null>(
        "mission_memory.list",
        () => prisma.assistantFolderChange.findMany({ where: { folderId }, orderBy: [{ section: "asc" }, { version: "asc" }], select: SELECT }),
        null,
    );
    return rows ? rows.map(toChange).filter((c): c is MemoryChange => c !== null) : null;
}

async function requireClientFolder(folderId: string): Promise<{ id: string; clientId: string }> {
    const folder = await optional(
        "mission_memory.folder",
        () => prisma.assistantFolder.findUnique({ where: { id: folderId }, select: { id: true, clientId: true } }),
        null,
    );
    if (!folder) throw new AssistantAccessError("Dossier introuvable.", 404);
    if (!folder.clientId) throw new AssistantAccessError("La mémoire de mission existe seulement dans le dossier d'un client.", 400);
    return { id: folder.id, clientId: folder.clientId };
}

/** What the CRM already knows, offered as a first version of the empty cards. */
async function suggestionsFor(clientId: string): Promise<Partial<Record<MemorySectionId, string>>> {
    const mission = await prisma.mission.findFirst({
        where: { clientId, isActive: true },
        orderBy: { startDate: "desc" },
        select: {
            objective: true,
            targetMeetings: true,
            campaigns: { where: { isActive: true }, orderBy: { createdAt: "desc" }, take: 1, select: { icp: true, pitch: true } },
        },
    });
    if (!mission) return {};
    const campaign = mission.campaigns[0];
    const objectifs = [mission.objective?.trim(), mission.targetMeetings ? `Objectif : ${mission.targetMeetings} RDV` : null].filter(Boolean).join("\n");
    return {
        ...(objectifs ? { objectifs } : {}),
        ...(campaign?.icp?.trim() ? { ciblage: campaign.icp.trim() } : {}),
        ...(campaign?.pitch?.trim() ? { discours: campaign.pitch.trim() } : {}),
    };
}

export async function listFolderChanges(folderId: string): Promise<FolderChangesResponse> {
    const folder = await requireClientFolder(folderId);
    const [changes, suggestions] = await Promise.all([readFolderChanges(folder.id), suggestionsFor(folder.clientId)]);
    return { items: changes ?? [], suggestions, ...(changes ? {} : { degraded: true }) };
}

/** Adds the next version of a card. `baseVersion` is the version the manager was reading. */
export async function addFolderChange(folderId: string, body: CreateFolderChangeBody, viewer: Viewer): Promise<MemoryChange> {
    const folder = await requireClientFolder(folderId);
    const changes = await readFolderChanges(folder.id);
    if (!changes) throw new AssistantAccessError(UNAVAILABLE, 503);

    const latest = changes.filter((c) => c.section === body.section).sort((a, b) => b.version - a.version)[0] ?? null;
    const stale = () => new AssistantAccessError("Un autre manager vient de modifier cette carte. Ferme le panneau, relis la nouvelle version, puis recommence.", 400);
    if ((latest?.version ?? 0) !== body.baseVersion) throw stale();

    const errors = checkChange({ section: body.section, content: body.content, note: body.note ?? "", effectiveOn: body.effectiveOn }, latest);
    const firstError = Object.values(errors)[0];
    if (firstError) throw new AssistantAccessError(firstError, 400);

    try {
        const row = await prisma.assistantFolderChange.create({
            data: {
                folderId: folder.id,
                section: body.section,
                version: body.baseVersion + 1,
                content: body.content.trim(),
                note: body.note?.trim() || null,
                effectiveOn: new Date(`${body.effectiveOn}T00:00:00Z`),
                createdById: viewer.id,
            },
            select: SELECT,
        });
        await touchFolder(folder.id);
        return toChange(row) as MemoryChange;
    } catch (error) {
        // Two managers saved the same version at once: the unique index keeps the first.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw stale();
        throw error;
    }
}
