// ============================================
// SOURCING — shared types (client + server).
//
// Every provider is normalized to SourcedLead, so the workspace can merge the
// same company found by several sources into a single row before import.
// ============================================

export type SourceId = "gmaps" | "annuaire" | "apollo";

/** Where a contact (or its email) was found: the waterfall shows it in every cell. */
export type ContactSource = "annuaire" | "apollo" | "site" | "gmaps";

/**
 * - verified: a provider says the mailbox exists (Apollo "verified").
 * - found: the address was read on a page of the company.
 * - probable: built from the address pattern seen on the company's domain.
 */
export type EmailStatus = "verified" | "found" | "probable";

export interface SourcedContact {
    firstName?: string;
    lastName?: string;
    title?: string;
    email?: string;
    phone?: string;
    linkedin?: string;
    source?: ContactSource;
    emailStatus?: EmailStatus;
    /** Page the contact was read on (site step). */
    url?: string;
}

export interface SourcedLead {
    /** Stable id inside one workspace session (first source's ref). */
    id: string;
    sources: SourceId[];
    name: string;
    industry?: string;
    /** NAF/APE code from the registry, e.g. "43.22A". */
    naf?: string;
    /** Bare domain, no protocol or trailing slash. */
    website?: string;
    /** E.164 when parseable, raw otherwise. */
    phone?: string;
    address?: string;
    postalCode?: string;
    city?: string;
    /** ISO-2. */
    country?: string;
    siren?: string;
    /** Headcount band label ("10-19"). */
    headcount?: string;
    rating?: number;
    reviews?: number;
    mapsUrl?: string;
    linkedin?: string;
    /** Google Maps marks the place permanently closed / registry says ceased. */
    closed?: boolean;
    /** Registry creation date, "YYYY-MM-DD". */
    founded?: string;
    /** Registry: open establishments of the company. */
    sites?: number;
    /** Where the phone came from when the waterfall filled it. */
    phoneSource?: ContactSource | "lookup";
    contacts: SourcedContact[];
}

/** One activity chip in the query composer. */
export interface ActivityTerm {
    label: string;
    /** When set, the registry searches by NAF code instead of name text. */
    naf?: string;
}

/**
 * How hard Google Maps digs into each zone.
 * - standard: one text search per zone ("plombier Lyon 69"), as Google ranks it.
 * - deep: the zone is cut into map tiles (communes for a département), and a
 *   tile that comes back full is split once more.
 * - max: smaller tiles, more communes, splits until tiles stop saturating.
 * The registry reads it as a page budget (it is free).
 */
export type SourcingDepth = "standard" | "deep" | "max";

export interface SourcingQuery {
    activities: ActivityTerm[];
    locations: string[];
    /** Max results per (activity × location) search. */
    perSearch: number;
    /** Registry only: active companies. Maps: hide permanently closed. */
    activeOnly: boolean;
    /** Registry / Apollo headcount band filter, INSEE codes ("11" = 10-19). */
    headcount?: string[];
    depth?: SourcingDepth;
    /** Deep Maps runs stop once this many Serper credits are spent. */
    creditBudget?: number;
}

/** What a deep run will do, before anything is spent. */
export interface ZonePlan {
    zone: string;
    /** Sub-areas the zone was cut into (communes, départements). */
    seeds: number;
    /** Map tiles searched at least once (before saturation splits). */
    tiles: number;
    note?: string;
}

export interface SourcingPlan {
    depth: SourcingDepth;
    zones: ZonePlan[];
    /** Maps calls before any split: tiles × activities. */
    searches: number;
    /** Credit range: one page per tile … every page plus splits, capped by the budget. */
    minCredits: number;
    maxCredits: number;
    budget?: number;
}

/** Per-zone yield after a run: where Maps ran dry and where it is still full. */
export interface ZoneCoverage {
    zone: string;
    searches: number;
    found: number;
    /** Tiles that were still full at the deepest level allowed. */
    saturated: number;
    /** Tiles split because they came back full. */
    splits: number;
    /** Searches dropped because the credit budget ran out. */
    skipped: number;
}

