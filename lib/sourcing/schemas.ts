import { z } from "zod";

// ============================================
// SOURCING — request schemas shared by the API routes.
// ============================================

export const activitySchema = z.object({
    label: z.string().trim().min(1).max(80),
    naf: z.string().regex(/^\d{2}\.\d{2}[A-Z]$/).optional(),
});

export const querySchema = z.object({
    activities: z.array(activitySchema).min(1, "Ajoutez au moins une activité").max(10),
    // 101 départements = "toute la France" picked département by département.
    locations: z.array(z.string().trim().min(1).max(80)).min(1, "Ajoutez au moins une localisation").max(150),
    perSearch: z.number().int().min(5).max(200).default(50),
    activeOnly: z.boolean().default(true),
    headcount: z.array(z.string().regex(/^\d{2}$/)).max(12).optional(),
    depth: z.enum(["standard", "deep", "max"]).default("standard"),
    creditBudget: z.number().int().min(30).max(30000).optional(),
});

const contactSchema = z.object({
    firstName: z.string().max(120).optional(),
    lastName: z.string().max(120).optional(),
    title: z.string().max(200).optional(),
    email: z.string().max(200).optional(),
    phone: z.string().max(40).optional(),
    linkedin: z.string().max(300).optional(),
    source: z.enum(["annuaire", "apollo", "site", "gmaps"]).optional(),
    emailStatus: z.enum(["verified", "found", "probable"]).optional(),
    url: z.string().max(1000).optional(),
});

export const leadSchema = z.object({
    id: z.string().max(300),
    sources: z.array(z.enum(["gmaps", "annuaire", "apollo"])).min(1),
    name: z.string().trim().min(1).max(300),
    industry: z.string().max(200).optional(),
    naf: z.string().max(10).optional(),
    website: z.string().max(300).optional(),
    phone: z.string().max(40).optional(),
    address: z.string().max(400).optional(),
    postalCode: z.string().max(20).optional(),
    city: z.string().max(120).optional(),
    country: z.string().max(60).optional(),
    siren: z.string().max(20).optional(),
    headcount: z.string().max(40).optional(),
    rating: z.number().optional(),
    reviews: z.number().optional(),
    mapsUrl: z.string().max(1000).optional(),
    linkedin: z.string().max(300).optional(),
    closed: z.boolean().optional(),
    founded: z.string().max(10).optional(),
    sites: z.number().int().min(0).optional(),
    phoneSource: z.enum(["annuaire", "apollo", "site", "gmaps", "lookup"]).optional(),
    contacts: z.array(contactSchema).max(20).default([]),
});

/** Import: AI answers written on the company (« Fit IA », « Accroche », column answers). */
export const extrasSchema = z.record(z.string().trim().min(1).max(80), z.union([z.string().max(2000), z.number()])).optional();

export const aiColumnSchema = z.object({
    id: z.string().min(1).max(60),
    label: z.string().trim().min(1).max(80),
    question: z.string().trim().min(3).max(500),
    kind: z.enum(["yesno", "text", "number", "choice"]),
    choices: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
    where: z.enum(["web", "known"]),
});

/** Partial query the AI may return; the client fills the rest from its defaults. */
export const partialQuerySchema = querySchema.partial();
