import { test } from "node:test";
import assert from "node:assert/strict";
import {
    appealWindowEnd,
    confirmationFor,
    courteousMessageDraft,
    decisionDue,
    easterKey,
    formatAge,
    frenchPublicHolidays,
    holidaysAround,
    isFinalNotValidated,
    latestOfRound,
    nextRound,
    oldestAgeMinutes,
    reasonLabel,
    refuseAppeal,
    refuseCompletion,
    refuseFollowUp,
    refuseSecondReviewer,
    secondListeningDue,
    sortQueue,
    sortReviews,
    standingReview,
    toCompleteDue,
    validateFollowUp,
    validateReview,
    workingDayDeadline,
    REASON_LABELS,
    SAS_REASONS,
    type ReviewContext,
    type ReviewRow,
} from "./rules";

const H = holidaysAround(new Date("2026-12-14T10:00:00Z"));
const MANDATORY = [
    { id: "c1", label: "Décide de l'achat" },
    { id: "c2", label: "Besoin exprimé" },
    { id: "c3", label: "Accepte le rendez-vous" },
];
const CTX: ReviewContext = { mandatory: MANDATORY, hasRecording: true, round: 1 };
const allMet = MANDATORY.map((c) => ({ criterionId: c.id, check: "MET" as const }));

// ── Calendar ──────────────────────────────────────────────────────────

test("holidays: Easter and the eleven French public holidays", () => {
    assert.equal(easterKey(2026), "2026-04-05");
    assert.equal(easterKey(2027), "2027-03-28");
    assert.equal(easterKey(2024), "2024-03-31");
    const y = frenchPublicHolidays(2026);
    assert.equal(y.length, 11);
    for (const k of ["2026-01-01", "2026-04-06", "2026-05-01", "2026-05-08", "2026-05-14", "2026-05-25", "2026-07-14", "2026-08-15", "2026-11-01", "2026-11-11", "2026-12-25"]) {
        assert.ok(y.includes(k), k);
    }
    // The year before and after are there too, for deadlines across New Year.
    assert.ok(H.has("2027-01-01") && H.has("2025-12-25"));
});

test("deadlines: end of the n-th working day after the Paris day, skipping weekends and holidays", () => {
    // Monday 14 Dec 2026, 15:00 Paris → Tuesday 15 Dec, 23:59:59.999 Paris (UTC+1).
    assert.equal(workingDayDeadline(new Date("2026-12-14T14:00:00Z"), 1, H).toISOString(), "2026-12-15T22:59:59.999Z");
    // Friday → Monday.
    assert.equal(workingDayDeadline(new Date("2026-12-18T10:00:00Z"), 1, H).toISOString(), "2026-12-21T22:59:59.999Z");
    // Saturday → Monday.
    assert.equal(workingDayDeadline(new Date("2026-12-19T10:00:00Z"), 1, H).toISOString(), "2026-12-21T22:59:59.999Z");
    // Thursday 24 Dec → Christmas skipped, weekend skipped → Monday 28.
    assert.equal(toCompleteDue(new Date("2026-12-24T10:00:00Z"), H).toISOString(), "2026-12-28T22:59:59.999Z");
    // 23:30 Paris on Monday is still Monday in Paris (22:30 UTC).
    assert.equal(workingDayDeadline(new Date("2026-12-14T22:30:00Z"), 1, H).toISOString(), "2026-12-15T22:59:59.999Z");
    // Summer time: Friday 10 July 2026 → Monday 13 July (14 July is a holiday but not reached).
    assert.equal(workingDayDeadline(new Date("2026-07-10T08:00:00Z"), 1, H).toISOString(), "2026-07-13T21:59:59.999Z");
});

