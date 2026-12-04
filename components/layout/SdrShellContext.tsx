"use client";

// ============================================
// What the SDR shell knows that pages may show: today's end-of-day report.
// The cockpit turns it into a card ("Votre journée") instead of a blocking window.
// ============================================

import { createContext, useContext } from "react";

export interface SdrShellReport {
    /** A report is expected today. */
    required: boolean;
    submitted: boolean;
    /** Past the prompt time, owed and not sent. */
    due: boolean;
    open: () => void;
}

const SdrShellContext = createContext<{ report: SdrShellReport | null }>({ report: null });

export const SdrShellProvider = SdrShellContext.Provider;

export function useSdrShell() {
    return useContext(SdrShellContext);
}
