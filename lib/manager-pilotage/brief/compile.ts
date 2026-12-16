// From the model's JSON to the stored brief. Pure.
//
// The model only sees aliases (calls A1…, SDRs S1…, missions M1…), so every
// reference it gives is looked up here and dropped when unknown. A quote is
// kept only if it is in that call's transcript (quotes.ts). A sentence that
// states a figure code did not compute is dropped (findUnverifiedNumbers).
// Objection counts are the number of distinct calls the model tagged, counted
// here — never a number the model wrote.

import { findUnverifiedNumbers } from "@/lib/reporting/weekly-bilan-render";
import { fold, verifyQuote } from "./quotes";
import type { ReadCall } from "./select";
import type { BriefDecision, BriefMission, BriefQuote, BriefRdvRisk, BriefSdr, BriefSections, Figures, MissionRead } from "./types";

export const MAX_OBJECTIONS = 5;
export const MAX_QUOTES_PER_ITEM = 2;
export const MAX_ITEMS = 4;
export const MAX_DECISIONS = 3;
const MAX_TEXT = 600;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max = MAX_TEXT): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export interface Counter {
    quotesDropped: number;
    sentencesDropped: number;
}

export const newCounter = (): Counter => ({ quotesDropped: 0, sentencesDropped: 0 });

// ── Mission read (one batch) ─────────────────────────────────────────────

export interface BatchContext {
    /** Alias (A1…) → the call read. */
    calls: Map<string, ReadCall>;
    /** Alias (S1…) → CRM user id. */
    sdrs: Map<string, string>;
}

function quoteFrom(alias: unknown, text: unknown, ctx: BatchContext, counter: Counter): BriefQuote | null {
    const call = typeof alias === "string" ? ctx.calls.get(alias.trim()) : undefined;
    if (!call || typeof text !== "string" || !text.trim()) {
        if (typeof text === "string" && text.trim()) counter.quotesDropped += 1;
        return null;
    }
    const ok = verifyQuote(text, call.text);
    if (!ok) {
        counter.quotesDropped += 1;
        return null;
    }
    return { callId: call.id, text: ok };
}

function points(list: unknown, ctx: BatchContext, counter: Counter): { text: string; quote: BriefQuote | null }[] {
    return arr(list)
        .filter(isObj)
        .map((p) => ({ text: str(p.texte), quote: quoteFrom(p.appel, p.citation, ctx, counter) }))
        .filter((p) => p.text)
        .slice(0, MAX_ITEMS);
}

export function parseMissionRead(raw: unknown, ctx: BatchContext, counter: Counter): MissionRead {
    const o = isObj(raw) ? raw : {};
    const objections = arr(o.objections)
        .filter(isObj)
        .map((x) => {
            const calls = new Set(arr(x.appels).map((a) => (typeof a === "string" ? ctx.calls.get(a.trim())?.id : undefined)).filter((v): v is string => !!v));
            const quotes = arr(x.citations)
                .filter(isObj)
                .map((q) => quoteFrom(q.appel, q.texte, ctx, counter))
                .filter((q): q is BriefQuote => !!q);
            for (const q of quotes) calls.add(q.callId);
            return { label: str(x.libelle, 120), count: calls.size, quotes: quotes.slice(0, MAX_QUOTES_PER_ITEM) };
        })
        .filter((x) => x.label && x.count > 0);

    const sdrs = arr(o.sdr)
        .filter(isObj)
        .map((x) => {
            const sdrId = typeof x.sdr === "string" ? ctx.sdrs.get(x.sdr.trim()) : undefined;
            if (!sdrId) return null;
            const replayCall = typeof x.appel_a_reecouter === "string" ? ctx.calls.get(x.appel_a_reecouter.trim()) : undefined;
            // The call to replay must be one of theirs.
            const own = replayCall && replayCall.sdrUserId === sdrId ? replayCall : undefined;
            const replay = own ? (quoteFrom(x.appel_a_reecouter, x.citation, ctx, counter) ?? { callId: own.id, text: "" }) : null;
            return { sdrId, strength: str(x.point_fort, 300), fix: str(x.a_corriger, 300), replay };
        })
        .filter((x): x is NonNullable<typeof x> => !!x && (!!x.strength || !!x.fix));

    const rdvRisks = arr(o.rdv_a_risque)
        .filter(isObj)
        .map((x) => {
            const call = typeof x.appel === "string" ? ctx.calls.get(x.appel.trim()) : undefined;
            // Only a call that really ended in a booked RDV can be an RDV at risk.
            if (!call || call.result !== "MEETING_BOOKED") return null;
            return { callId: call.id, reason: str(x.raison, 300), quote: quoteFrom(x.appel, x.citation, ctx, counter) };
        })
        .filter((x): x is NonNullable<typeof x> => !!x && !!x.reason);

    return {
        summary: str(o.resume, 800),
        objections,
        signals: points(o.signaux, ctx, counter),
        pitchWorks: points(o.pitch_marche, ctx, counter),
        pitchFails: points(o.pitch_bloque, ctx, counter),
        sdrs,
        rdvRisks,
    };
}