test("deadlines: appeal window 5 working days, second listening 2 working days", () => {
    // Monday 14 Dec → 15,16,17,18,21 → Monday 21 evening.
    assert.equal(appealWindowEnd(new Date("2026-12-14T09:00:00Z"), H).toISOString(), "2026-12-21T22:59:59.999Z");
    // Wednesday 23 Dec → 24, (25 holiday), 28 → Monday 28 evening.
    assert.equal(secondListeningDue(new Date("2026-12-23T09:00:00Z"), H).toISOString(), "2026-12-28T22:59:59.999Z");
    // Across New Year: Wednesday 30 Dec → 31, (1 Jan holiday), 4, 5, 6, 7 → Thursday 7 Jan.
    assert.equal(appealWindowEnd(new Date("2026-12-30T09:00:00Z"), H).toISOString(), "2027-01-07T22:59:59.999Z");
});

test("decision due: one working day, and never after the meeting", () => {
    const booked = new Date("2026-12-14T09:00:00Z");
    assert.equal(decisionDue(booked, null, H).toISOString(), "2026-12-15T22:59:59.999Z");
    const soon = new Date("2026-12-15T08:00:00Z");
    assert.equal(decisionDue(booked, soon, H).toISOString(), soon.toISOString());
    assert.equal(decisionDue(booked, new Date("2026-12-20T08:00:00Z"), H).toISOString(), "2026-12-15T22:59:59.999Z");
});

// ── Decisions ─────────────────────────────────────────────────────────

test("validated: every mandatory criterion met, no reason", () => {
    const r = validateReview({ verdict: "VALIDATED", criteria: allMet, excerpt: "  « Oui, mardi me va. » ", excerptAt: 312.7 }, CTX);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.review.reason, null);
    assert.equal(r.review.excerpt, "« Oui, mardi me va. »");
    assert.equal(r.review.excerptAt, 312);
    assert.deepEqual(r.review.criteria.map((c) => [c.criterionId, c.label, c.check]), MANDATORY.map((c) => [c.id, c.label, "MET"]));
});

test("validated is impossible with a criterion not met, with a reason, without recording or without grille", () => {
    const oneMissing = [...allMet.slice(0, 2), { criterionId: "c3", check: "MISSING" as const }];
    const notMet = validateReview({ verdict: "VALIDATED", criteria: oneMissing }, CTX);
    assert.ok(!notMet.ok && notMet.errors.some((e) => e.includes("conforme")));

    const withReason = validateReview({ verdict: "VALIDATED", reason: "NO_NEED", criteria: allMet }, CTX);
    assert.ok(!withReason.ok && withReason.errors.some((e) => e.includes("pas de motif")));

    const noRec = validateReview({ verdict: "VALIDATED", criteria: allMet }, { ...CTX, hasRecording: false });
    assert.ok(!noRec.ok && noRec.errors.some((e) => e.includes("enregistrement manquant")));

    const noGrille = validateReview({ verdict: "VALIDATED", criteria: [] }, { ...CTX, mandatory: null });
    assert.ok(!noGrille.ok && noGrille.errors.some((e) => e.includes("grille")));
});

test("every mandatory criterion is judged exactly once, against this version only", () => {
    const partial = validateReview({ verdict: "VALIDATED", criteria: allMet.slice(0, 2) }, CTX);
    assert.ok(!partial.ok && partial.errors.some((e) => e.includes("« Accepte le rendez-vous »")));

    const twice = validateReview({ verdict: "VALIDATED", criteria: [...allMet, { criterionId: "c1", check: "MET" }] }, CTX);
    assert.ok(!twice.ok && twice.errors.some((e) => e.includes("deux fois")));

    const foreign = validateReview({ verdict: "VALIDATED", criteria: [...allMet, { criterionId: "other", check: "MET" }] }, CTX);
    assert.ok(!foreign.ok && foreign.errors.some((e) => e.includes("n'appartient pas")));

    const badCheck = validateReview({ verdict: "VALIDATED", criteria: [...allMet.slice(0, 2), { criterionId: "c3", check: "MAYBE" as "MET" }] }, CTX);
    assert.ok(!badCheck.ok);
});

