import { briefColumns, readSmartPick, type PickForm, type PickKey } from "./smart";

/**
 * The columns of a meetings file, read by the small model. Null when it could
 * not answer: the window keeps its own first guess.
 */
export async function pickColumns(form: PickForm, headers: string[], rows: Record<string, string>[]): Promise<Partial<Record<PickKey, string>> | null> {
    try {
        const res = await fetch("/api/import/smart-map", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ task: "pick", form, columns: briefColumns(headers, rows.map((r) => headers.map((h) => r[h] ?? ""))) }),
        });
        const body = (await res.json().catch(() => null)) as { success?: boolean; data?: { ai?: boolean; fields?: Record<string, unknown> } } | null;
        if (!res.ok || !body?.success || !body.data?.ai) return null;
        return readSmartPick(form, headers, body.data.fields);
    } catch {
        return null;
    }
}
