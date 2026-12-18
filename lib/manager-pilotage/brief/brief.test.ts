import { test } from "node:test";
import assert from "node:assert/strict";
import { briefWindowFor, dayLabel, isBriefTime } from "./window";
import { batchByMission, capByChars, crmTranscriptText, eligible, prioritise, renderTranscript, type ReadCall } from "./select";
import { fold, verifyQuote } from "./quotes";
import { allowedNumbers, assemble, mergeReads, nameTokens, newCounter, parseFinal, parseMissionRead, scrub, slackText, unalias, withoutNames, type BatchContext } from "./compile";
import type { Figures } from "./types";

const none = new Set<string>();

// ── window ───────────────────────────────────────────────────────────────

test("Wednesday 08:05 Paris reads Tuesday, midnight to midnight", () => {
    const w = briefWindowFor(new Date("2026-12-16T07:05:00Z"), none)!;
    assert.equal(w.briefDate, "2026-12-16");
    assert.equal(w.readDay, "2026-12-15");
    assert.equal(w.from.toISOString(), "2026-12-14T23:00:00.000Z");
    assert.equal(w.to.toISOString(), "2026-12-15T23:00:00.000Z");
});

test("Monday reads Friday plus the weekend; no brief on Saturday; a holiday is skipped", () => {
    const mon = briefWindowFor(new Date("2026-12-14T08:00:00Z"), none)!;
    assert.equal(mon.readDay, "2026-12-11");
    assert.equal(mon.to.toISOString(), "2026-12-13T23:00:00.000Z");
    assert.equal(briefWindowFor(new Date("2026-12-12T08:00:00Z"), none), null);
    const afterHoliday = briefWindowFor(new Date("2026-12-16T08:00:00Z"), new Set(["2026-12-15"]))!;
    assert.equal(afterHoliday.readDay, "2026-12-14");
});

test("brief time: from 08:00 Paris, winter and summer", () => {
    assert.equal(isBriefTime(new Date("2026-12-16T06:59:00Z"), none), false);
    assert.equal(isBriefTime(new Date("2026-12-16T07:00:00Z"), none), true);
    assert.equal(isBriefTime(new Date("2026-06-17T05:59:00Z"), none), false);
    assert.equal(isBriefTime(new Date("2026-06-17T06:00:00Z"), none), true);
    assert.equal(dayLabel("2026-12-15"), "Mardi 15 décembre");
});

// ── select ───────────────────────────────────────────────────────────────

test("eligible: transcript, mission link and 45 s; RDV first then longest", () => {
    const listed = [
        { id: "a", durationSec: 40, hasTranscript: true, missionId: "m", result: null, sdrUserId: null },
        { id: "b", durationSec: 300, hasTranscript: false, missionId: "m", result: null, sdrUserId: null },
        { id: "c", durationSec: 60, hasTranscript: true, missionId: null, result: null, sdrUserId: null },
        { id: "d", durationSec: 90, hasTranscript: true, missionId: "m", result: "INTERESTED", sdrUserId: null },
        { id: "e", durationSec: 50, hasTranscript: true, missionId: "m", result: "MEETING_BOOKED", sdrUserId: null },
        { id: "f", durationSec: 200, hasTranscript: true, missionId: "m", result: "REFUS", sdrUserId: null },
    ];
    assert.deepEqual(prioritise(eligible(listed)).map((c) => c.id), ["e", "f", "d"]);
});

const rc = (id: string, missionId: string, chars: number, over: Partial<ReadCall> = {}): ReadCall => ({ id, missionId, sdrUserId: "u1", durationSec: 60, result: null, actionId: null, text: "x".repeat(chars), ...over });

test("character cap keeps priority order and counts the skipped; batches per mission", () => {
    const { kept, skipped } = capByChars([rc("1", "m1", 50), rc("2", "m1", 80), rc("3", "m2", 40)], 100);
    assert.deepEqual(kept.map((c) => c.id), ["1", "3"]);
    assert.equal(skipped, 1);
    const b = batchByMission([rc("1", "m1", 60), rc("2", "m1", 60), rc("3", "m1", 30), rc("4", "m2", 500)], 100);
    assert.deepEqual(b.get("m1")!.map((x) => x.map((c) => c.id)), [["1"], ["2", "3"]]);
    assert.deepEqual(b.get("m2")!.map((x) => x.map((c) => c.id)), [["4"]]);
});

