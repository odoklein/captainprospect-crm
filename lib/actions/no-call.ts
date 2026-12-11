// ============================================
// ACTIONS WITHOUT A CALL — rows written on the CALL channel that no phone call
// produced: prospects classified « Hors cible » in bulk from the table, RDV
// imported from a file. They keep their result (the prospect is out of target,
// the RDV exists) but they are not calls: no call count, no joint, no daily
// goal, no « RDV pris » of the week counts them.
//
// No column marks them (no migration): their note starts with NO_CALL_PREFIX.
// Write the note with noCallNote(); filter with countsAsCallWhere() in Prisma,
// isNoCallNote() in memory.
// ============================================

import type { Prisma } from "@prisma/client";

export const NO_CALL_PREFIX = "Sans appel : ";

/** The note of an action recorded without a call: the prefix, then the reason or the original note. */
export function noCallNote(text: string): string {
    return `${NO_CALL_PREFIX}${text}`.slice(0, 500);
}

export function isNoCallNote(note: string | null | undefined): boolean {
    return !!note && note.startsWith(NO_CALL_PREFIX);
}

/**
 * Prisma filter: the actions that are real calls. A NULL note must stay in, and
 * NOT (note LIKE …) is NULL for a NULL note in SQL, hence the OR.
 */
export function countsAsCallWhere(): Prisma.ActionWhereInput {
    return { OR: [{ note: null }, { NOT: { note: { startsWith: NO_CALL_PREFIX } } }] };
}