test("not validated: reason, excerpt and advice required", () => {
    const crit = [...allMet.slice(0, 2), { criterionId: "c3", check: "CONTRADICTED" as const, note: " a dit « on verra » ", atSecond: 401 }];
    const bare = validateReview({ verdict: "NOT_VALIDATED", criteria: crit }, CTX);
    assert.ok(!bare.ok);
    if (bare.ok) return;
    assert.ok(bare.errors.some((e) => e.includes("motif")));
    assert.ok(bare.errors.some((e) => e.includes("extrait")));
    assert.ok(bare.errors.some((e) => e.includes("conseil")));

    const full = validateReview({ verdict: "NOT_VALIDATED", reason: "CONSENT_UNCERTAIN", criteria: crit, excerpt: "« On verra. »", advice: "Reformulez la date et faites-la répéter." }, CTX);
    assert.ok(full.ok);
    if (!full.ok) return;
    assert.deepEqual(full.review.criteria[2], { criterionId: "c3", label: "Accepte le rendez-vous", check: "CONTRADICTED", note: "a dit « on verra »", atSecond: 401 });
    // All criteria met can still be « non validé » (doublon, no recording notice).
    const dup = validateReview({ verdict: "NOT_VALIDATED", reason: "DUPLICATE", criteria: allMet, excerpt: "x", advice: "y" }, CTX);
    assert.ok(dup.ok);
});

test("no recording: only « non validé, enregistrement manquant »; that reason is refused when one is attached", () => {
    const noRec = { ...CTX, hasRecording: false };
    const ok = validateReview({ verdict: "NOT_VALIDATED", reason: "NO_RECORDING", criteria: [], advice: "Joignez l'enregistrement avant l'envoi au sas." }, noRec);
    assert.ok(ok.ok);
    const toComplete = validateReview({ verdict: "TO_COMPLETE", reason: "NO_RECORDING", criteria: [], advice: "x" }, noRec);
    assert.ok(!toComplete.ok);
    const otherReason = validateReview({ verdict: "NOT_VALIDATED", reason: "NO_NEED", criteria: [], advice: "x" }, noRec);
    assert.ok(!otherReason.ok);
    const attached = validateReview({ verdict: "NOT_VALIDATED", reason: "NO_RECORDING", criteria: allMet, excerpt: "x", advice: "y" }, CTX);
    assert.ok(!attached.ok && attached.errors.some((e) => e.includes("Un enregistrement est joint")));
});

test("to complete: a criterion to confirm, a reason, an advice; not on the second listening", () => {
    const crit = [...allMet.slice(0, 2), { criterionId: "c3", check: "MISSING" as const }];
    const ok = validateReview({ verdict: "TO_COMPLETE", reason: "DECISION_MAKER", criteria: crit, advice: "Rappelez pour confirmer qui signe." }, CTX);
    assert.ok(ok.ok);
    const allOk = validateReview({ verdict: "TO_COMPLETE", reason: "DECISION_MAKER", criteria: allMet, advice: "x" }, CTX);
    assert.ok(!allOk.ok);
    const round2 = validateReview({ verdict: "TO_COMPLETE", reason: "DECISION_MAKER", criteria: crit, advice: "x" }, { ...CTX, round: 2 });
    assert.ok(!round2.ok && round2.errors.some((e) => e.includes("définitive")));
});

test("confirmation mapping follows the schema contract", () => {
    assert.deepEqual(confirmationFor("VALIDATED"), { confirmationStatus: "CONFIRMED", cancellationReason: null });
    assert.deepEqual(confirmationFor("TO_COMPLETE"), { confirmationStatus: "PENDING", cancellationReason: null });
    assert.deepEqual(confirmationFor("NOT_VALIDATED"), { confirmationStatus: "CANCELLED", cancellationReason: "sas_not_validated" });
});

