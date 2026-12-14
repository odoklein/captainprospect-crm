// The note of a RDV saved twice (see sameRdv.ts). Pure: no database.

/** Machine notes that a note written by the SDR replaces. */
export const PLACEHOLDER_NOTE = /^(RDV planifié via calendrier[\s\S]*|Rendez-vous planifié)$/;

/** The SDR's own words win over a machine note; two notes of the SDR are both kept. */
export function mergeSameRdvNote(previous: string | null | undefined, next: string | null | undefined): string | null {
    const prev = previous?.trim() || "";
    const fresh = next?.trim() || "";
    if (!fresh || fresh === prev || PLACEHOLDER_NOTE.test(fresh)) return prev || fresh || null;
    if (!prev || PLACEHOLDER_NOTE.test(prev) || fresh.includes(prev)) return fresh;
    if (prev.includes(fresh)) return prev;
    return `${prev}\n${fresh}`;
}