test("transcript: speaker lines, same speaker merged, capped", () => {
    const t = renderTranscript(
        [
            { speaker: "SDR", text: "Bonjour," },
            { speaker: "SDR", text: "je vous appelle de la part d’Acme." },
            { speaker: "PROSPECT", text: "  On a déjà un prestataire. " },
        ],
        null,
    );
    assert.equal(t, "SDR : Bonjour, je vous appelle de la part d’Acme.\nPROSPECT : On a déjà un prestataire.");
    assert.match(renderTranscript(null, "a".repeat(50), 10), /^a{10}\n\[… transcription coupée\]$/);
});

// ── quotes ───────────────────────────────────────────────────────────────

const TRANSCRIPT = "SDR : Vous gérez comment la prospection aujourd’hui ?\nPROSPECT : Franchement, on a déjà un prestataire et le budget est bouclé jusqu'en juin.";

test("a quote matches despite accents, apostrophes and case; a rewritten one does not", () => {
    assert.equal(verifyQuote("« On a déjà un prestataire et le budget est bouclé »", TRANSCRIPT), "On a déjà un prestataire et le budget est bouclé");
    assert.ok(verifyQuote("le budget est boucle jusqu’en juin", TRANSCRIPT));
    assert.equal(verifyQuote("PROSPECT : franchement, on a déjà un prestataire", TRANSCRIPT), "franchement, on a déjà un prestataire");
    assert.equal(verifyQuote("nous avons déjà un prestataire", TRANSCRIPT), null);
    assert.equal(verifyQuote("déjà", TRANSCRIPT), null);
    assert.equal(fold("Déjà, l’été !"), "deja l ete");
});

// ── compile ──────────────────────────────────────────────────────────────

const callA1 = rc("vault-1", "m1", 0, { text: TRANSCRIPT, sdrUserId: "u1", result: "MEETING_BOOKED" });
const callA2 = rc("vault-2", "m1", 0, { text: "PROSPECT : Rappelez-moi en janvier, là c'est la clôture.", sdrUserId: "u2" });
const ctx: BatchContext = { calls: new Map([["A1", callA1], ["A2", callA2]]), sdrs: new Map([["S1", "u1"], ["S2", "u2"]]) };

test("mission read: unknown aliases and invented quotes dropped, objection count = distinct calls", () => {
    const counter = newCounter();
    const read = parseMissionRead(
        {
            resume: "Les prospects ont déjà un prestataire.",
            objections: [
                { libelle: "Déjà un prestataire", appels: ["A1", "A1", "A9"], citations: [{ appel: "A1", texte: "on a déjà un prestataire" }, { appel: "A2", texte: "phrase inventée par le modèle" }] },
                { libelle: "Timing", appels: ["A2"], citations: [] },
                { libelle: "Fantôme", appels: ["A7"] },
            ],
            sdr: [
                { sdr: "S1", point_fort: "Bonne question d'ouverture", a_corriger: "Creuser le budget", appel_a_reecouter: "A1", citation: "Vous gérez comment la prospection" },
                { sdr: "S2", point_fort: "Ton calme", a_corriger: "", appel_a_reecouter: "A1", citation: "x" },
                { sdr: "S9", point_fort: "?", a_corriger: "?" },
            ],
            rdv_a_risque: [
                { appel: "A1", raison: "Budget bouclé jusqu'en juin", citation: "le budget est bouclé jusqu'en juin" },
                { appel: "A2", raison: "Pas un RDV", citation: "" },
            ],
        },
        ctx,
        counter,
    );
    assert.deepEqual(read.objections.map((o) => [o.label, o.count, o.quotes.length]), [["Déjà un prestataire", 1, 1], ["Timing", 1, 0]]);
    assert.equal(read.objections[0].quotes[0].callId, "vault-1");
    assert.equal(read.sdrs.length, 2);
    assert.equal(read.sdrs[0].replay?.callId, "vault-1");
    assert.equal(read.sdrs[1].replay, null, "S2 cannot be told to replay S1's call");
    assert.equal(read.rdvRisks.length, 1);
    assert.equal(counter.quotesDropped, 1);
});

