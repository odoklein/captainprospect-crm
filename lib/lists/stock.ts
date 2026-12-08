// ============================================
// LIST STOCK — what is left to call in a prospect list, and for how long at
// the current pace. Pure: the list library (/manager/lists), its side pane and
// the list page read the same numbers (counted in ./stock-sql).
//
// A prospect is a contact, or a company nobody is named at. The bar splits them:
//   treated     at least one action logged
//   reachable   not treated yet, with a phone (theirs or the company's) or an email
//   dead        no way to reach them, or « ne plus contacter »
// ============================================

export interface ListReach {
    prospects: number;
    treated: number;
    /** Never treated, with a number to dial. */
    toCall: number;
    /** Never treated, an email but no number. */
    emailOnly: number;
    /** Never treated and « ne plus contacter ». */
    excluded: number;
}

export const EMPTY_REACH: ListReach = { prospects: 0, treated: 0, toCall: 0, emailOnly: 0, excluded: 0 };

export interface ListStock {
    prospects: number;
    treated: number;
    reachable: number;
    toCall: number;
    emailOnly: number;
    dead: number;
    /** Share of prospects treated, 0–100, or null for an empty list. */
    treatedPct: number | null;
    /** Days before the reachable prospects run out at the last 7 days' pace; null when nobody calls. */
    daysLeft: number | null;
}

export function listStock(reach: ListReach, actions7d: number): ListStock {
    const { prospects, treated, toCall, emailOnly } = reach;
    const reachable = toCall + emailOnly;
    const perDay = actions7d / 7;
    return {
        prospects,
        treated,
        reachable,
        toCall,
        emailOnly,
        dead: Math.max(0, prospects - treated - reachable),
        treatedPct: prospects > 0 ? Math.round((treated / prospects) * 100) : null,
        daysLeft: reachable === 0 ? 0 : perDay > 0 ? Math.ceil(reachable / perDay) : null,
    };
}

/** « Terminée »: there were prospects and none is left to reach. An empty list is not finished. */
export function isFinished(stock: ListStock): boolean {
    return stock.prospects > 0 && stock.reachable === 0;
}

/** How long the stock lasts: « ≈ 4 j », « ≈ 3 sem. », « > 2 mois »; "" when nobody calls or nothing is left. */
export function paceLabel(daysLeft: number | null): string {
    if (!daysLeft) return "";
    if (daysLeft < 14) return `≈ ${daysLeft} j`;
    if (daysLeft < 70) return `≈ ${Math.round(daysLeft / 7)} sem.`;
    return "> 2 mois";
}