// ── Rounds and appeal ─────────────────────────────────────────────────

const at = (iso: string) => new Date(iso);
const r1 = (verdict: ReviewRow["verdict"], createdAt = at("2026-12-14T09:00:00Z")): ReviewRow => ({ round: 1, verdict, reviewerId: "m1", createdAt });

test("next round: first listening, a new attempt after each « à compléter », second listening only on request", () => {
    assert.deepEqual(nextRound([], null), { round: 1, attempt: 1 });
    assert.deepEqual(nextRound([r1("TO_COMPLETE")], null), { round: 1, attempt: 2 });
    const twice = [r1("TO_COMPLETE"), { ...r1("TO_COMPLETE", at("2026-12-15T09:00:00Z")), attempt: 2 }];
    assert.deepEqual(nextRound(twice, null), { round: 1, attempt: 3 });
    assert.ok("refusal" in nextRound([r1("VALIDATED")], null));
    assert.ok("refusal" in nextRound([r1("NOT_VALIDATED")], null));
    // The latest attempt decides: « à compléter » then validated is validated.
    assert.ok("refusal" in nextRound([r1("TO_COMPLETE"), { ...r1("VALIDATED"), attempt: 2 }], null));
    const appeal = { requestedById: "s1", requestedAt: at("2026-12-15T09:00:00Z"), decidedAt: null };
    assert.deepEqual(nextRound([r1("NOT_VALIDATED")], appeal), { round: 2, attempt: 1 });
    assert.deepEqual(nextRound([r1("TO_COMPLETE"), { ...r1("NOT_VALIDATED"), attempt: 2 }], appeal), { round: 2, attempt: 1 });
    const r2: ReviewRow = { round: 2, verdict: "VALIDATED", reviewerId: "m2", createdAt: at("2026-12-16T09:00:00Z") };
    assert.ok("refusal" in nextRound([r1("NOT_VALIDATED"), r2], { ...appeal, decidedAt: r2.createdAt }));
});

test("attempts: latest of a round, standing decision, history order", () => {
    const a1 = { ...r1("TO_COMPLETE"), attempt: 1 };
    const a2 = { ...r1("NOT_VALIDATED", at("2026-12-15T09:00:00Z")), attempt: 2 };
    const r2: ReviewRow = { round: 2, attempt: 1, verdict: "VALIDATED", reviewerId: "m2", createdAt: at("2026-12-16T09:00:00Z") };
    assert.equal(latestOfRound([a2, a1], 1), a2);
    assert.equal(latestOfRound([a1], 2), null);
    assert.equal(standingReview([a1, a2]), a2);
    assert.equal(standingReview([a2, r2, a1]), r2);
    assert.equal(standingReview([]), null);
    assert.deepEqual(sortReviews([r2, a2, a1]).map((r) => [r.round, r.attempt]), [[1, 1], [1, 2], [2, 1]]);
    // A round-1 « non validé » on attempt 2 opens the appeal and the final state like attempt 1 would.
    const base = { requesterId: "s1", meetingSdrId: "s1", appeal: null, now: at("2026-12-18T09:00:00Z"), holidays: H };
    assert.equal(refuseAppeal({ ...base, reviews: [a1, a2] }), null);
    assert.equal(isFinalNotValidated([a1, a2], null, at("2026-12-30T09:00:00Z"), H), true);
});