/** Batches of one mission → one read: objections merged by label (call counts added), lists concatenated. */
export function mergeReads(reads: MissionRead[]): MissionRead {
    const byLabel = new Map<string, MissionRead["objections"][number]>();
    for (const r of reads) {
        for (const o of r.objections) {
            const k = fold(o.label);
            const cur = byLabel.get(k);
            if (cur) {
                cur.count += o.count;
                cur.quotes = [...cur.quotes, ...o.quotes].slice(0, MAX_QUOTES_PER_ITEM);
            } else byLabel.set(k, { ...o, quotes: [...o.quotes] });
        }
    }
    const sdrs = new Map<string, MissionRead["sdrs"][number]>();
    for (const r of reads) for (const s of r.sdrs) if (!sdrs.has(s.sdrId) || (!sdrs.get(s.sdrId)!.replay?.text && s.replay?.text)) sdrs.set(s.sdrId, s);
    return {
        summary: reads.map((r) => r.summary).filter(Boolean).join(" "),
        objections: [...byLabel.values()].sort((a, b) => b.count - a.count).slice(0, MAX_OBJECTIONS),
        signals: reads.flatMap((r) => r.signals).slice(0, MAX_ITEMS),
        pitchWorks: reads.flatMap((r) => r.pitchWorks).slice(0, MAX_ITEMS),
        pitchFails: reads.flatMap((r) => r.pitchFails).slice(0, MAX_ITEMS),
        sdrs: [...sdrs.values()],
        rdvRisks: reads.flatMap((r) => r.rdvRisks),
    };
}

// ── Figures guard ────────────────────────────────────────────────────────

/** Every figure the brief may state: the code's counts, objection counts, the dates' digits. */
export function allowedNumbers(input: { team: Figures; missions: { figures: Figures; read: MissionRead }[]; sdrs: { figures: Figures }[]; labels: string[] }): string[] {
    const out = new Set<string>();
    const add = (f: Figures) => Object.values(f).forEach((v) => out.add(String(v)));
    add(input.team);
    for (const m of input.missions) {
        add(m.figures);
        for (const o of m.read.objections) out.add(String(o.count));
    }
    for (const s of input.sdrs) add(s.figures);
    for (const l of input.labels) for (const d of l.match(/\d+/g) ?? []) out.add(d);
    return [...out];
}

/** Drops each sentence that states a figure outside `allowed`. */
export function scrub(text: string, allowed: string[], counter: Counter): string {
    if (!text) return "";
    const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
    const kept = sentences.filter((s) => {
        const bad = findUnverifiedNumbers(s, allowed).length > 0;
        if (bad) counter.sentencesDropped += 1;
        return !bad;
    });
    return kept.join("").trim();
}

// ── Final write-up ───────────────────────────────────────────────────────

export interface FinalContext {
    /** Alias (M1…) → mission id. */
    missions: Map<string, string>;
    sdrs: Map<string, string>;
    allowed: string[];
}

export interface FinalTexts {
    headline: string;
    decisions: BriefDecision[];
    missions: Map<string, { headline: string; prospectsSay: string; pitchChange: string }>;
    sdrs: Map<string, { strength: string; fix: string }>;
}

