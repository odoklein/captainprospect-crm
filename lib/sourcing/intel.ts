import { ACTIVITIES, HEADCOUNT_BANDS, parseNaf } from "./catalog";
import { COUNTRIES, DEPARTEMENTS, REGIONS, countryChip, deptChip, regionChip, villeChip } from "./france";
import { cleanDomain, mergeContacts, normalizeCompanyName, phoneKey } from "./merge";
import type {
    ActivityTerm,
    AiCell,
    AiColumn,
    BriefResult,
    FitGrade,
    FitScore,
    LeadIntel,
    LeadSignal,
    SignalId,
    SourcedContact,
    SourcedLead,
    SourcingDepth,
} from "./types";

// ============================================
// SOURCING INTEL — the pure half of the AI layer (client + server, tested):
// turning model answers into filters, fit scores, cells, contacts and
// signals, and the keys a « veille » uses to spot new companies.
// Every model answer is untrusted: nothing reaches the page unchecked.
//
//   npx tsx --test lib/sourcing/intel.test.ts
// ============================================

export const SIGNALS: { id: SignalId; label: string; web: boolean; hint: string }[] = [
    { id: "hiring", label: "Recrute", web: true, hint: "Offres d'emploi publiées en ce moment" },
    { id: "news", label: "Actualité récente", web: true, hint: "Ouverture, rachat, levée, nouveau dirigeant" },
    { id: "young", label: "Créée depuis moins de 2 ans", web: false, hint: "Date de création au Registre" },
    { id: "multiSite", label: "Plusieurs établissements", web: false, hint: "Établissements ouverts au Registre" },
    { id: "wellRated", label: "Bien notée sur Maps", web: false, hint: "Note de 4,5 ou plus, 20 avis au moins" },
];
export const SIGNAL_BY_ID = Object.fromEntries(SIGNALS.map((s) => [s.id, s])) as Record<SignalId, (typeof SIGNALS)[number]>;
const SIGNAL_IDS = new Set<string>(SIGNALS.map((s) => s.id));

/** Ready-made AI columns. « known » ones read only what the sources found: no web search. */
export const AI_TEMPLATES: Omit<AiColumn, "id">[] = [
    { label: "Résumé de l'activité", question: "En une phrase, que fait cette société et pour quels clients ?", kind: "text", where: "web" },
    {
        label: "Recrute des commerciaux ?",
        question: "La société publie-t-elle en ce moment des offres d'emploi pour des postes commerciaux (commercial, business developer, technico-commercial) ?",
        kind: "yesno",
        where: "web",
    },
    { label: "Nombre d'agences", question: "Combien d'agences, de magasins ou de sites la société a-t-elle ?", kind: "number", where: "web" },
    {
        label: "Logiciel utilisé",
        question: "Quel logiciel ou outil métier la société cite-t-elle sur son site (prise de rendez-vous, caisse, gestion, CRM) ?",
        kind: "text",
        where: "web",
    },
    {
        label: "Clients pros ou particuliers",
        question: "La société vend-elle surtout à des professionnels ou à des particuliers ?",
        kind: "choice",
        choices: ["Professionnels", "Particuliers", "Les deux"],
        where: "web",
    },
    {
        label: "Fonction à demander",
        question: "D'après les informations déjà trouvées, quelle fonction faut-il demander au standard pour notre offre ?",
        kind: "text",
        where: "known",
    },
];

/** Default cap of web searches for one search (AI columns, contacts, web signals). */
export const DEFAULT_AI_BUDGET = 300;
export const AI_BUDGETS = [100, 300, 1000, 3000];