test("merge: same objection across batches adds its call counts", () => {
    const counter = newCounter();
    const a = parseMissionRead({ objections: [{ libelle: "Timing", appels: ["A2"] }] }, ctx, counter);
    const b = parseMissionRead({ objections: [{ libelle: "timing", appels: ["A1"] }, { libelle: "Prix", appels: ["A1"] }] }, ctx, counter);
    const m = mergeReads([a, b]);
    assert.deepEqual(m.objections.map((o) => [o.label, o.count]), [["Timing", 2], ["Prix", 1]]);
});

const fig = (calls: number, reached: number, meetings: number, conversations = 0): Figures => ({ calls, reached, meetings, callbacks: 0, refusals: 0, conversations });

test("figures guard: a sentence with a number code did not compute is dropped", () => {
    const allowed = allowedNumbers({ team: fig(412, 96, 7, 58), missions: [], sdrs: [], labels: ["Mardi 15 décembre"] });
    const counter = newCounter();
    assert.equal(scrub("7 RDV hier sur 412 appels. Le taux de transformation est de 12 %. Bonne journée.", allowed, counter), "7 RDV hier sur 412 appels. Bonne journée.");
    assert.equal(counter.sentencesDropped, 1);
});

test("final write-up: aliases resolved, three decisions at most, unknown ids become null", () => {
    const counter = newCounter();
    const f = parseFinal(
        {
            titre: "Journée correcte, 7 RDV.",
            decisions: [
                { titre: "Revoir l'accroche Acme", pourquoi: "Les prospects disent avoir un prestataire.", mission: "M1" },
                { titre: "Coacher sur le budget", pourquoi: "Questions trop tardives.", sdr: "S1" },
                { titre: "Relancer les rappels de janvier", pourquoi: "Clôtures annuelles.", mission: "M9" },
                { titre: "Quatrième", pourquoi: "" },
            ],
            missions: [{ mission: "M1", en_bref: "Bon volume.", ce_que_disent_les_prospects: "Déjà équipés.", a_changer_dans_le_pitch: "Parler du coût caché." }],
        },
        { missions: new Map([["M1", "m1"]]), sdrs: new Map([["S1", "u1"]]), allowed: ["7"] },
        counter,
    );
    assert.equal(f.headline, "Journée correcte, 7 RDV.");
    assert.equal(f.decisions.length, 3);
    assert.equal(f.decisions[0].missionId, "m1");
    assert.equal(f.decisions[1].sdrId, "u1");
    assert.equal(f.decisions[2].missionId, null);
    assert.equal(f.missions.get("m1")?.pitchChange, "Parler du coût caché.");
});