test("completion: the SDR who booked it, on the standing « à compléter », once, within its working day, with a note", () => {
    const tc = r1("TO_COMPLETE"); // Monday 14 Dec → due Tuesday 15 evening
    const base = { requesterId: "s1", meetingSdrId: "s1", reviews: [tc], note: "Le DAF signe, confirmé au rappel.", now: at("2026-12-15T10:00:00Z"), holidays: H };
    assert.equal(refuseCompletion(base), null);
    assert.ok(refuseCompletion({ ...base, requesterId: "s2" })?.includes("Seul le SDR"));
    assert.ok(refuseCompletion({ ...base, note: "  " })?.includes("phrase"));
    assert.ok(refuseCompletion({ ...base, note: "x".repeat(501) })?.includes("500"));
    assert.ok(refuseCompletion({ ...base, now: at("2026-12-15T23:30:00Z") })?.includes("passé"));
    assert.ok(refuseCompletion({ ...base, reviews: [{ ...tc, completedAt: at("2026-12-15T09:00:00Z") }] })?.includes("déjà"));
    assert.ok(refuseCompletion({ ...base, reviews: [tc, { ...r1("VALIDATED"), attempt: 2 }] })?.includes("pas « à compléter »"));
    assert.ok(refuseCompletion({ ...base, reviews: [r1("NOT_VALIDATED")] }));
});

test("second reviewer must be someone else", () => {
    assert.ok(refuseSecondReviewer("m1", "m1"));
    assert.equal(refuseSecondReviewer("m1", "m2"), null);
});

test("appeal: the SDR who booked it, on a round-1 « non validé », within 5 working days, once", () => {
    const base = { requesterId: "s1", meetingSdrId: "s1", reviews: [r1("NOT_VALIDATED")], appeal: null, now: at("2026-12-18T09:00:00Z"), holidays: H };
    assert.equal(refuseAppeal(base), null);
    assert.ok(refuseAppeal({ ...base, requesterId: "s2" })?.includes("Seul le SDR"));
    assert.ok(refuseAppeal({ ...base, reviews: [r1("VALIDATED")] }));
    assert.ok(refuseAppeal({ ...base, reviews: [r1("TO_COMPLETE")] }));
    assert.ok(refuseAppeal({ ...base, reviews: [] }));
    assert.ok(refuseAppeal({ ...base, appeal: { requestedById: "s1", requestedAt: at("2026-12-15T09:00:00Z"), decidedAt: null } })?.includes("déjà"));
    // Window ends Monday 21 Dec evening.
    assert.equal(refuseAppeal({ ...base, now: at("2026-12-21T22:00:00Z") }), null);
    assert.ok(refuseAppeal({ ...base, now: at("2026-12-21T23:30:00Z") })?.includes("5 jours ouvrés"));
});

test("final « non validé »: after the second listening, or once the window closed without request", () => {
    const nv = [r1("NOT_VALIDATED")];
    assert.equal(isFinalNotValidated(nv, null, at("2026-12-18T09:00:00Z"), H), false);
    assert.equal(isFinalNotValidated(nv, null, at("2026-12-22T09:00:00Z"), H), true);
    const appeal = { requestedById: "s1", requestedAt: at("2026-12-15T09:00:00Z"), decidedAt: null };
    assert.equal(isFinalNotValidated(nv, appeal, at("2026-12-30T09:00:00Z"), H), false);
    const r2 = (verdict: ReviewRow["verdict"]): ReviewRow => ({ round: 2, verdict, reviewerId: "m2", createdAt: at("2026-12-16T09:00:00Z") });
    assert.equal(isFinalNotValidated([...nv, r2("NOT_VALIDATED")], appeal, at("2026-12-16T10:00:00Z"), H), true);
    assert.equal(isFinalNotValidated([...nv, r2("VALIDATED")], appeal, at("2026-12-30T10:00:00Z"), H), false);
    assert.equal(isFinalNotValidated([r1("VALIDATED")], null, at("2026-12-30T10:00:00Z"), H), false);
});

// ── Queue and labels ──────────────────────────────────────────────────

