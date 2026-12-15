import { test } from "node:test";
import assert from "node:assert/strict";
import { pickEmailOpened, type OpenHit } from "./email-opened";
import { compareQueueRows, type QueueOrderRow } from "./queue-order";

const hit = (contactId: string, at: string, extra: Partial<OpenHit> = {}): OpenHit => ({
    contactId, at: new Date(at), opens: 1, clicks: 0, subject: "Suite à notre appel", sentById: "sdr1", ...extra,
});

test("an open after the last action qualifies, with the latest open", () => {
    const out = pickEmailOpened(
        [{ contact_id: "c1", last_action_created: new Date("2026-12-14T10:00:00Z") }],
        [hit("c1", "2026-12-14T12:00:00Z"), hit("c1", "2026-12-15T08:00:00Z", { opens: 3, clicks: 1 })],
    );
    const s = out.get("c1");
    assert.ok(s);
    assert.equal(s.openedAt.toISOString(), "2026-12-15T08:00:00.000Z");
    assert.equal(s.clicked, true);
    assert.equal(s.opens, 3);
});

test("anything logged after the open closes the signal", () => {
    const out = pickEmailOpened(
        [{ contact_id: "c1", last_action_created: new Date("2026-12-15T09:00:00Z") }],
        [hit("c1", "2026-12-15T08:00:00Z")],
    );
    assert.equal(out.size, 0);
});

test("company rows and contacts without opens are ignored", () => {
    const out = pickEmailOpened(
        [{ contact_id: null, last_action_created: null }, { contact_id: "c2", last_action_created: null }],
        [hit("c1", "2026-12-15T08:00:00Z")],
    );
    assert.equal(out.size, 0);
});

const row = (p: Partial<QueueOrderRow>): QueueOrderRow => ({
    contact_id: "x", contact_phone: "0600000000", company_phone: null, contact_status: "ACTIONABLE",
    last_action_result: null, last_action_created: null, last_action_callback_date: null, _priorityOrder: 2, ...p,
});

test("email opened goes above never-called rows, freshest open first", () => {
    const fresh = row({ contact_id: "fresh" });
    const oldOpen = row({ contact_id: "old", last_action_result: "ENVOIE_MAIL", _priorityOrder: 0, _priorityLabel: "EMAIL_OPENED", _openedAt: new Date("2026-12-14T08:00:00Z") });
    const newOpen = row({ contact_id: "new", last_action_result: "ENVOIE_MAIL", _priorityOrder: 0, _priorityLabel: "EMAIL_OPENED", _openedAt: new Date("2026-12-15T08:00:00Z") });
    const sorted = [fresh, oldOpen, newOpen].sort(compareQueueRows).map((r) => r.contact_id);
    assert.deepEqual(sorted, ["new", "old", "fresh"]);
});

test("an opened row without any number still sinks", () => {
    const noPhone = row({ contact_id: "np", contact_phone: null, _priorityLabel: "EMAIL_OPENED", _openedAt: new Date() });
    const fresh = row({ contact_id: "fresh" });
    assert.deepEqual([noPhone, fresh].sort(compareQueueRows).map((r) => r.contact_id), ["fresh", "np"]);
});
