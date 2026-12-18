// Display helpers of the sas screens. Pure.

/** "12:05" or "1:02:05" from seconds. */
export function formatClock(seconds: number | null | undefined): string {
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return "";
    const s = Math.floor(seconds);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Seconds from "5:12", "1:02:05" or "312"; null when empty or unreadable. */
export function parseClock(value: string): number | null {
    const t = value.trim();
    if (!t) return null;
    if (!/^\d+(:\d{1,2}){0,2}$/.test(t)) return null;
    return t.split(":").map(Number).reduce((acc, n) => acc * 60 + n, 0);
}

export function formatDateTime(iso: string | null | undefined): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
}

export function formatDay(iso: string | null | undefined): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
}
