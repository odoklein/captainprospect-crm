// Order of the File d'appels, shared by the queue (/api/sdr/action-queue, the
// parallel dialer) and the single-lead card (/api/actions/next).
//
// Team rule (2026-12-12): the top of the queue is always someone nobody has
// called yet and who can be called right now — a contact with a number, or a
// company without contacts that has a switchboard. Callbacks, follow-ups and
// retries come after them, in their usual order; the Rappels page and the
// agenda still bring a callback up at its time. Rows with no number at all sink
// to the bottom, where they wait for enrichment.
//
// Exception (2026-12-15): a prospect who just opened one of our emails
// (EMAIL_OPENED, lib/sdr-queue/email-opened) goes above everything, freshest
// open first: it is the moment they are most likely to pick up.

import { otherPhones } from "./phones";

export interface QueueOrderRow {
    contact_id: string | null;
    primary_contact_id?: string | null;
    contact_phone: string | null;
    company_phone: string | null;
    contact_additional_phones?: unknown;
    company_additional_phones?: unknown;
    contact_status: string;
    has_contact_info?: boolean;
    last_action_result: string | null;
    last_action_created: Date | null;
    last_action_callback_date: Date | null;
    _priorityOrder: number;
    _priorityLabel?: string;
    /** When the prospect opened our email (EMAIL_OPENED rows only). */
    _openedAt?: Date | null;
}

const filled = (v: string | null | undefined) => !!v && v.trim() !== "";

/** The row's own direct line: the contact's number (or the company's, for a company row). */
function hasDirectPhone(r: QueueOrderRow): boolean {
    return r.contact_id
        ? filled(r.contact_phone) || otherPhones(r.contact_additional_phones, r.contact_phone).length > 0
        : filled(r.company_phone) || otherPhones(r.company_additional_phones, r.company_phone).length > 0;
}

/** Any number the SDR can dial from this row, switchboard included. */
export function rowHasPhone(r: QueueOrderRow): boolean {
    return hasDirectPhone(r)
        || filled(r.company_phone)
        || otherPhones(r.company_additional_phones, r.company_phone).length > 0;
}

/** -1 just opened our email, 0 never called with a number, 1 already worked with a number, 2 no number. */
export function queueTier(r: QueueOrderRow): -1 | 0 | 1 | 2 {
    if (!rowHasPhone(r)) return 2;
    if (r._priorityLabel === "EMAIL_OPENED") return -1;
    return r.last_action_result ? 1 : 0;
}

const statusRank = (s: string) => (s === "ACTIONABLE" ? 0 : s === "PARTIAL" ? 1 : 2);
const time = (d: Date | null, empty: number) => (d ? new Date(d).getTime() : empty);

export function compareQueueRows(a: QueueOrderRow, b: QueueOrderRow): number {
    const tier = queueTier(a) - queueTier(b);
    if (tier) return tier;
    if (queueTier(a) === -1) return time(b._openedAt ?? null, 0) - time(a._openedAt ?? null, 0);
    // The company's main contact (anti-doublon §5) goes first within a tier.
    const primary = (r: QueueOrderRow) => (r.contact_id && r.contact_id === r.primary_contact_id ? 0 : 1);
    if (queueTier(a) === 0) {
        // Fresh rows: a person's own line before a switchboard-only row.
        return primary(a) - primary(b)
            || (hasDirectPhone(a) === hasDirectPhone(b) ? 0 : hasDirectPhone(a) ? -1 : 1)
            || statusRank(a.contact_status) - statusRank(b.contact_status);
    }
    return a._priorityOrder - b._priorityOrder
        || primary(a) - primary(b)
        || statusRank(a.contact_status) - statusRank(b.contact_status)
        || time(a.last_action_callback_date, Infinity) - time(b.last_action_callback_date, Infinity)
        || time(a.last_action_created, 0) - time(b.last_action_created, 0);
}
