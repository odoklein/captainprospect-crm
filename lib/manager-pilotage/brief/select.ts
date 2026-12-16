// Which vault calls the brief reads, in which order, in which batches. Pure.
//
//   eligible   a transcript, a CRM mission link, ≥ MIN_TALK_SEC of call
//   order      calls that ended in RDV first, then the longest
//   caps       MAX_CALLS calls, MAX_TOTAL_CHARS of transcript in all; the rest
//              is skipped and counted (the brief says how many)
//   batches    per mission, packed up to BATCH_CHARS per model call

export const MIN_TALK_SEC = 45;
export const MAX_CALLS = 400;
export const MAX_TOTAL_CHARS = 1_600_000;
export const MAX_TRANSCRIPT_CHARS = 30_000;
export const BATCH_CHARS = 90_000;

export interface ListedCall {
    id: string;
    durationSec: number;
    hasTranscript: boolean;
    missionId: string | null;
    result: string | null;
    sdrUserId: string | null;
}

export function eligible<T extends ListedCall>(calls: T[]): T[] {
    return calls.filter((c) => c.hasTranscript && !!c.missionId && c.durationSec >= MIN_TALK_SEC);
}

export function prioritise<T extends ListedCall>(calls: T[]): T[] {
    return [...calls].sort((a, b) => Number(b.result === "MEETING_BOOKED") - Number(a.result === "MEETING_BOOKED") || b.durationSec - a.durationSec || a.id.localeCompare(b.id));
}

export interface ReadCall {
    id: string;
    missionId: string;
    sdrUserId: string | null;
    durationSec: number;
    result: string | null;
    actionId: string | null;
    /** « SDR : … / PROSPECT : … » lines, capped. */
    text: string;
}

/** Keeps calls in priority order until the character budget is spent. */
export function capByChars(calls: ReadCall[], maxChars = MAX_TOTAL_CHARS): { kept: ReadCall[]; skipped: number } {
    const kept: ReadCall[] = [];
    let total = 0;
    let skipped = 0;
    for (const c of calls) {
        if (total + c.text.length > maxChars) {
            skipped += 1;
            continue;
        }
        total += c.text.length;
        kept.push(c);
    }
    return { kept, skipped };
}

export interface Segment {
    speaker: string;
    text: string;
}

const SPEAKER: Record<string, string> = { SDR: "SDR", PROSPECT: "PROSPECT", AGENT: "SDR" };

/** Speaker turns as lines, consecutive turns of the same speaker merged; raw text otherwise. */
export function renderTranscript(segments: Segment[] | null, raw: string | null, max = MAX_TRANSCRIPT_CHARS): string {
    let text = "";
    if (segments && segments.length) {
        const lines: string[] = [];
        let last = "";
        for (const s of segments) {
            const who = SPEAKER[s.speaker] ?? "?";
            const t = s.text.replace(/\s+/g, " ").trim();
            if (!t) continue;
            if (who === last && lines.length) lines[lines.length - 1] += ` ${t}`;
            else lines.push(`${who} : ${t}`);
            last = who;
        }
        text = lines.join("\n");
    } else if (raw) {
        text = raw.replace(/[ \t]+/g, " ").trim();
    }
    return text.length > max ? `${text.slice(0, max)}\n[… transcription coupée]` : text;
}

/** Per mission, calls packed into batches of at most `budget` characters (one oversized call = one batch). */
export function batchByMission(calls: ReadCall[], budget = BATCH_CHARS): Map<string, ReadCall[][]> {
    const out = new Map<string, ReadCall[][]>();
    for (const c of calls) {
        const batches = out.get(c.missionId) ?? [];
        const last = batches[batches.length - 1];
        const size = last ? last.reduce((s, x) => s + x.text.length, 0) : 0;
        if (last && size + c.text.length <= budget) last.push(c);
        else batches.push([c]);
        out.set(c.missionId, batches);
    }
    return out;
}

/** « USER: » / « EXTERNAL: » (Kavkom, call enrichment) → the vault's speaker lines. */
export function crmTranscriptText(raw: string): string {
    return raw
        .replace(/\r/g, "")
        .replace(/^\s*Conversation\s*:\s*/i, "")
        .replace(/\s*\bUSER\s*:\s*/g, "\nSDR : ")
        .replace(/\s*\bEXTERNAL\s*:\s*/g, "\nPROSPECT : ")
        .replace(/[ \t]+/g, " ")
        .trim();
}