test("Slack text: team level, no SDR decision, no sentence naming an SDR", () => {
    const counter = newCounter();
    const read = parseMissionRead(
        { objections: [{ libelle: "Déjà un prestataire", appels: ["A1", "A2"] }], rdv_a_risque: [{ appel: "A1", raison: "Budget bouclé", citation: "" }] },
        ctx,
        counter,
    );
    const final = parseFinal(
        {
            titre: "Bonne journée. Anaïs a porté l'équipe.",
            decisions: [
                { titre: "Revoir l'accroche", pourquoi: "Objection récurrente.", mission: "M1" },
                { titre: "Coacher Bilel", pourquoi: "Questions tardives.", sdr: "S2" },
            ],
            missions: [{ mission: "M1", en_bref: "Volume solide. Merci Anaïs Martin." }],
        },
        { missions: new Map([["M1", "m1"]]), sdrs: new Map([["S1", "u1"], ["S2", "u2"]]), allowed: [] },
        counter,
    );
    const sections = assemble({
        readLabel: "Mardi 15 décembre",
        briefLabel: "Mercredi 16 décembre",
        team: fig(412, 96, 7, 58),
        missions: [{ missionId: "m1", name: "Acme", client: "Acme SA", figures: fig(300, 70, 5, 40), read, callInfo: new Map([["vault-1", { company: "Durand SAS", sdrId: "u1" }]]) }],
        sdrs: [
            { sdrId: "u1", name: "Anaïs Martin", figures: fig(200, 50, 4, 30) },
            { sdrId: "u2", name: "Bilel Haddad", figures: fig(100, 20, 1, 10) },
        ],
        final,
        vaultGaps: [{ sdrId: "u2", sdr: "Bilel Haddad", logged: 20, inVault: 15 }],
        feedback: { received: 1, expected: 2, blockers: [] },
        allowed: [],
        counter,
    });
    assert.equal(sections.rdvRisks[0].company, "Durand SAS");
    assert.equal(sections.rdvRisks[0].sdr, "Anaïs Martin");
    const text = slackText(sections, ["Anaïs Martin", "Bilel Haddad"], "https://app.example/manager/pilotage");
    assert.doesNotMatch(text, /Anaïs|Bilel|Martin|Haddad/);
    assert.match(text, /Bonne journée\./);
    assert.match(text, /1\. Revoir l'accroche — Objection récurrente\./);
    assert.doesNotMatch(text, /Coacher/);
    assert.match(text, /Objection n°1 : « Déjà un prestataire » \(2 appels\)/);
    assert.match(text, /\*RDV à risque\* : 1/);
    assert.match(text, /5 appels notés au CRM absents du coffre/);
    assert.match(text, /<https:\/\/app\.example\/manager\/pilotage\|Ouvrir le brief complet>/);
});

test("name tokens and sentence removal", () => {
    const tokens = nameTokens(["Anaïs Martin", "Al B"]);
    assert.deepEqual(tokens.sort(), ["al b", "anais", "anais martin", "martin"].sort());
    assert.equal(withoutNames("Très bien. Bravo à anaïs ! Fin.", tokens), "Très bien. Fin.");
});

test("CRM transcripts: USER / EXTERNAL become SDR / PROSPECT lines", () => {
    assert.equal(crmTranscriptText("EXTERNAL: Oui, allô. USER: Oui, bonjour. EXTERNAL:   Je vous écoute."), "PROSPECT : Oui, allô.\nSDR : Oui, bonjour.\nPROSPECT : Je vous écoute.");
    assert.equal(crmTranscriptText("Conversation : Allô ? Oui, bonjour."), "Allô ? Oui, bonjour.");
});

test("aliases left in prose become names; quotes stay verbatim", () => {
    const names = new Map([["S1", "Anaïs Morales"], ["M2", "Acme"]]);
    const out = unalias({ strength: "S1 reste calme.", why: "Sur M2, l'appel A3 le montre.", replay: { callId: "x", text: "S1 dit bonjour" }, quotes: [{ text: "A3" }] }, names);
    assert.equal(out.strength, "Anaïs Morales reste calme.");
    assert.equal(out.why, "Sur Acme, un appel le montre.");
    assert.equal(out.replay.text, "S1 dit bonjour");
    assert.equal(out.quotes[0].text, "A3");
});

test("brief model: gpt-4.1-mini by default, env first, DeepSeek-only agencies keep DeepSeek", async () => {
    const { briefModel, BRIEF_DEFAULT_MODEL } = await import("./pick-model");
    assert.equal(BRIEF_DEFAULT_MODEL, "gpt-4.1-mini");
    assert.equal(briefModel("mission", {}), "gpt-4.1-mini");
    assert.equal(briefModel("final", {}), "gpt-4.1-mini");
    assert.equal(briefModel("mission", { PILOTAGE_BRIEF_MODEL: "gpt-5.5" }), "gpt-5.5");
    assert.equal(briefModel("final", { PILOTAGE_BRIEF_DEEP_MODEL: "gpt-5.2" }), "gpt-5.2");
    assert.equal(briefModel("mission", { OPENAI_ASSISTANT_MODEL: "deepseek-chat", OPENAI_ASSISTANT_DEEP_MODEL: "deepseek-reasoner" }), "deepseek-chat");
    assert.equal(briefModel("final", { OPENAI_ASSISTANT_MODEL: "deepseek-chat", OPENAI_ASSISTANT_DEEP_MODEL: "deepseek-reasoner" }), "deepseek-reasoner");
});
