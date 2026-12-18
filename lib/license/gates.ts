// ============================================
// FEATURE GATES (pure, edge-safe) — which API paths a license feature switches
// off. The middleware applies this to every /api request, so a feature that is
// off answers 403 everywhere at once instead of each route remembering to ask.
// ============================================

import type { LicenseFeature } from "./resolve";

type Gate = { feature: LicenseFeature; prefix: string; writesOnly?: boolean };

export const FEATURE_GATES: Gate[] = [
    { feature: "aiAssistant", prefix: "/api/manager/assistant" },
    { feature: "agent", prefix: "/api/manager/agent" },
    // Reading the brand stays open (the login page and the settings form need it); editing is the paid feature.
    { feature: "whiteLabel", prefix: "/api/manager/brand", writesOnly: true },
    // Staffing: hours set for someone else, absences, paid days and payroll. Reads are blocked
    // too: with the feature off these records must not exist, let alone be shown.
    ...[
        "/api/hr",
        "/api/planning",
        "/api/schedule-blocks",
        "/api/sdr-absences",
        "/api/sdr-allocations",
        "/api/sdr-capacity",
        "/api/mission-plans",
        "/api/mission-month-plans",
        // The « Staffing » dashboard: days per week each client pays for, covered by planned blocks.
        "/api/manager/dashboard-projet",
    ].map((prefix): Gate => ({ feature: "staffing", prefix })),
];

const READ_METHODS = ["GET", "HEAD", "OPTIONS"];

/** The switched-off feature that blocks this request, or null. */
export function blockingFeature(path: string, method: string, features: Partial<Record<LicenseFeature, boolean>>): LicenseFeature | null {
    const isRead = READ_METHODS.includes(method.toUpperCase());
    for (const g of FEATURE_GATES) {
        if (features[g.feature] !== false) continue;
        if (g.writesOnly && isRead) continue;
        if (path === g.prefix || path.startsWith(`${g.prefix}/`)) return g.feature;
    }
    return null;
}

// Pages that only show what a switched-off feature produces. The middleware sends them to the
// role's home instead of opening a screen whose every call answers 403.
type PageGate = { feature: LicenseFeature; prefix: string; home: string };

export const PAGE_GATES: PageGate[] = [
    { feature: "staffing", prefix: "/manager/planning", home: "/manager/dashboard" },
    { feature: "staffing", prefix: "/manager/rh", home: "/manager/dashboard" },
    { feature: "staffing", prefix: "/sdr/planning", home: "/sdr/action" },
    // The SDR calendar is the planning seen by the SDR (/api/planning/me): blocks, absences, paid days.
    { feature: "staffing", prefix: "/sdr/calendar", home: "/sdr/action" },
    // « Staffing » (Clients hub): days per week each client pays for, covered by planned blocks.
    { feature: "staffing", prefix: "/manager/dashboard-projet", home: "/manager/clients" },
];

function underPrefix(path: string, prefix: string): boolean {
    return path === prefix || path.startsWith(`${prefix}/`);
}

/** True when some page gate covers this path, so the caller knows the license is worth reading. */
export function isGatedPage(path: string): boolean {
    return PAGE_GATES.some((g) => underPrefix(path, g.prefix));
}

/** Where to send a page request that a switched-off feature closes, or null to let it through. */
export function blockedPageRedirect(path: string, features: Partial<Record<LicenseFeature, boolean>>): string | null {
    for (const g of PAGE_GATES) {
        if (features[g.feature] !== false) continue;
        if (underPrefix(path, g.prefix)) return g.home;
    }
    return null;
}
