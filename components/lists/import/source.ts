import Papa from "papaparse";
import { readDelimitedTable, readWorkbook, toTable, parseDelimited, type SheetTable } from "@/lib/import/table";

export interface ImportSource {
    /** File name, or « Tableau collé ». */
    name: string;
    sheets: SheetTable[];
}

/** A message for the manager: what is wrong with the file, and what to do about it. */
export class UnreadableFile extends Error {}

export const ACCEPT = ".csv,.tsv,.txt,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_BYTES = 50 * 1024 * 1024;

export async function readSource(file: File): Promise<ImportSource> {
    if (file.size === 0) throw new UnreadableFile("Ce fichier est vide. Vérifiez qu'il s'ouvre dans Excel, puis enregistrez-le à nouveau.");
    if (file.size > MAX_BYTES) throw new UnreadableFile("Ce fichier dépasse 50 Mo. Coupez-le en deux, puis importez les deux parties dans la même liste.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b);

    // The content decides, not the extension: renamed files are common.
    if (starts(0xd0, 0xcf, 0x11, 0xe0)) {
        throw new UnreadableFile("C'est un ancien fichier Excel (.xls) ou un fichier protégé par mot de passe. Ouvrez-le dans Excel, puis choisissez Enregistrer sous et le format .xlsx, sans mot de passe.");
    }
    if (starts(0x25, 0x50, 0x44, 0x46)) throw new UnreadableFile("C'est un PDF. Demandez le tableau d'origine, en Excel ou en CSV.");
    if (starts(0x50, 0x4b)) {
        if (/\.(numbers|ods|docx|zip)$/i.test(file.name)) {
            throw new UnreadableFile("Ce format n'est pas lu. Depuis votre tableur, exportez la feuille en .xlsx ou en .csv.");
        }
        let sheets: SheetTable[];
        try {
            sheets = await readWorkbook(bytes);
        } catch {
            throw new UnreadableFile("Ce fichier Excel n'a pas pu être lu. Ouvrez-le dans Excel, enregistrez-le à nouveau en .xlsx, puis réessayez.");
        }
        return checked(file.name, sheets);
    }
    return checked(file.name, [{ name: "", table: readDelimitedTable(bytes) }]);
}

/** Cells copied from Excel or Google Sheets. */
export function readPasted(text: string): ImportSource {
    return checked("Tableau collé", [{ name: "", table: toTable(parseDelimited(text)) }]);
}

function checked(name: string, sheets: SheetTable[]): ImportSource {
    const filled = sheets.filter((s) => s.table.rows.length > 0);
    if (filled.length === 0) throw new UnreadableFile("Aucun prospect trouvé. Le fichier doit avoir une ligne de titres, puis une ligne par prospect.");
    // The biggest sheet first: « Légende » and « Feuil2 » are rarely the base.
    return { name, sheets: [...filled].sort((a, b) => b.table.rows.length - a.table.rows.length) };
}

/** « Base_prospects-nov.xlsx » to « Base prospects nov ». */
export function suggestListName(fileName: string): string {
    if (fileName === "Tableau collé") return `Import du ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`;
    return fileName.replace(/\.[a-z]+$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

/** A CSV that opens in Excel with its accents and columns. */
export function downloadCsv(fileName: string, rows: string[][]) {
    const blob = new Blob(["﻿", Papa.unparse(rows, { delimiter: ";" })], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const NF = new Intl.NumberFormat("fr-FR");
export const num = (n: number) => NF.format(n);
/** « 1 prospect », « 312 prospects ». */
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n > 1 ? many : one}`;
