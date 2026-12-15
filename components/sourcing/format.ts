import { SOURCE_BY_ID } from "@/lib/sourcing/catalog";
import { allSignals, keyContact } from "@/lib/sourcing/intel";
import type { AiColumn, CrmMatch, EmailStatus, LeadIntel, SourcedLead, SourceId } from "@/lib/sourcing/types";

// ============================================
// Sourcing display helpers shared by the table, the panel and the export.
// ============================================

/** CRM rule: only +33 6 / +33 7 are mobiles, everything else is a fixed line. */
export const isMobile = (p?: string) => !!p && /^\+33[67]\d{8}$/.test(p);

export function formatPhone(p?: string) {
    if (!p) return "";
    const m = p.match(/^\+33(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/);
    return m ? `0${m[1]} ${m[2]} ${m[3]} ${m[4]} ${m[5]}` : p;
}

export const SOURCE_DOT: Record<SourceId, string> = {
    gmaps: "bg-success",
    annuaire: "bg-primary-600",
    apollo: "bg-accent",
};

export const CONTACT_SOURCE_LABEL = { annuaire: "Registre", apollo: "Apollo", site: "Site web", gmaps: "Maps" } as const;

export const EMAIL_STATUS_LABEL: Record<EmailStatus, string> = { verified: "vérifié", found: "trouvé", probable: "probable" };

export const EMAIL_STATUS_TONE: Record<EmailStatus, string> = {
    verified: "bg-success-soft text-success-ink",
    found: "bg-success-soft text-success-ink",
    probable: "bg-warning-soft text-warning-ink",
};

export function initials(name: string) {
    const words = name
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .split(/\s+/)
        .filter((w) => w.length > 1 && !/^(sas|sarl|eurl|sa|sasu|et|de|du|des|la|le|les|cabinet|societe|société)$/i.test(w));
    const pick = words.length ? words : name.split(/\s+/);
    return ((pick[0]?.[0] ?? "") + (pick[1]?.[0] ?? "")).toUpperCase() || "?";
}

/** Stable soft tint per company, from the theme's own soft tones. */
const TINTS = [
    "bg-primary-50 text-primary-700",
    "bg-accent-soft text-accent-soft-ink",
    "bg-success-soft text-success-ink",
    "bg-warning-soft text-warning-ink",
    "bg-surface-3 text-ink-2",
];
export function tintFor(id: string) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    return TINTS[Math.abs(h) % TINTS.length];
}

export const personName = (c?: { firstName?: string; lastName?: string }) => (c ? [c.firstName, c.lastName].filter(Boolean).join(" ") : "");

function csvCell(v: unknown) {
    const s = v == null ? "" : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Excel-friendly CSV (semicolons, BOM) of the rows as filtered on screen, AI columns included. */
export function exportCsv(rows: SourcedLead[], matches: Record<string, CrmMatch>, intel: Record<string, LeadIntel>, columns: AiColumn[]) {
    const head = [
        "Société", "Activité", "NAF", "Téléphone", "Type de ligne", "Site web", "Adresse", "Code postal", "Ville", "SIREN", "Effectif", "Création",
        "Note", "Avis", "Décideur", "Fonction", "Email du décideur", "Statut de l'email", "Origine du contact", "Fit IA", "Pourquoi", "Signaux",
        ...columns.map((c) => c.label), "Sources", "Déjà au CRM", "Fiche Maps",
    ];
    const lines = rows.map((l) => {
        const c = keyContact(l);
        const i = intel[l.id];
        return [
            l.name, l.industry, l.naf, formatPhone(l.phone), l.phone ? (isMobile(l.phone) ? "Mobile" : "Fixe") : "", l.website, l.address, l.postalCode, l.city,
            l.siren, l.headcount, l.founded, l.rating?.toString().replace(".", ","), l.reviews, personName(c), c?.title, c?.email,
            c?.email && c.emailStatus ? EMAIL_STATUS_LABEL[c.emailStatus] : "", c?.source ? CONTACT_SOURCE_LABEL[c.source] : "",
            i?.fit ? `${i.fit.grade} ${i.fit.score}` : "", i?.fit?.reasons.join(" ; "), allSignals(l, i).map((s) => s.label).join(", "),
            ...columns.map((col) => i?.cells[col.id]?.value ?? ""),
            l.sources.map((s) => SOURCE_BY_ID[s].short).join(" + "), matches[l.id]?.listName ?? "", l.mapsUrl,
        ]
            .map(csvCell)
            .join(";");
    });
    const blob = new Blob(["﻿" + [head.join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const d = new Date();
    a.download = `sourcing-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