const fold = (s: string) =>
    s
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[’']/g, "'")
        .replace(/\s+/g, " ")
        .trim();

const str = (v: unknown, max: number): string | undefined => {
    if (typeof v !== "string") return undefined;
    const t = v.replace(/\s+/g, " ").trim();
    return t ? t.slice(0, max) : undefined;
};

const uniq = <T,>(xs: T[], key: (x: T) => string = (x) => String(x)) => {
    const seen = new Set<string>();
    return xs.filter((x) => {
        const k = key(x);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
};

// ============================================
// BRIEF → FILTERS
// ============================================

/** Shape asked from the model by the brief, mission and lookalike prompts. */
export interface RawBrief {
    activities?: { label?: unknown; naf?: unknown }[];
    locations?: { kind?: unknown; name?: unknown; code?: unknown }[];
    employeesMin?: unknown;
    employeesMax?: unknown;
    signals?: unknown[];
    excludeKnown?: unknown;
    depth?: unknown;
    notes?: unknown[];
    traits?: unknown[];
}

export function activityFrom(raw: { label?: unknown; naf?: unknown }): ActivityTerm | null {
    const label = str(raw?.label, 80);
    const naf = typeof raw?.naf === "string" ? parseNaf(raw.naf) : undefined;
    if (!label && !naf) return null;
    const byLabel = label ? ACTIVITIES.find((a) => fold(a.label) === fold(label)) : undefined;
    const byNaf = naf ? ACTIVITIES.find((a) => a.naf === naf) : undefined;
    return { label: byLabel?.label ?? label ?? byNaf?.label ?? naf!, naf: naf ?? byLabel?.naf };
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase());

/** One model location → the chip the location picker would have made, or null when it names nothing known. */
export function locationChip(raw: { kind?: unknown; name?: unknown; code?: unknown }): string | null {
    const name = str(raw?.name, 80) ?? "";
    const code = (str(raw?.code, 5) ?? "").toUpperCase();
    const kind = str(raw?.kind, 20);
    const country = () => COUNTRIES.find((c) => fold(c.name) === fold(name) || (code.length === 2 && c.iso === code));
    const region = () => REGIONS.find((r) => fold(r.name) === fold(name));
    const dept = () => DEPARTEMENTS.find((d) => d.code === code || fold(d.name) === fold(name));

    switch (kind) {
        case "pays": {
            const c = country();
            return c ? countryChip(c) : null;
        }
        case "region": {
            const r = region();
            return r ? regionChip(r) : null;
        }
        case "departement": {
            const d = dept();
            return d ? deptChip(d) : null;
        }
        case "ville": {
            if (/^\d{5}$/.test(name)) return name;
            if (!name) return null;
            const d = DEPARTEMENTS.find((x) => x.code === code);
            return d ? villeChip(titleCase(name), d.code) : titleCase(name);
        }
        default: {
            const r = region();
            if (r) return regionChip(r);
            const d = dept();
            if (d) return deptChip(d);
            const c = country();
            return c ? countryChip(c) : null;
        }
    }
}

const BAND_RANGE: Record<string, [number, number]> = {
    "01": [1, 2],
    "02": [3, 5],
    "03": [6, 9],
    "11": [10, 19],
    "12": [20, 49],
    "21": [50, 99],
    "22": [100, 199],
    "31": [200, 249],
    "32": [250, 499],
    "41": [500, 999],
    "42": [1000, 1999],
    "51": [2000, Number.POSITIVE_INFINITY],
};

const num = (v: unknown): number | null => {
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/\s/g, "")) : NaN;
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

/**
 * Employee range → INSEE bands. "de 10 à 50 salariés" means up to 49 (the
 * 50-99 band starts at the upper bound, so it stays out).
 */
export function bandsFor(min: unknown, max: unknown): string[] | undefined {
    const lo = num(min);
    const hi = num(max);
    if (lo === null && hi === null) return undefined;
    const from = lo ?? 0;
    const to = hi ?? Number.POSITIVE_INFINITY;
    if (from > to) return undefined;
    const codes = HEADCOUNT_BANDS.map((b) => b.code).filter((code) => {
        const [a, b] = BAND_RANGE[code];
        return b >= from && (a < to || a === from);
    });
    return codes.length ? codes : undefined;
}

const DEPTHS: SourcingDepth[] = ["standard", "deep", "max"];

export function normalizeBrief(raw: RawBrief | null | undefined): BriefResult {
    const r = raw && typeof raw === "object" ? raw : {};
    const activities = uniq(
        (Array.isArray(r.activities) ? r.activities : []).map(activityFrom).filter((a): a is ActivityTerm => !!a),
        (a) => fold(a.label),
    ).slice(0, 10);
    const locations = uniq(
        (Array.isArray(r.locations) ? r.locations : []).map(locationChip).filter((l): l is string => !!l),
        fold,
    ).slice(0, 150);
    const headcount = bandsFor(r.employeesMin, r.employeesMax);
    const depth = DEPTHS.find((d) => d === r.depth);
    const query: BriefResult["query"] = {};
    if (activities.length) query.activities = activities;
    if (locations.length) query.locations = locations;
    if (headcount) query.headcount = headcount;
    if (depth) query.depth = depth;
    const texts = (xs: unknown) =>
        (Array.isArray(xs) ? xs : [])
            .map((x) => str(x, 160))
            .filter((x): x is string => !!x)
            .slice(0, 6);
    return {
        query,
        signals: uniq((Array.isArray(r.signals) ? r.signals : []).filter((s): s is SignalId => typeof s === "string" && SIGNAL_IDS.has(s))),
        excludeKnown: r.excludeKnown === true,
        notes: texts(r.notes),
        traits: Array.isArray(r.traits) ? texts(r.traits) : undefined,
    };
}

// ============================================
// FACTS, FIT
// ============================================

/** One line of what the sources know about a company, for the model. */
export function leadFacts(l: SourcedLead): string {
    const people = l.contacts
        .slice(0, 3)
        .map((c) => [c.firstName, c.lastName].filter(Boolean).join(" ") + (c.title ? ` (${c.title})` : ""))
        .filter(Boolean);
    return [
        l.name,
        l.industry,
        l.naf && `NAF ${l.naf}`,
        [l.postalCode, l.city].filter(Boolean).join(" "),
        l.country && l.country !== "FR" ? l.country : undefined,
        l.headcount && `${l.headcount} salariés`,
        l.founded && `créée en ${l.founded.slice(0, 4)}`,
        l.sites && l.sites > 1 ? `${l.sites} établissements` : undefined,
        l.rating ? `note Maps ${l.rating} (${l.reviews ?? 0} avis)` : undefined,
        l.website && `site ${l.website}`,
        people.length ? `dirigeants : ${people.join(", ")}` : undefined,
        l.closed ? "fermée" : undefined,
    ]
        .filter(Boolean)
        .join(" | ")
        .slice(0, 600);
}

export function gradeOf(score: number): FitGrade {
    return score >= 75 ? "A" : score >= 50 ? "B" : "C";
}

export function normalizeFit(raw: { score?: unknown; reasons?: unknown } | null | undefined): FitScore | null {
    const n = num(raw?.score);
    if (n === null) return null;
    const score = Math.min(100, n);
    const reasons = (Array.isArray(raw?.reasons) ? raw!.reasons : [])
        .map((x) => str(x, 140))
        .filter((x): x is string => !!x)
        .slice(0, 3);
    return { grade: gradeOf(score), score, reasons };
}

// ============================================
// AI CELLS
// ============================================

const UNKNOWN_RE = /^(null|none|n\/a|inconnu|inconnue|non trouv[ée]e?|je ne sais pas|pas d'information|aucune information|unknown|not found)\.?$/i;

export function httpUrl(v: unknown): string | undefined {
    if (typeof v !== "string") return undefined;
    try {
        const u = new URL(v.trim());
        return u.protocol === "https:" || u.protocol === "http:" ? u.toString().slice(0, 1000) : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Model answer → cell. A web answer without a page to cite is « non trouvé »:
 * the rule shown to the user is "no source, no answer".
 */
export function normalizeCell(
    raw: { answer?: unknown; url?: unknown; title?: unknown } | null | undefined,
    column: Pick<AiColumn, "kind" | "choices" | "where">,
    at = new Date().toISOString(),
): AiCell {
    const text = typeof raw?.answer === "number" ? String(raw.answer) : str(raw?.answer, 400);
    if (!text || UNKNOWN_RE.test(text)) return { value: null, at };
    let value: string | null = null;
    switch (column.kind) {
        case "yesno": {
            const t = fold(text);
            value = /^(oui|yes|true|vrai)\b/.test(t) ? "Oui" : /^(non|no|false|faux)\b/.test(t) ? "Non" : null;
            if (value && t.length > 4) {
                // "Oui, 3 gestionnaires paie": keep the short detail the model gave.
                const detail = text.replace(/^\s*(oui|non|yes|no)\s*[,:.-]?\s*/i, "").trim();
                if (detail) value = `${value}, ${detail.slice(0, 120)}`;
            }
            break;
        }
        case "number": {
            const m = text.replace(/\s/g, "").match(/\d+(?:[.,]\d+)?/);
            value = m ? m[0].replace(".", ",") : null;
            break;
        }
        case "choice": {
            const hit = (column.choices ?? []).find((c) => fold(c) === fold(text)) ?? (column.choices ?? []).find((c) => fold(text).includes(fold(c)));
            value = hit ?? null;
            break;
        }
        default:
            value = text.slice(0, 300);
    }
    if (value === null) return { value: null, at };
    if (column.where === "known") return { value, at };
    const url = httpUrl(raw?.url);
    if (!url) return { value: null, at };
    return { value, at, source: { url, title: str(raw?.title, 160) } };
}

// ============================================
// CONTACTS (site step of the waterfall)
// ============================================

const EMAIL_RE = /^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$/;
const GENERIC_LOCAL = /^(contact|info|infos|accueil|hello|bonjour|secretariat|secr[ée]tariat|admin|office|cabinet|agence|commercial|direction|rh|recrutement|compta|comptabilite|support|service|reservation|noreply|no-reply)$/;

export interface RawSiteContacts {
    contacts?: { firstName?: unknown; lastName?: unknown; title?: unknown; email?: unknown; emailSeen?: unknown; url?: unknown }[];
    companyEmail?: unknown;
}

const domainOf = (email: string) => email.split("@")[1] ?? "";
const sameDomain = (emailDomain: string, site?: string) =>
    !!site && (emailDomain === site || emailDomain.endsWith(`.${site}`) || site.endsWith(`.${emailDomain}`));

/**
 * Model answer of the site step → contacts. An address read on a page is
 * « trouvé »; one built from the staff pattern is « probable » and only kept
 * on the company's own domain. Generic boxes (contact@) are the company's.
 */
export function siteContacts(raw: RawSiteContacts | null | undefined, lead: Pick<SourcedLead, "website">): { contacts: SourcedContact[]; companyEmail?: string } {
    const site = cleanDomain(lead.website);
    const out: SourcedContact[] = [];
    let companyEmail: string | undefined;
    const take = (v: unknown) => {
        const e = str(v, 200)?.toLowerCase();
        return e && EMAIL_RE.test(e) ? e : undefined;
    };
    const ce = take(raw?.companyEmail);
    if (ce && GENERIC_LOCAL.test(ce.split("@")[0])) companyEmail = ce;

    for (const c of (Array.isArray(raw?.contacts) ? raw!.contacts : []).slice(0, 6)) {
        const firstName = str(c?.firstName, 60);
        const lastName = str(c?.lastName, 80);
        let email = take(c?.email);
        const url = httpUrl(c?.url);
        if (email && GENERIC_LOCAL.test(email.split("@")[0])) {
            companyEmail ??= email;
            email = undefined;
        }
        const seen = c?.emailSeen === true;
        let status: SourcedContact["emailStatus"];
        if (email) {
            if (seen && url) status = "found";
            else if (sameDomain(domainOf(email), site)) status = "probable";
            else email = undefined;
        }
        if (!firstName && !lastName) continue;
        out.push({
            firstName,
            lastName,
            title: str(c?.title, 120),
            email,
            emailStatus: email ? status : undefined,
            source: "site",
            url,
        });
    }
    return { contacts: uniq(out, (c) => fold(`${c.firstName ?? ""} ${c.lastName ?? ""}`)), companyEmail };
}

/** Waterfall result folded into a lead: new people added, missing emails filled, phone only if absent. */
export function applyContacts(lead: SourcedLead, found: { contacts?: SourcedContact[]; phone?: string; phoneSource?: SourcedLead["phoneSource"] }): SourcedLead {
    const contacts = found.contacts?.length ? mergeContacts(lead.contacts, found.contacts) : lead.contacts;
    const phone = lead.phone ?? found.phone;
    return { ...lead, contacts, phone, phoneSource: lead.phone ? lead.phoneSource : found.phone ? found.phoneSource : lead.phoneSource };
}

/** The person to ask for: first named contact with an email, else the first named one. */
export function keyContact(l: SourcedLead): SourcedContact | undefined {
    const named = l.contacts.filter((c) => c.firstName || c.lastName);
    return named.find((c) => c.email) ?? named[0];
}

// ============================================
// SIGNALS
// ============================================

const DAY = 86_400_000;

/** Signals read from data the sources already returned (free). */
export function freeSignals(l: SourcedLead, today = new Date()): LeadSignal[] {
    const out: LeadSignal[] = [];
    if (l.founded) {
        const d = Date.parse(`${l.founded}T00:00:00Z`);
        if (Number.isFinite(d) && d <= today.getTime() && today.getTime() - d < 2 * 365.25 * DAY) {
            out.push({ id: "young", label: `Créée en ${l.founded.slice(0, 4)}` });
        }
    }
    if ((l.sites ?? 0) >= 2) out.push({ id: "multiSite", label: `${l.sites} établissements` });
    if ((l.rating ?? 0) >= 4.5 && (l.reviews ?? 0) >= 20) {
        out.push({ id: "wellRated", label: `Note ${l.rating!.toFixed(1).replace(".", ",")}`, detail: `${l.reviews} avis Google` });
    }
    return out;
}

export function allSignals(l: SourcedLead, intel?: LeadIntel): LeadSignal[] {
    return [...(intel?.webSignals ?? []), ...freeSignals(l)];
}

export interface RawWebSignals {
    hiring?: { yes?: unknown; jobs?: unknown[]; url?: unknown };
    news?: { text?: unknown; url?: unknown; date?: unknown };
}

/** Web signals answer → signals; each one needs the page it was read on. */
export function webSignalsFrom(raw: RawWebSignals | null | undefined): LeadSignal[] {
    const out: LeadSignal[] = [];
    const hUrl = httpUrl(raw?.hiring?.url);
    if (raw?.hiring?.yes === true && hUrl) {
        const jobs = (Array.isArray(raw.hiring.jobs) ? raw.hiring.jobs : [])
            .map((j) => str(j, 60))
            .filter((j): j is string => !!j)
            .slice(0, 3);
        out.push({
            id: "hiring",
            label: jobs.length > 1 ? `Recrute ${jobs.length} postes` : "Recrute",
            detail: jobs.length ? jobs.join(", ") : undefined,
            source: { url: hUrl },
        });
    }
    const nUrl = httpUrl(raw?.news?.url);
    const nText = str(raw?.news?.text, 200);
    if (nText && nUrl && !UNKNOWN_RE.test(nText)) {
        const date = str(raw?.news?.date, 7);
        out.push({ id: "news", label: "Actualité", detail: date && /^\d{4}-\d{2}$/.test(date) ? `${nText} (${date})` : nText, source: { url: nUrl } });
    }
    return out;
}

// ============================================
// VEILLES: keys of a company already seen
// ============================================

/** Every key a company can be recognised by in a later run. */
export function leadKeys(l: Pick<SourcedLead, "siren" | "website" | "phone" | "name" | "postalCode" | "city">): string[] {
    const keys: string[] = [];
    if (l.siren) keys.push(`s:${l.siren}`);
    const d = cleanDomain(l.website);
    if (d) keys.push(`d:${d}`);
    const p = phoneKey(l.phone);
    if (p) keys.push(`p:${p}`);
    const n = normalizeCompanyName(l.name);
    if (n) keys.push(`n:${n}|${(l.postalCode ?? "").slice(0, 2) || fold(l.city ?? "")}`);
    return keys;
}

export function freshLeads(known: Set<string>, leads: SourcedLead[]): SourcedLead[] {
    return leads.filter((l) => !leadKeys(l).some((k) => known.has(k)));
}

/** Readable summary of a query for the bar and a veille's default name. */
export function querySummary(q: { activities?: ActivityTerm[]; locations?: string[]; headcount?: string[] }): string {
    const what = (q.activities ?? []).map((a) => a.label).slice(0, 3).join(", ");
    const where = (q.locations ?? []).slice(0, 3).join(", ") + ((q.locations?.length ?? 0) > 3 ? ` et ${(q.locations?.length ?? 0) - 3} autres` : "");
    const size = headcountLabel(q.headcount);
    return [what, where && `à ${where}`, size].filter(Boolean).join(" ");
}

export function headcountLabel(codes?: string[]): string | undefined {
    if (!codes?.length) return undefined;
    const ranges = codes.map((c) => BAND_RANGE[c]).filter(Boolean);
    if (!ranges.length) return undefined;
    const lo = Math.min(...ranges.map((r) => r[0]));
    const hi = Math.max(...ranges.map((r) => r[1]));
    return hi === Number.POSITIVE_INFINITY ? `${lo} salariés et plus` : `${lo} à ${hi} salariés`;
}
