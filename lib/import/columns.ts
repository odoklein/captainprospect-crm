/**
 * Which column is which. Reads the title first, then checks it against the
 * values, then settles the whole file at once: « Nom » is a surname next to a
 * « Prénom », a full name next to a « Société », and a company otherwise.
 *
 * A file never ends up blocked: two phone columns are two numbers, not a conflict.
 */

import type { ActionColumns, ColumnMapping } from "./rows";

export interface ImportField {
    value: string;
    label: string;
    group: "company" | "contact";
}

export const IMPORT_FIELDS: ImportField[] = [
    { value: "company.name", label: "Nom de la société", group: "company" },
    { value: "company.phone", label: "Téléphone société", group: "company" },
    { value: "company.additionalPhones", label: "Autre numéro société", group: "company" },
    { value: "company.website", label: "Site web", group: "company" },
    { value: "company.industry", label: "Secteur", group: "company" },
    { value: "company.size", label: "Effectif", group: "company" },
    { value: "company.country", label: "Pays", group: "company" },
    { value: "contact.firstName", label: "Prénom", group: "contact" },
    { value: "contact.lastName", label: "Nom", group: "contact" },
    { value: "contact.fullName", label: "Nom complet", group: "contact" },
    { value: "contact.title", label: "Fonction", group: "contact" },
    { value: "contact.phone", label: "Téléphone direct", group: "contact" },
    { value: "contact.additionalPhones", label: "Autre numéro direct", group: "contact" },
    { value: "contact.email", label: "Email", group: "contact" },
    { value: "contact.linkedin", label: "LinkedIn", group: "contact" },
];

const LABELS = new Map(IMPORT_FIELDS.map((f) => [f.value, f.label]));

/** « Téléphone société », or the name of a free field (« company.Ville » reads « Ville »). */
export function fieldLabel(target: string): string {
    return LABELS.get(target) ?? target.slice(target.indexOf(".") + 1);
}

export function isStandardField(target: string): boolean {
    return LABELS.has(target);
}

/** Fields that hold one value: the next column given to one of them replaces the first. */
export function isSingleField(target: string): boolean {
    return LABELS.has(target) && !/phone/i.test(target);
}