export function parseFinal(raw: unknown, ctx: FinalContext, counter: Counter): FinalTexts {
    const o = isObj(raw) ? raw : {};
    const s = (v: unknown, max?: number) => scrub(str(v, max), ctx.allowed, counter);
    const ref = (map: Map<string, string>, v: unknown) => (typeof v === "string" ? (map.get(v.trim()) ?? null) : null);

    const decisions = arr(o.decisions)
        .filter(isObj)
        .map((d) => ({ title: s(d.titre, 160), why: s(d.pourquoi, 400), missionId: ref(ctx.missions, d.mission), sdrId: ref(ctx.sdrs, d.sdr) }))
        .filter((d) => d.title)
        .slice(0, MAX_DECISIONS);

    const missions = new Map<string, { headline: string; prospectsSay: string; pitchChange: string }>();
    for (const m of arr(o.missions).filter(isObj)) {
        const id = ref(ctx.missions, m.mission);
        if (id && !missions.has(id)) missions.set(id, { headline: s(m.en_bref, 300), prospectsSay: s(m.ce_que_disent_les_prospects), pitchChange: s(m.a_changer_dans_le_pitch) });
    }
    const sdrs = new Map<string, { strength: string; fix: string }>();
    for (const x of arr(o.sdr).filter(isObj)) {
        const id = ref(ctx.sdrs, x.sdr);
        if (id && !sdrs.has(id)) sdrs.set(id, { strength: s(x.point_fort, 300), fix: s(x.a_corriger, 300) });
    }
    return { headline: s(o.titre, 240), decisions, missions, sdrs };
}

// ── Assembly ─────────────────────────────────────────────────────────────

export interface AssembleInput {
    readLabel: string;
    briefLabel: string;
    team: Figures;
    missions: { missionId: string; name: string; client: string | null; figures: Figures; read: MissionRead; callInfo: Map<string, { company: string | null; sdrId: string | null }> }[];
    sdrs: { sdrId: string; name: string; figures: Figures }[];
    final: FinalTexts;
    vaultGaps: BriefSections["vaultGaps"];
    feedback: BriefSections["feedback"];
    allowed: string[];
    counter: Counter;
}

export function assemble(input: AssembleInput): BriefSections {
    const { final, counter, allowed } = input;
    const nameOf = new Map(input.sdrs.map((s) => [s.sdrId, s.name]));

    const missions: BriefMission[] = input.missions
        .filter((m) => m.figures.calls > 0 || m.figures.conversations > 0)
        .map((m) => {
            const t = final.missions.get(m.missionId);
            return {
                missionId: m.missionId,
                name: m.name,
                client: m.client,
                figures: m.figures,
                headline: t?.headline || scrub(m.read.summary.split(/(?<=[.!?])\s/)[0] ?? "", allowed, counter),
                prospectsSay: t?.prospectsSay ?? "",
                pitchChange: t?.pitchChange ?? "",
                objections: m.read.objections,
                signals: m.read.signals,
                pitchWorks: m.read.pitchWorks,
                pitchFails: m.read.pitchFails,
            };
        })
        .sort((a, b) => b.figures.conversations - a.figures.conversations || b.figures.calls - a.figures.calls);

    // One line per SDR: the final write-up's, else the first mission's observation; the replay from any mission.
    const observed = new Map<string, MissionRead["sdrs"][number]>();
    for (const m of input.missions) for (const s of m.read.sdrs) if (!observed.has(s.sdrId) || (!observed.get(s.sdrId)!.replay?.text && s.replay?.text)) observed.set(s.sdrId, s);
    const sdrs: BriefSdr[] = input.sdrs
        .filter((s) => s.figures.calls > 0)
        .map((s) => {
            const t = final.sdrs.get(s.sdrId);
            const o = observed.get(s.sdrId);
            return {
                sdrId: s.sdrId,
                name: s.name,
                figures: s.figures,
                strength: t?.strength || (o ? scrub(o.strength, allowed, counter) : ""),
                fix: t?.fix || (o ? scrub(o.fix, allowed, counter) : ""),
                replay: o?.replay ?? null,
            };
        })
        .sort((a, b) => b.figures.conversations - a.figures.conversations || b.figures.calls - a.figures.calls);

    const rdvRisks: BriefRdvRisk[] = input.missions.flatMap((m) =>
        m.read.rdvRisks.map((r) => {
            const info = m.callInfo.get(r.callId);
            const sdrId = info?.sdrId ?? null;
            return {
                callId: r.callId,
                missionId: m.missionId,
                mission: m.name,
                company: info?.company ?? null,
                sdrId,
                sdr: sdrId ? (nameOf.get(sdrId) ?? null) : null,
                reason: scrub(r.reason, allowed, counter),
                quote: r.quote,
            };
        }),
    );

    return {
        readLabel: input.readLabel,
        briefLabel: input.briefLabel,
        headline: final.headline,
        team: input.team,
        decisions: final.decisions,
        missions,
        sdrs,
        rdvRisks: rdvRisks.filter((r) => r.reason),
        vaultGaps: input.vaultGaps,
        feedback: input.feedback,
    };
}

