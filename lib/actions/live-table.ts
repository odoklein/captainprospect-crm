import { createHash } from "node:crypto";

// ============================================
// LIVE TABLE — what the Prospection screen asks for every 30 s.
// The first answer holds every row; the next ones only what was added, edited or
// removed since. `Action` has no updatedAt, so each row is compared by a hash of
// what the table shows: an edited note or a deleted call is seen like a new one.
//
// The server remembers the row hashes of the last tables it sent, under the
// version it gave the client. Forgotten (restart, other instance): full table again.
// ============================================

export interface LiveRow {
    id: string;
}

export type LiveTableAnswer<R extends LiveRow> =
    | { version: string; full: true; rows: R[] }
    | { version: string; full: false; changed: R[]; removed: string[] };

const REMEMBERED_TABLES = 50;
const tables = new Map<string, Map<string, string>>();

const digest = (text: string) => createHash("sha1").update(text).digest("base64url").slice(0, 16);

function remember(version: string, hashes: Map<string, string>) {
    tables.delete(version);
    tables.set(version, hashes);
    const oldest = tables.keys().next().value;
    if (tables.size > REMEMBERED_TABLES && oldest !== undefined) tables.delete(oldest);
}

export function liveTableAnswer<R extends LiveRow>(rows: R[], known: string | null): LiveTableAnswer<R> {
    const hashes = new Map(rows.map((r) => [r.id, digest(JSON.stringify(r))]));
    const version = digest([...hashes].map(([id, h]) => `${id}:${h}`).join("|"));
    const before = known ? tables.get(known) : undefined;
    remember(version, hashes);
    if (!before) return { version, full: true, rows };
    return {
        version,
        full: false,
        changed: rows.filter((r) => before.get(r.id) !== hashes.get(r.id)),
        removed: [...before.keys()].filter((id) => !hashes.has(id)),
    };
}
