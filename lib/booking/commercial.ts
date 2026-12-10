// ============================================
// A client's commercial as the "Agendas" panel reads and writes it, and what a
// CLIENT account may see or change of it. Safe to import from the browser.
// ============================================

import { z } from "zod";
import { bookingLinksSchema, readBookingLinks, type BookingLink } from "./links";

export interface ContactEntry {
    value: string;
    label: string;
    isPrimary: boolean;
}

export interface AgendaCommercial {
    id: string;
    firstName: string;
    lastName: string;
    title: string | null;
    emails: ContactEntry[];
    phones: ContactEntry[];
    bookingLinks: BookingLink[];
    isActive: boolean;
    /** Managers only. */
    department?: string | null;
    territory?: string | null;
    notes?: string | null;
    portal?: { email: string; isActive: boolean } | null;
}

export interface AgendaData {
    companyUrl: string;
    commercials: AgendaCommercial[];
}

export function readContactEntries(json: unknown): ContactEntry[] {
    if (!Array.isArray(json)) return [];
    return json.flatMap((entry: unknown) => {
        const item = (typeof entry === "string" ? { value: entry } : entry) as Partial<ContactEntry> | null;
        if (!item || typeof item.value !== "string" || !item.value.trim()) return [];
        return [{ value: item.value, label: typeof item.label === "string" ? item.label : "Pro", isPrimary: item.isPrimary === true }];
    });
}

export function primaryValue(entries: ContactEntry[]): string {
    return (entries.find((e) => e.isPrimary) ?? entries[0])?.value ?? "";
}

/**
 * The panel edits one address and one number: this puts the typed value in the
 * primary entry and leaves the other entries as they are. "" removes it.
 */
export function withPrimaryValue(entries: ContactEntry[], value: string): ContactEntry[] {
    const index = Math.max(0, entries.findIndex((e) => e.isPrimary));
    const next = value.trim();
    if (!next) {
        return entries.filter((_, i) => i !== index).map((e, i) => ({ ...e, isPrimary: i === 0 }));
    }
    if (entries.length === 0) return [{ value: next, label: "Pro", isPrimary: true }];
    return entries.map((e, i) => ({ ...e, value: i === index ? next : e.value, isPrimary: i === index }));
}

interface CommercialRow {
    id: string;
    firstName: string;
    lastName: string;
    title: string | null;
    department: string | null;
    territory: string | null;
    notes: string | null;
    emails: unknown;
    phones: unknown;
    bookingLinks: unknown;
    isActive: boolean;
    portalUser?: { email: string; isActive: boolean } | null;
}

/** Internal notes, territory and portal account details never reach a CLIENT account. */
export function toAgendaCommercial(row: CommercialRow, viewerRole: string): AgendaCommercial {
    const shared: AgendaCommercial = {
        id: row.id,
        firstName: row.firstName,
        lastName: row.lastName,
        title: row.title,
        emails: readContactEntries(row.emails),
        phones: readContactEntries(row.phones),
        bookingLinks: readBookingLinks(row.bookingLinks),
        isActive: row.isActive,
    };
    if (viewerRole !== "MANAGER") return shared;
    return {
        ...shared,
        department: row.department,
        territory: row.territory,
        notes: row.notes,
        portal: row.portalUser ? { email: row.portalUser.email, isActive: row.portalUser.isActive } : null,
    };
}

const contactEntrySchema = z.object({
    value: z.string(),
    label: z.string(),
    isPrimary: z.boolean(),
});

/** What a client may set on its own commercials. Unknown keys are dropped. */
export const clientCommercialUpdateSchema = z.object({
    firstName: z.string().trim().min(1, "Prénom requis").optional(),
    lastName: z.string().trim().min(1, "Nom requis").optional(),
    title: z.string().nullable().optional(),
    emails: z.array(contactEntrySchema).optional(),
    phones: z.array(contactEntrySchema).optional(),
    bookingLinks: bookingLinksSchema.optional(),
});

export const commercialUpdateSchema = clientCommercialUpdateSchema.extend({
    department: z.string().nullable().optional(),
    territory: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    isActive: z.boolean().optional(),
});

const requiredName = {
    firstName: z.string().trim().min(1, "Prénom requis"),
    lastName: z.string().trim().min(1, "Nom requis"),
};

export const clientCommercialCreateSchema = clientCommercialUpdateSchema.extend(requiredName);
export const commercialCreateSchema = commercialUpdateSchema.extend(requiredName);
