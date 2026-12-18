import { test } from "node:test";
import assert from "node:assert/strict";
import { sasHistoryEntries } from "./history";

const review = (round: number, attempt: number, verdict: string, verdictLabel: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
    round,
    attempt,
    verdict,
    verdictLabel,
    reason: null,
    reasonLabel: null,
    criteria: [],
    excerpt: null,
    excerptAt: null,
    advice: null,
    reviewer: { id: "m1", name: "Lucie" },
    createdAt,
    completedAt: null,
    completionNote: null,
    ...extra,
});

test("history: every attempt kept, the SDR's completion, the appeal and the follow-up, in time order", () => {
    const entries = sasHistoryEntries({
        meeting: { sdr: { id: "s1", name: "Karim" } } as never,
        reviews: [
            review(1, 1, "TO_COMPLETE", "À compléter", "2026-12-14T10:00:00Z", { reasonLabel: "décideur non conforme", completedAt: "2026-12-14T15:00:00Z", completionNote: "Le DAF signe" }),
            review(1, 2, "NOT_VALIDATED", "Non validé", "2026-12-15T09:00:00Z", { reasonLabel: "décideur non conforme" }),
            review(2, 1, "NOT_VALIDATED", "Non validé", "2026-12-17T09:00:00Z", { reviewer: { id: "m2", name: "Marc" } }),
        ] as never,
        appeal: { requestedAt: "2026-12-16T09:00:00Z", decidedAt: "2026-12-17T09:00:00Z", comment: null, due: "2026-12-18T22:59:59.999Z" },
        followUp: { choice: "HAND_OVER", label: "Remettre au client comme contact à suivre, non facturé", at: "2026-12-17T10:00:00Z", by: { id: "m2", name: "Marc" }, message: null },
    });
    assert.deepEqual(
        entries.map((e) => [e.actor, e.description, e.tone]),
        [
            ["Lucie", "Sas, décision 1 : à compléter (décideur non conforme)", "warning"],
            ["Karim", "Complété : « Le DAF signe »", "info"],
            ["Lucie", "Sas, décision 2 : non validé (décideur non conforme)", "danger"],
            ["Karim", "Seconde écoute demandée", "info"],
            ["Marc", "Seconde écoute : non validé", "danger"],
            ["Marc", "Suite : remettre au client comme contact à suivre, non facturé", "neutral"],
        ],
    );
});
