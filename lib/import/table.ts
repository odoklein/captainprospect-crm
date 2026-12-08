/**
 * Reading a prospect file into a table. One reader for the import screen and
 * the import API: if they disagreed on what a line is, the screen would promise
 * rows the server never sees.
 *
 * - Encoding: UTF-8, UTF-16 (Excel « Texte Unicode ») or Windows-1252, the
 *   encoding Excel still writes in France when you pick plain « CSV ».
 * - Quoted cells may hold line breaks, delimiters and doubled quotes.
 * - Title lines above the headers are skipped; a file with no header line gets
 *   « Colonne 1, Colonne 2… » and keeps its first prospect.
 */

import Papa from "papaparse";

export interface ImportTable {
    /** Unique, never empty. */
    headers: string[];
    rows: string[][];
    /** Line of each row in the original file (1-based), to find it again. */
    lines: number[];
    /** The file had no header line: names were made up. */
    headerless: boolean;
}

/** Bytes to text, whatever the spreadsheet saved. */
export function decodeBytes(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
    const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(body);
    } catch {
        return new TextDecoder("windows-1252").decode(body);
    }
}

const DELIMITERS = [";", ",", "\t", "|"];

/** The delimiter that gives the most columns, the same number on every line. */
export function detectDelimiter(text: string): string {
    let best = ",";
    let bestScore = 0;
    for (const delimiter of DELIMITERS) {
        const { data } = Papa.parse<string[]>(text.slice(0, 200_000), { delimiter, preview: 20, skipEmptyLines: "greedy" });
        const widths = data.map((r) => r.length).filter((n) => n > 1);
        if (widths.length === 0) continue;
        const counts = new Map<number, number>();
        for (const w of widths) counts.set(w, (counts.get(w) ?? 0) + 1);
        const [width, agree] = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
        const score = (agree / data.length) * 100 + Math.min(width, 50);
        if (score > bestScore) {
            bestScore = score;
            best = delimiter;
        }
    }
    return best;
}

export function parseDelimited(text: string, delimiter = detectDelimiter(text)): string[][] {
    const parsed = Papa.parse<string[]>(text, { delimiter, skipEmptyLines: false });
    // A quote opened and never closed swallows the rest of the file: read the
    // quotes as plain characters instead of losing every line after it.
    if (parsed.errors.some((e) => e.code === "MissingQuotes")) {
        return Papa.parse<string[]>(text, { delimiter, quoteChar: "\u0000", skipEmptyLines: false }).data.map((row) =>
            row.map((cell) => cell.replace(/^\s*"|"\s*$/g, "")),
        );
    }
    return parsed.data;
}

const LOOKS_LIKE_DATA = [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, /^\+?[\d\s().-]{9,}$/, /^https?:\/\//i];

function isData(cell: string): boolean {
    return LOOKS_LIKE_DATA.some((re) => re.test(cell.trim()));
}

/** « Téléphone » twice becomes « Téléphone » and « Téléphone (2) »: cells are stored by header. */
export function uniqueHeaders(raw: string[]): string[] {
    const used = new Set<string>();
    return raw.map((value, i) => {
        const base = value.replace(/\s+/g, " ").trim() || `Colonne ${i + 1}`;
        let name = base;
        for (let n = 2; used.has(name); n++) name = `${base} (${n})`;
        used.add(name);
        return name;
    });
}

/** Grid to table: finds the header line, drops empty lines, columns and title lines. */
export function toTable(grid: string[][]): ImportTable {
    const numbered = grid
        .map((cells, i) => ({ cells: cells.map((c) => (c ?? "").trim()), line: i + 1 }))
        .filter((r) => r.cells.some(Boolean));
    if (numbered.length === 0) return { headers: [], rows: [], lines: [], headerless: false };

    const width = Math.max(...numbered.slice(0, 50).map((r) => r.cells.length));
    // A title (« Export du 12/11 ») fills one cell of a table that has several.
    let at = 0;
    if (width > 1) {
        while (at < Math.min(numbered.length - 1, 10) && numbered[at].cells.filter(Boolean).length < 2) at++;
        if (numbered[at].cells.filter(Boolean).length < 2) at = 0;
    }
    const headerless = numbered[at].cells.some(isData);
    const head = headerless ? [] : numbered[at].cells;
    const body = numbered.slice(headerless ? at : at + 1);
    const total = Math.max(head.length, ...body.slice(0, 2000).map((r) => r.cells.length), 0);

    // A column with neither title nor value is only spreadsheet padding.
    const keep = Array.from({ length: total }, (_, i) => i).filter((i) => head[i] || body.some((r) => r.cells[i]));
    return {
        headers: uniqueHeaders(keep.map((i) => head[i] ?? "")),
        rows: body.map((r) => keep.map((i) => r.cells[i] ?? "")),
        lines: body.map((r) => r.line),
        headerless,
    };
}

export function readDelimitedTable(bytes: Uint8Array): ImportTable {
    return toTable(parseDelimited(decodeBytes(bytes)));
}

/** One spreadsheet cell as the text people see in it. */
export function cellText(value: unknown): string {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 10 }) : "";
    if (typeof value === "boolean") return value ? "Oui" : "Non";
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return "";
        const [day, time] = value.toISOString().split("T");
        const [y, m, d] = day.split("-");
        const hour = time.slice(0, 5);
        return `${d}/${m}/${y}${hour === "00:00" ? "" : ` ${hour}`}`;
    }
    if (typeof value === "object") {
        const v = value as Record<string, unknown>;
        if (Array.isArray(v.richText)) return (v.richText as { text?: unknown }[]).map((r) => String(r.text ?? "")).join("");
        if ("result" in v) return cellText(v.result);
        if ("text" in v) return cellText(v.text);
    }
    return "";
}

export interface SheetTable {
    name: string;
    table: ImportTable;
}

/** Every sheet of an .xlsx that holds at least one line of data, in order. */
export async function readWorkbook(bytes: Uint8Array): Promise<SheetTable[]> {
    const mod = await import("exceljs");
    const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const sheets: SheetTable[] = [];
    workbook.eachSheet((sheet) => {
        const grid: string[][] = [];
        sheet.eachRow({ includeEmpty: true }, (row) => {
            const values = Array.isArray(row.values) ? row.values.slice(1) : [];
            grid.push(Array.from(values, cellText));
        });
        const table = toTable(grid);
        if (table.rows.length > 0) sheets.push({ name: sheet.name, table });
    });
    return sheets;
}

/**
 * Back to CSV (UTF-8, commas), cut into several files: serverless hosts refuse
 * uploads over 4 MB and stop a request that runs too long.
 */
export function toCsvChunks(headers: string[], rows: string[][], maxBytes = 3.5 * 1024 * 1024, maxRows = 5000): { csv: string; rows: number }[] {
    const head = Papa.unparse([headers], { newline: "\n" });
    const size = (s: string) => new TextEncoder().encode(s).length + 1;
    const base = size(head);
    const chunks: { csv: string; rows: number }[] = [];
    let lines: string[] = [];
    let bytes = base;
    const flush = () => {
        if (lines.length === 0) return;
        chunks.push({ csv: [head, ...lines].join("\n"), rows: lines.length });
        lines = [];
        bytes = base;
    };
    for (const row of rows) {
        const line = Papa.unparse([row], { newline: "\n" });
        const n = size(line);
        if (lines.length >= maxRows || (lines.length > 0 && bytes + n > maxBytes)) flush();
        lines.push(line);
        bytes += n;
    }
    flush();
    return chunks;
}
