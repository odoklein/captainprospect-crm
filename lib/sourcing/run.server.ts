import { runMaps } from "./deep.server";
import { mergeLeads } from "./merge";
import { gmapsEngine, providersStatus, resolveFrenchArea, searchAnnuaire, searchApollo } from "./providers.server";
import type { SourcedLead, SourceId, SourcingQuery } from "./types";

// ============================================
// SOURCING RUNS (server only): the synchronous sources as one function, used
// by POST /api/prospects/sourcing/search and by the « veilles » that re-run a
// saved search without a browser.
// ============================================

export async function searchSync(source: "annuaire" | "apollo", query: SourcingQuery): Promise<{ leads: SourcedLead[]; warnings: string[] }> {
    const leads: SourcedLead[] = [];
    const warnings: string[] = [];
    // The registry is free: deep runs simply read further down its ranking.
    const depth = query.depth ?? "standard";
    const registryCap = depth === "max" ? { perSearch: 1000, maxPages: 40 } : depth === "deep" ? { perSearch: 500, maxPages: 20 } : null;

    for (const location of query.locations) {
        if (source === "annuaire") {
            const area = await resolveFrenchArea(location);
            if (!area) {
                warnings.push(`« ${location} » introuvable en France (le registre ne couvre que la France)`);
                continue;
            }
            for (const activity of query.activities) {
                try {
                    leads.push(
                        ...(await searchAnnuaire({
                            activity,
                            area,
                            perSearch: registryCap?.perSearch ?? query.perSearch,
                            maxPages: registryCap?.maxPages,
                            activeOnly: query.activeOnly,
                            headcount: query.headcount,
                        })),
                    );
                } catch (e) {
                    warnings.push(`${activity.label}, ${location} : ${e instanceof Error ? e.message : "échec"}`);
                }
            }
        } else {
            for (const activity of query.activities) {
                try {
                    leads.push(...(await searchApollo({ activity, location, perSearch: depth === "standard" ? query.perSearch : 100 })));
                } catch (e) {
                    warnings.push(`${activity.label}, ${location} : ${e instanceof Error ? e.message : "échec"}`);
                }
            }
        }
    }
    return { leads, warnings };
}

/** A veille never spends more than this on Google Maps in one run. */
export const WATCH_CREDIT_CAP = 600;

/** Every configured source of a saved search, merged. Maps only on the Serper engine (it streams; Apify runs are async). */
export async function runAllSources(query: SourcingQuery, sources: SourceId[], opts: { timeoutMs?: number } = {}): Promise<{ leads: SourcedLead[]; warnings: string[] }> {
    const status = providersStatus();
    const warnings: string[] = [];
    let leads: SourcedLead[] = [];
    for (const source of ["annuaire", "apollo"] as const) {
        if (!sources.includes(source) || !status[source].configured) continue;
        const res = await searchSync(source, query);
        leads = mergeLeads(leads, res.leads);
        warnings.push(...res.warnings);
    }
    if (sources.includes("gmaps") && gmapsEngine() === "serper") {
        const found: SourcedLead[] = [];
        const budget = Math.min(query.creditBudget ?? WATCH_CREDIT_CAP, WATCH_CREDIT_CAP);
        try {
            await runMaps(
                { ...query, depth: query.depth === "max" ? "deep" : query.depth, creditBudget: Math.max(30, budget) },
                (e) => {
                    if (e.t === "leads") found.push(...e.leads);
                    if (e.t === "warning" || e.t === "error") warnings.push(e.message);
                },
                AbortSignal.timeout(opts.timeoutMs ?? 240_000),
            );
        } catch (e) {
            warnings.push(`Google Maps : ${e instanceof Error ? e.message : "échec"}`);
        }
        leads = mergeLeads(leads, found);
    }
    return { leads, warnings };
}