test("queue: earliest decision due first, oldest age", () => {
    const items = [
        { id: "a", bookedAt: at("2026-12-14T09:00:00Z"), meetingAt: at("2026-12-30T09:00:00Z") },
        { id: "b", bookedAt: at("2026-12-14T11:00:00Z"), meetingAt: at("2026-12-15T08:00:00Z") }, // meeting tomorrow morning: first
        { id: "c", bookedAt: at("2026-12-11T15:00:00Z"), meetingAt: null }, // Friday: due Monday evening
    ];
    assert.deepEqual(sortQueue(items, H).map((i) => i.id), ["c", "b", "a"]);
    // Completed by the SDR: back at the top, whatever its due date.
    assert.deepEqual(sortQueue([...items, { id: "d", bookedAt: at("2026-12-10T09:00:00Z"), meetingAt: null, enteredAt: at("2026-12-14T12:00:00Z"), priority: true }], H).map((i) => i.id), ["d", "c", "b", "a"]);
    assert.equal(oldestAgeMinutes(items, at("2026-12-14T15:00:00Z")), 3 * 24 * 60);
    assert.equal(oldestAgeMinutes([], at("2026-12-14T15:00:00Z")), null);
    assert.equal(formatAge(null), "—");
    assert.equal(formatAge(42), "42 min");
    assert.equal(formatAge(200), "3 h 20");
    assert.equal(formatAge(3 * 24 * 60 + 61), "3 j 1 h");
});

test("labels: one French label per reason of the closed list", () => {
    assert.deepEqual(Object.keys(REASON_LABELS).sort(), [...SAS_REASONS].sort());
    assert.equal(reasonLabel("NO_RECORDING_NOTICE"), "annonce d'enregistrement absente");
    assert.equal(reasonLabel("DECISION_MAKER"), "décideur non conforme");
    assert.equal(reasonLabel("bogus"), null);
    assert.equal(reasonLabel(null), null);
});

test("courteous message: in the client's name, never names the platform", () => {
    const d = courteousMessageDraft({ prospectFirstName: "Claire", prospectLastName: "Martin", clientName: "Acme Logiciels", meetingAt: at("2026-12-17T09:00:00Z"), senderName: "Paul Durand" });
    assert.ok(d.body.startsWith("Bonjour Claire Martin,"));
    assert.ok(d.body.includes("jeudi 17 décembre"));
    assert.ok(d.body.trimEnd().endsWith("Paul Durand\nAcme Logiciels"));
    assert.ok(d.subject.includes("Acme Logiciels"));
    const anon = courteousMessageDraft({ clientName: "Acme" });
    assert.ok(anon.body.startsWith("Bonjour,"));
});

test("follow-up: courteous message needs the edited text, hand over records the choice only, once, on a final « non validé »", () => {
    assert.deepEqual(validateFollowUp({ followUp: "HAND_OVER", message: "ignored" }), { ok: true, followUp: "HAND_OVER", message: null });
    assert.deepEqual(validateFollowUp({ followUp: "COURTEOUS_MESSAGE", message: "  Bonjour,\nMerci.  " }), { ok: true, followUp: "COURTEOUS_MESSAGE", message: "Bonjour,\nMerci." });
    assert.equal(validateFollowUp({ followUp: "COURTEOUS_MESSAGE", message: " " }).ok, false);
    assert.equal(validateFollowUp({ followUp: "COURTEOUS_MESSAGE", message: "x".repeat(5001) }).ok, false);
    assert.equal(validateFollowUp({ followUp: "BOGUS" as "HAND_OVER" }).ok, false);

    const nv = [r1("NOT_VALIDATED")];
    const base = { reviews: nv, appeal: null, alreadyRecorded: false, holidays: H };
    assert.ok(refuseFollowUp({ ...base, now: at("2026-12-18T09:00:00Z") })?.includes("définitif"));
    assert.equal(refuseFollowUp({ ...base, now: at("2026-12-22T09:00:00Z") }), null);
    assert.ok(refuseFollowUp({ ...base, alreadyRecorded: true, now: at("2026-12-22T09:00:00Z") })?.includes("déjà"));
    assert.ok(refuseFollowUp({ ...base, reviews: [r1("VALIDATED")], now: at("2026-12-30T09:00:00Z") }));
});