/** NDJSON lines streamed by POST /api/prospects/sourcing/gmaps (Serper engine). */
export type GmapsEvent =
    | { t: "plan"; plan: SourcingPlan }
    | { t: "leads"; leads: SourcedLead[] }
    | { t: "progress"; done: number; total: number; calls: number; found: number; outside: number }
    | { t: "warning"; message: string }
    | { t: "done"; calls: number; credits: number; coverage: ZoneCoverage[]; outside: number; budgetHit: boolean }
    | { t: "error"; message: string };

export type ProviderStatus = {
    configured: boolean;
    reason?: string;
    /** Google Maps backend actually used by this deployment. */
    engine?: "serper" | "apify";
    /** Override the catalog's speed / cost line for this engine. */
    speed?: string;
    cost?: string;
};
export type ProvidersStatus = Record<SourceId, ProviderStatus>;

/** CRM duplicate found for a sourced lead. */
export interface CrmMatch {
    companyId: string;
    companyName: string;
    listId: string;
    listName: string;
    /** What matched: phone, domain or name. */
    by: "phone" | "domain" | "name";
}

export interface SourcingImportResult {
    listId: string;
    listName: string;
    created: number;
    skipped: number;
    contacts: number;
    phones: number;
}

// ============================================
// AI layer: what the workspace adds on top of the sources. Kept beside the
// leads (keyed by lead id), so merging sources never touches it.
// ============================================

export type AiAnswerKind = "yesno" | "text" | "number" | "choice";

/** web: the company's site and the web; known: only what the sources already found (no web search). */
export type AiWhere = "web" | "known";

export interface AiColumn {
    id: string;
    /** Column header, also the field name on the company at import. */
    label: string;
    question: string;
    kind: AiAnswerKind;
    choices?: string[];
    where: AiWhere;
}

export interface AiSource {
    url: string;
    title?: string;
}

export interface AiCell {
    /** null = « non trouvé »: the model found nothing it could cite. */
    value: string | null;
    source?: AiSource;
    /** ISO time the answer was read. */
    at: string;
    error?: string;
}

export type FitGrade = "A" | "B" | "C";

export interface FitScore {
    grade: FitGrade;
    /** 0-100. */
    score: number;
    /** One to three short reasons, the first is shown in the table. */
    reasons: string[];
}

/**
 * Free signals come from data already found (registry, Maps). Web signals
 * cost one web search per company.
 */
export type SignalId = "hiring" | "news" | "young" | "multiSite" | "wellRated";

export interface LeadSignal {
    id: SignalId;
    label: string;
    detail?: string;
    source?: AiSource;
}

export interface LeadIntel {
    fit?: FitScore;
    cells: Record<string, AiCell>;
    /** Web signals once searched (free ones are computed on the fly). */
    webSignals?: LeadSignal[];
    webSignalsAt?: string;
    /** Contact waterfall ran for this lead. */
    contactsAt?: string;
    contactsNote?: string;
    /** Generic address of the company read on its site (contact@…). */
    companyEmail?: string;
    /** Opening sentence for the SDR, written at import. */
    angle?: string;
}

/** What the AI understood from a sentence, a mission or reference companies. */
export interface BriefResult {
    query: Partial<SourcingQuery>;
    /** Signals the target asks for ("qui recrutent"). */
    signals: SignalId[];
    /** "sans ceux déjà au CRM". */
    excludeKnown: boolean;
    /** Plain words the AI could not turn into a filter, shown as a note. */
    notes: string[];
    /** Lookalikes: what the reference companies share. */
    traits?: string[];
}

/** Saved search re-run on a schedule (« veille »). */
export interface SourcingWatchView {
    id: string;
    name: string;
    query: SourcingQuery;
    sources: SourceId[];
    cadence: "weekly" | "monthly";
    missionId: string | null;
    sentence: string | null;
    lastRunAt: string | null;
    newCount: number;
    lastError: string | null;
    createdAt: string;
}