/** « Company Name », « company_name », « companyName » and « Nom de société » read the same way. */
export function headerKey(header: string): string {
    return header
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

type Kind =
    | "company" | "name" | "titleOrName" | "first" | "last" | "full" | "owner" | "job"
    | "email" | "linkedin" | "website" | "url"
    | "mobile" | "direct" | "phone" | "companyPhone"
    | "industry" | "size" | "country" | "city" | "address";

// Titles that talk ABOUT a piece of data (its status, its score…) without being it.
const ABOUT = /\b(status|statut|score|quality|verified|verification|confidence|source|sources|type|reason|already|has|not|id|ids|date|lat|lng|count|window|optimistic|revealed|insee|siren|siret|naf|sic|isic|naics|opt)\b/;

const RULES: [Kind, RegExp, number][] = [
    ["company", /^(company|company name|name of company|societe|entreprise|raison sociale|nom (de )?(la |l )?(societe|entreprise)|nom (du )?compte|compte|account|account name|organi[sz]ation|organi[sz]ation name|denomination|denomination sociale|enseigne|nom commercial|etablissement|business name|employer|employeur|client|prospect)$/, 10],
    ["titleOrName", /^(title|titre)$/, 9],
    ["first", /^(first name|firstname|prenom|prenoms|given name|forename|prenom (du )?contact|contact first name)$/, 10],
    ["last", /^(last name|lastname|nom de famille|surname|family name|contact last name)$/, 10],
    ["full", /^(full name|fullname|nom complet|nom (et )?prenom|prenom (et )?nom|contact|contact name|nom (du )?contact|person|personne|interlocuteur|decideur|lead name)$/, 9],
    ["owner", /^(dirigeant|dirigeants|nom (du )?dirigeant|gerant|representant|responsable|owner|ceo)$/, 8],
    ["name", /^(name|nom)$/, 8],
    ["job", /^(job title|jobtitle|job|fonction|fonctions|poste|intitule( de| du)?( poste)?|role|position|fonction (du )?contact)$/, 10],
    ["email", /^(e mail|email|mail|courriel|adresse (e )?mail|email address|adresse email|email pro(fessionnel)?|work email|e mail (pro|professionnel|contact)|contact email|email contact)$/, 10],
    ["linkedin", /\blinked ?in\b/, 8],
    ["website", /^(website|web site|site|site web|site internet|company (website|domain|url)|domain|domaine|site (web )?(de la )?(societe|entreprise)|url (du )?site)$/, 10],
    ["url", /^(url|web|lien|link)$/, 2],
    ["companyPhone", /^(standard|switchboard|office|hq|siege|(office|hq|company|work|corporate|main|standard) (phone|number|tel|telephone)|(phone|tel|telephone|numero|n) (de la |de l )?(societe|entreprise|standard|siege|company|office|fixe societe)|tel standard)$/, 10],
    ["mobile", /\b(mobile|portable|gsm|cell|cellphone)\b/, 10],
    ["direct", /\b(ligne directe|direct|direct dial|direct line|numero direct|lda)\b/, 9],
    ["phone", /^(phone|phones|telephone|telephones|tel|fixe|phone number|contact phone|numero|numeros|numero (de )?tel(ephone)?|n( de)? tel(ephone)?|tel(ephone)? fixe|tel(ephone)? contact|telephone professionnel|tel pro)$/, 10],
    ["phone", /^(phone|telephone|tel|numero|phone number) ?\d{1,2}$/, 9],
    ["industry", /^(industry|industries|secteur|secteur (d )?activite|activite|activites|industrie|category|categorie|category name|domaine (d )?activite|libelle activite)$/, 10],
    ["size", /^(effectif|effectifs|taille|taille (de l )?entreprise|size|company size|employees|nombre (de |d )?(salaries|employes)|nb (de )?(salaries|employes)|number of employees|employee count|headcount|tranche (d )?effectif|salaries)$/, 10],
    ["country", /^(country|pays|country code|code pays|company country)$/, 10],
    ["city", /^(city|ville|commune|localite|company city)$/, 10],
    ["address", /^(address|adresse|adresse postale|company address|rue|street)$/, 10],
];

/** Words an enrichment tool adds around the real title (« Job Title Input », « Matched Company »). */
const WRAPPER = /\b(input|matched|cognism|personal|person|apollo|clay|enriched)\b/g;

function kindOf(header: string): { kind: Kind; score: number } | null {
    const key = headerKey(header);
    if (!key) return null;
    const about = ABOUT.test(key) && !/^(n|numero) (de )?tel/.test(key);
    const bare = key.replace(WRAPPER, " ").replace(/\s+/g, " ").trim();
    if (about) return null;
    // A company's LinkedIn page is not a person's profile, and an email's domain is not a site.
    if (/linked ?in/.test(key) && /\b(company|societe|entreprise)\b/.test(key)) return null;
    for (const candidate of key === bare ? [key] : [key, bare]) {
        for (const [kind, re, score] of RULES) {
            if (!re.test(candidate)) continue;
            if (candidate === key) return { kind, score };
            // « Matched Company » is the tool's guess, « Company Input » is what we gave it.
            // For an email or a site it is the other way round: the tool went looking for them.
            const input = /input/.test(key);
            const searched = kind === "email" || kind === "website";
            return { kind, score: score - (input === searched ? 4 : 2) };
        }
    }
    return null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?\(?\d[\d\s().\-/]{7,}$/;
const URL = /^(https?:\/\/|www\.)|^[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|fr|net|org|io|eu|be|ch|co|tech)(\/|$)/i;

export type ColumnShape = "empty" | "email" | "phone" | "url" | "text";

/** What the values look like, whatever the title says. */
export function shapeOf(values: string[]): ColumnShape {
    const filled = values.map((v) => v.trim()).filter(Boolean).slice(0, 200);
    if (filled.length === 0) return "empty";
    const share = (re: RegExp) => filled.filter((v) => re.test(v)).length / filled.length;
    if (share(EMAIL) > 0.6) return "email";
    if (share(URL) > 0.6) return "url";
    if (filled.filter((v) => PHONE.test(v) && !/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(v) && !/^\d{4}-\d{2}-\d{2}/.test(v) && v.replace(/\D/g, "").length <= 15).length / filled.length > 0.6) return "phone";
    return "text";
}

/** True when the values flatly contradict the title (« Email » filled with « valid »). */
function contradicts(kind: Kind, shape: ColumnShape, values: string[]): boolean {
    if (shape === "empty") return false;
    if (kind === "email") return shape !== "email" && !values.some((v) => v.includes("@"));
    if (kind === "mobile" || kind === "direct" || kind === "phone" || kind === "companyPhone") return !values.some((v) => v.replace(/\D/g, "").length >= 6);
    if (kind === "company" || kind === "first" || kind === "last" || kind === "full" || kind === "name" || kind === "owner") return shape === "email" || shape === "phone";
    return false;
}

interface Column {
    header: string;
    index: number;
    kind: Kind | null;
    score: number;
    shape: ColumnShape;
    filled: number;
}

/** The target of every column, in file order. `sample` are lines of the file (the first few hundred are enough). */
export function detectColumns(headers: string[], sample: string[][] = []): ColumnMapping[] {
    const columns: Column[] = headers.map((header, index) => {
        const values = sample.map((r) => r[index] ?? "").filter((v) => v.trim());
        const shape = shapeOf(values);
        const guess = kindOf(header);
        const ok = guess && !contradicts(guess.kind, shape, values);
        return { header, index, kind: ok ? guess.kind : null, score: ok ? guess.score : 0, shape, filled: values.length };
    });
    const has = (kind: Kind) => columns.some((c) => c.kind === kind);

    // Titles that say nothing (« Colonne 3 », « Info »): the values decide.
    for (const c of columns) {
        if (c.kind || ABOUT.test(headerKey(c.header)) || /maps|google|facebook|instagram|twitter|cognism/i.test(c.header)) continue;
        if (c.shape === "email" && !has("email")) Object.assign(c, { kind: "email", score: 2 });
        else if (c.shape === "phone" && !has("phone") && !has("mobile") && !has("direct") && !has("companyPhone") && !/\b(code|postal|zip|revenue|ca|chiffre)\b/.test(headerKey(c.header))) Object.assign(c, { kind: "phone", score: 2 });
    }

    const target = new Map<number, string>();
    const best = (...kinds: Kind[]) =>
        columns
            .filter((c) => c.kind && kinds.includes(c.kind) && !target.has(c.index))
            .sort((a, b) => b.score - a.score || Number(b.filled > 0) - Number(a.filled > 0) || a.index - b.index)[0];
    const give = (c: Column | undefined, field: string) => {
        if (c) target.set(c.index, field);
        return Boolean(c);
    };

    // People
    give(best("first"), "contact.firstName");
    const hasFirst = has("first");
    if (!give(best("last"), "contact.lastName") && hasFirst) give(best("name"), "contact.lastName");
    // Company
    const companyFound = give(best("company"), "company.name");
    const person = hasFirst || has("last");
    if (!companyFound) {
        // « name » on a Google Maps export, « title » on an Apify one: the company itself.
        give(best("name") ?? (person || has("full") ? undefined : best("titleOrName")), "company.name");
    }
    if (!person) give(best("full", "name", "owner"), "contact.fullName");
    give(best("job", "titleOrName"), "contact.title");
    give(best("email"), "contact.email");
    give(best("linkedin"), "contact.linkedin");

    give(best("website"), "company.website");
    if (![...target.values()].includes("company.website")) {
        const url = best("url");
        if (url && url.shape === "url" && !sample.some((r) => /google\.|maps/i.test(r[url.index] ?? ""))) give(url, "company.website");
    }
    give(best("industry"), "company.industry");
    give(best("size"), "company.size");
    give(best("country"), "company.country");
    give(best("city"), "company.Ville");
    give(best("address"), "company.Adresse");

    // Numbers: every one is kept. A plain « Téléphone » is the person's when the
    // file names people, the company's when it lists companies (and their owner).
    const named = person || has("full") || (has("name") && [...target.values()].includes("contact.fullName"));
    const phones = columns.filter((c) => !target.has(c.index) && c.filled + (sample.length === 0 ? 1 : 0) > 0);
    const direct = [
        ...phones.filter((c) => c.kind === "mobile"),
        ...(named ? phones.filter((c) => c.kind === "phone") : []),
        ...phones.filter((c) => c.kind === "direct"),
    ];
    const company = [...phones.filter((c) => c.kind === "companyPhone"), ...(named ? [] : phones.filter((c) => c.kind === "phone"))];
    direct.forEach((c, i) => target.set(c.index, i === 0 ? "contact.phone" : "contact.additionalPhones"));
    company.forEach((c, i) => target.set(c.index, i === 0 ? "company.phone" : "company.additionalPhones"));

    return columns.map((c) => ({ csvColumn: c.header, targetField: target.get(c.index) ?? "" }));
}

/** Gives a column another meaning; a single-value field is taken back from the column that had it. */
export function setColumnTarget(mappings: ColumnMapping[], csvColumn: string, targetField: string): ColumnMapping[] {
    return mappings.map((m) => {
        if (m.csvColumn === csvColumn) return { ...m, targetField };
        if (targetField && isSingleField(targetField) && m.targetField === targetField) return { ...m, targetField: "" };
        return m;
    });
}

/** The columns of past calls, when the file looks like a follow-up sheet. */
export function detectHistory(headers: string[], sample: string[][], mappings: ColumnMapping[]): ActionColumns | null {
    const used = new Set(mappings.filter((m) => m.targetField).map((m) => m.csvColumn));
    const find = (re: RegExp) =>
        headers.find((h, i) => !used.has(h) && re.test(headerKey(h)) && sample.some((r) => (r[i] ?? "").trim()));
    const statusColumn = find(/^(statut|status|resultat|resultats|result|issue|disposition|qualification|etat|(statut|resultat|status) (de l |du |de |d )?(appel|prospect|prospection|contact|call)|call (status|result|outcome)|dernier (statut|resultat))$/);
    if (!statusColumn) return null;
    const index = headers.indexOf(statusColumn);
    const distinct = new Set(sample.map((r) => (r[index] ?? "").trim().toLowerCase()).filter(Boolean));
    if (distinct.size === 0 || distinct.size > 40) return null;
    return {
        statusColumn,
        dateColumn: find(/^(date|date (de l |du |d |de )?(appel|contact|dernier appel|derniere action|statut|call)|dernier appel|call date|last (call|contact))$/) ?? "",
        callbackDateColumn: find(/^(rappel|a rappeler|date (de |du )?(rappel|relance|rdv)|rappeler le|callback|callback date|next (call|step) date)$/) ?? "",
        noteColumn: find(/^(note|notes|commentaire|commentaires|remarque|remarques|comment|comments|observation|observations|compte rendu|cr)$/) ?? "",
        channelColumn: find(/^(canal|channel|moyen|type d action)$/) ?? "",
    };
}

/** CRM result for a status written by hand in a client's file; "" when unsure. */
export function guessResult(value: string): string {
    const v = headerKey(value);
    const rules: [RegExp, string][] = [
        [/annul/, "MEETING_CANCELLED"],
        [/\b(rdv|rendez vous|meeting|booked|r1)\b/, "MEETING_BOOKED"],
        [/\b(faux num|mauvais num|numero (ko|faux|invalide|non attribue)|wrong number|hors service)/, "NUMERO_KO"],
        [/\b(refus|pas interesse|non interesse|not interested|ne souhaite pas|stop)/, "REFUS"],
        [/\b(rappel|rappeler|callback|call back)/, "RAPPEL"],
        [/\b(relance|relancer|follow)/, "RELANCE"],
        [/\b(pas de reponse|sans reponse|no answer|no response|nrp|ne repond pas|absent|messagerie|repondeur|voicemail|injoignable)\b/, "NO_RESPONSE"],
        [/\b(hors cible|out of target)\b/, "HORS_CIBLE"],
        [/\b(mail|email) (a envoyer|to send)\b|\benvoyer (un |le )?(mail|email)\b/, "ENVOIE_MAIL"],
        [/\b(mail|email) (envoye|sent)\b|\benvoi (de )?(mail|email)\b/, "MAIL_ENVOYE"],
        [/\b(interesse|interested|chaud)\b/, "INTERESTED"],
    ];
    return rules.find(([re]) => re.test(v))?.[1] ?? "";
}

export function guessChannel(value: string): "CALL" | "EMAIL" | "LINKEDIN" {
    const v = headerKey(value);
    return /mail/.test(v) ? "EMAIL" : /linked/.test(v) ? "LINKEDIN" : "CALL";
}

/** Share of `headers` already seen in a past import (0–1), to reuse its choices. */
export function headerOverlap(headers: string[], known: string[]): number {
    const a = new Set(headers.map(headerKey));
    const b = new Set(known.map(headerKey));
    if (a.size === 0 || b.size === 0) return 0;
    const common = [...a].filter((h) => b.has(h)).length;
    return common / Math.max(a.size, b.size);
}
