// A quote in the brief must be words actually said on that call. Pure.
// Compared after folding case, accents, punctuation and spaces, so a model
// that fixes an apostrophe or a comma still matches; anything it rewrote does not.

export const MIN_QUOTE_CHARS = 8;
export const MAX_QUOTE_CHARS = 240;

export function fold(text: string): string {
    return text
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[’'`´"«»“”.,;:!?()[\]…\-–—]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/** The quote, trimmed and stripped of surrounding quote marks, if it is in the transcript; else null. */
export function verifyQuote(quote: string | null | undefined, transcript: string): string | null {
    if (!quote) return null;
    let q = quote.replace(/\s+/g, " ").trim().replace(/^[«"“'\s]+|[»"”'\s]+$/g, "");
    // Speaker prefixes the model may copy from the transcript lines.
    q = q.replace(/^(SDR|PROSPECT)\s*:\s*/i, "");
    if (q.length < MIN_QUOTE_CHARS) return null;
    const folded = fold(q);
    if (!folded || !fold(transcript).includes(folded)) return null;
    return q.length > MAX_QUOTE_CHARS ? `${q.slice(0, MAX_QUOTE_CHARS - 1)}…` : q;
}
