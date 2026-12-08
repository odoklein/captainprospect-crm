// Keys used to recognise the same company or person across files. No database
// access: the import screen runs them in the browser too.

export function normalizeCompanyName(value: string): string {
    return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizePersonName(value: string | null | undefined): string {
    return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizeEmail(value: string | null | undefined): string | null {
    const normalized = (value ?? "").trim().toLowerCase();
    return normalized || null;
}
