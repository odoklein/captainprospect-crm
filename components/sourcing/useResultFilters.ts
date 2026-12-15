"use client";

import { useMemo, useState } from "react";
import { deptFromPostcode } from "@/lib/sourcing/france";
import { allSignals } from "@/lib/sourcing/intel";
import type { CrmMatch, FitGrade, LeadIntel, LeadSignal, SignalId, SourcedLead } from "@/lib/sourcing/types";
import { isMobile } from "./format";

// ============================================
// Filters of the results: one state for the filter column, the table and
// the map. Counts are taken on all results (not cross-filtered), so a facet
// never hides the size of what it would add back.
// ============================================

export type CrmFilter = "all" | "new" | "known";
export type Reach = "phone" | "mobile" | "person" | "email" | "website";
export type Sort = "fit" | "complete" | "rating" | "name";

export interface Filters {
    crm: CrmFilter;
    fit: FitGrade[];
    reach: Reach[];
    signals: SignalId[];
    sizes: string[];
    depts: string[];
    minRating: number;
    text: string;
    hideClosed: boolean;
    sort: Sort;
}

export const EMPTY_FILTERS: Filters = { crm: "all", fit: [], reach: [], signals: [], sizes: [], depts: [], minRating: 0, text: "", hideClosed: true, sort: "fit" };

const completeness = (l: SourcedLead) => l.sources.length * 3 + (l.phone ? 2 : 0) + (l.contacts.length ? 1 : 0) + (l.website ? 1 : 0);
const hasPerson = (l: SourcedLead) => l.contacts.some((c) => c.firstName || c.lastName);
const hasPersonEmail = (l: SourcedLead) => l.contacts.some((c) => (c.firstName || c.lastName) && c.email);
const sizeOf = (l: SourcedLead) => l.headcount?.trim() || "Inconnu";

function reaches(l: SourcedLead, r: Reach) {
    switch (r) {
        case "phone":
            return !!l.phone;
        case "mobile":
            return isMobile(l.phone) || l.contacts.some((c) => isMobile(c.phone));
        case "person":
            return hasPerson(l);
        case "email":
            return hasPersonEmail(l);
        case "website":
            return !!l.website;
    }
}

const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);

export function useResultFilters(leads: SourcedLead[], matches: Record<string, CrmMatch>, intel: Record<string, LeadIntel>) {
    const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);

    const signalsById = useMemo(() => {
        const m = new Map<string, LeadSignal[]>();
        for (const l of leads) m.set(l.id, allSignals(l, intel[l.id]));
        return m;
    }, [leads, intel]);

    const counts = useMemo(() => {
        const fit: Record<FitGrade, number> = { A: 0, B: 0, C: 0 };
        const reach: Record<Reach, number> = { phone: 0, mobile: 0, person: 0, email: 0, website: 0 };
        const signals: Partial<Record<SignalId, number>> = {};
        const sizes = new Map<string, number>();
        const depts = new Map<string, number>();
        let known = 0;
        let closed = 0;
        let scored = 0;
        let rated = 0;
        for (const l of leads) {
            const g = intel[l.id]?.fit?.grade;
            if (g) {
                fit[g]++;
                scored++;
            }
            if (matches[l.id]) known++;
            if (l.closed) closed++;
            if (l.rating != null) rated++;
            for (const r of Object.keys(reach) as Reach[]) if (reaches(l, r)) reach[r]++;
            for (const s of signalsById.get(l.id) ?? []) signals[s.id] = (signals[s.id] ?? 0) + 1;
            sizes.set(sizeOf(l), (sizes.get(sizeOf(l)) ?? 0) + 1);
            const d = deptFromPostcode(l.postalCode);
            if (d) depts.set(d, (depts.get(d) ?? 0) + 1);
        }
        const sizeList = [...sizes].sort((a, b) => (a[0] === "Inconnu" ? 1 : b[0] === "Inconnu" ? -1 : b[1] - a[1]));
        return {
            total: leads.length,
            fit,
            scored,
            known,
            closed,
            rated,
            reach,
            signals,
            sizes: sizeList,
            depts: [...depts].sort((a, b) => b[1] - a[1]),
            deptMap: Object.fromEntries(depts) as Record<string, number>,
        };
    }, [leads, matches, intel, signalsById]);

    const rows = useMemo(() => {
        const f = filters;
        const q = f.text.trim().toLowerCase();
        const out = leads.filter((l) => {
            if (f.crm === "new" && matches[l.id]) return false;
            if (f.crm === "known" && !matches[l.id]) return false;
            if (f.hideClosed && l.closed) return false;
            if (f.fit.length && !f.fit.includes(intel[l.id]?.fit?.grade as FitGrade)) return false;
            if (f.reach.length && !f.reach.every((r) => reaches(l, r))) return false;
            if (f.signals.length) {
                const ids = new Set((signalsById.get(l.id) ?? []).map((s) => s.id));
                if (!f.signals.every((s) => ids.has(s))) return false;
            }
            if (f.sizes.length && !f.sizes.includes(sizeOf(l))) return false;
            if (f.depts.length && !f.depts.includes(deptFromPostcode(l.postalCode) ?? "")) return false;
            if (f.minRating && (l.rating ?? 0) < f.minRating) return false;
            if (q && !`${l.name} ${l.city ?? ""} ${l.industry ?? ""} ${l.postalCode ?? ""} ${l.website ?? ""}`.toLowerCase().includes(q)) return false;
            return true;
        });
        const fitScore = (l: SourcedLead) => intel[l.id]?.fit?.score ?? -1;
        out.sort((a, b) =>
            f.sort === "name"
                ? a.name.localeCompare(b.name, "fr")
                : f.sort === "rating"
                  ? (b.rating ?? 0) - (a.rating ?? 0) || (b.reviews ?? 0) - (a.reviews ?? 0)
                  : f.sort === "fit"
                    ? fitScore(b) - fitScore(a) || completeness(b) - completeness(a)
                    : completeness(b) - completeness(a),
        );
        return out;
    }, [leads, matches, intel, filters, signalsById]);

    const active =
        filters.crm !== "all" ||
        filters.fit.length + filters.reach.length + filters.signals.length + filters.sizes.length + filters.depts.length > 0 ||
        filters.minRating > 0 ||
        !!filters.text;

    return {
        filters,
        rows,
        counts,
        active,
        signalsById,
        set: (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch })),
        toggleFit: (g: FitGrade) => setFilters((f) => ({ ...f, fit: toggle(f.fit, g) })),
        toggleReach: (r: Reach) => setFilters((f) => ({ ...f, reach: toggle(f.reach, r) })),
        toggleSignal: (s: SignalId) => setFilters((f) => ({ ...f, signals: toggle(f.signals, s) })),
        toggleSize: (s: string) => setFilters((f) => ({ ...f, sizes: toggle(f.sizes, s) })),
        toggleDept: (d: string) => setFilters((f) => ({ ...f, depts: toggle(f.depts, d) })),
        clear: () => setFilters((f) => ({ ...EMPTY_FILTERS, sort: f.sort })),
    };
}

export type ResultFilters = ReturnType<typeof useResultFilters>;