// ── Slack (team level) ───────────────────────────────────────────────────

/** Folded names to keep out of Slack: each full name and each first name of 3+ letters. */
export function nameTokens(names: string[]): string[] {
    const out = new Set<string>();
    for (const n of names) {
        const f = fold(n);
        if (f.length >= 3) out.add(f);
        for (const part of f.split(" ")) if (part.length >= 3) out.add(part);
    }
    return [...out];
}

/** Drops each sentence that names an SDR. */
export function withoutNames(text: string, tokens: string[]): string {
    if (!text || !tokens.length) return text;
    const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
    return sentences
        .filter((s) => {
            const f = ` ${fold(s)} `;
            return !tokens.some((t) => f.includes(` ${t} `));
        })
        .join("")
        .trim();
}

const n = (v: number, one: string, many: string) => `${v.toLocaleString("fr-FR")} ${v > 1 ? many : one}`;

export function slackText(sections: BriefSections, sdrNames: string[], link: string | null): string {
    const tokens = nameTokens(sdrNames);
    const clean = (t: string) => withoutNames(t, tokens);
    const t = sections.team;
    const lines: string[] = [];
    lines.push(`*Brief du matin · ${sections.briefLabel}* (journée du ${sections.readLabel.toLowerCase()})`);
    const head = clean(sections.headline);
    if (head) lines.push(head);
    lines.push("");
    lines.push(`*La veille* : ${n(t.calls, "appel", "appels")} · ${n(t.reached, "joint", "joints")} · ${n(t.meetings, "RDV", "RDV")} · ${n(t.conversations, "conversation lue", "conversations lues")}`);

    const decisions = sections.decisions.filter((d) => !d.sdrId).map((d) => ({ title: clean(d.title), why: clean(d.why) })).filter((d) => d.title);
    if (decisions.length) {
        lines.push("", "*À décider aujourd’hui*");
        decisions.forEach((d, i) => lines.push(`${i + 1}. ${d.title}${d.why ? ` — ${d.why}` : ""}`));
    }
    const missions = sections.missions.slice(0, 6);
    if (missions.length) {
        lines.push("", "*Par mission*");
        for (const m of missions) {
            const top = m.objections[0];
            const bits = [clean(m.headline), top ? `Objection n°1 : « ${top.label} » (${n(top.count, "appel", "appels")}).` : ""].filter(Boolean).join(" ");
            lines.push(`• *${m.name}*${m.client ? ` (${m.client})` : ""} : ${n(m.figures.calls, "appel", "appels")}, ${n(m.figures.meetings, "RDV", "RDV")}${bits ? ` — ${bits}` : ""}`);
        }
    }
    if (sections.rdvRisks.length) lines.push("", `*RDV à risque* : ${sections.rdvRisks.length}, détail dans Pilotage.`);
    const gaps = sections.vaultGaps.reduce((s, g) => s + Math.max(0, g.logged - g.inVault), 0);
    if (gaps > 0) lines.push(`*Coffre d’appels* : ${n(gaps, "appel noté au CRM absent", "appels notés au CRM absents")} du coffre.`);
    if (link) lines.push("", `<${link}|Ouvrir le brief complet>`);
    return lines.join("\n");
}

// ── Aliases left in the text ─────────────────────────────────────────────

const VERBATIM_KEYS = new Set(["quote", "quotes", "replay"]);

/**
 * The model sometimes writes « S1 » or « M2 » in its prose. Replaces S/M aliases by the name
 * they stand for and call aliases (A3) by « un appel », in every string of the sections except
 * the quotes (said on the call, kept verbatim).
 */
export function unalias<T>(value: T, names: Map<string, string>): T {
    const fix = (t: string) =>
        t.replace(/\b([SM]\d{1,3})\b/g, (m) => names.get(m) ?? m).replace(/\b(?:l['’]appel |l['’])?A\d{1,3}\b/g, "un appel");
    const walk = (v: unknown, key: string | null): unknown => {
        if (key && VERBATIM_KEYS.has(key)) return v;
        if (typeof v === "string") return fix(v);
        if (Array.isArray(v)) return v.map((x) => walk(x, null));
        if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
        return v;
    };
    return walk(value, null) as T;
}
