"use client";

// ============================================
// PROSPECT PANE HEADER — the record header of the calling pane.
//
// Row 1: the logo, the name (edited in place), where the prospect stands
// (« Nouveau » or the last outcome) and one line of context.
// Row 2: the facts an SDR checks before dialling, each edited in place
// (InlineField). An empty fact reads « + Effectif »: a gap to fill, not a
// blank. The number itself lives in the call strip just below.
// ============================================

import { useState } from "react";
import { AtSign, Briefcase, Building2, Globe, Mail, MapPin, Tag, Users } from "@/components/icons";
import { companyExtra } from "@/lib/companies/extra-fields";
import { websiteDomain } from "@/components/sdr/workspace/ProspectIdentity";
import { cn } from "@/lib/utils";
import { QuickRename, patchContact } from "./ContactQuickEdit";
import { InlineField, validateEmail, validateRequired, validateWebsite } from "./InlineField";

export async function patchCompany(companyId: string, data: Record<string, unknown>): Promise<void> {
    const res = await fetch(`/api/companies/${companyId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
    });
    const json = await res.json().catch(() => null);
    if (!json?.success) throw new Error(json?.error || "Impossible de mettre à jour la société");
}

export interface PaneHeaderCompany {
    id: string;
    name: string;
    industry: string | null;
    country: string | null;
    website: string | null;
    size: string | null;
    customData?: Record<string, unknown> | null;
}

export interface PaneHeaderContact {
    id: string;
    firstName: string | null;
    lastName: string | null;
    title: string | null;
    email: string | null;
}

export function ProspectPaneHeader({
    company,
    contact,
    displayName,
    status,
    listName,
    headcount,
    onSaved,
    onError,
}: {
    company: PaneHeaderCompany | null;
    contact: PaneHeaderContact | null;
    displayName: string;
    /** `fresh`: nothing logged on the account yet. */
    status: { label: string; when?: string | null; fresh: boolean } | null;
    listName?: string | null;
    /** Headcount read from the import when `size` is empty (company-facets). */
    headcount?: string | null;
    onSaved: (scope: "contact" | "company") => void;
    onError: (message: string) => void;
}) {
    const saveCompany = (field: Exclude<keyof PaneHeaderCompany, "customData"> | "email", label: string) => async (next: string) => {
        if (!company) return;
        try {
            await patchCompany(company.id, { [field]: next || null });
            onSaved("company");
        } catch (e) {
            const message = e instanceof Error ? e.message : `${label} non enregistré`;
            onError(message);
            throw e;
        }
    };
    const saveContact = (field: keyof PaneHeaderContact, label: string) => async (next: string) => {
        if (!contact) return;
        try {
            await patchContact(contact.id, { [field]: next || null });
            onSaved("contact");
        } catch (e) {
            const message = e instanceof Error ? e.message : `${label} non enregistré`;
            onError(message);
            throw e;
        }
    };

    const domain = websiteDomain(company?.website);
    // With a contact, the company name is the first chip of the row below (edited in place).
    const context = contact ? (listName ?? "") : ["Société, appel au standard", listName].filter(Boolean).join(", ");
    const companyEmail = companyExtra(company?.customData, "email");
    const there = localTime(company?.country);

    return (
        <div className="flex min-w-0 items-start gap-3">
            <CompanyLogo name={company?.name ?? displayName} domain={domain} />
            <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                    <div className="min-w-0">
                        {contact ? (
                            <QuickRename
                                contactId={contact.id}
                                firstName={contact.firstName}
                                lastName={contact.lastName}
                                onSaved={() => onSaved("contact")}
                                onError={onError}
                            >
                                <p className="truncate text-[16px] font-semibold leading-6 tracking-[-0.01em] text-ink" title={displayName}>{displayName}</p>
                            </QuickRename>
                        ) : company ? (
                            <InlineField
                                variant="title"
                                label="Nom de la société"
                                value={company.name}
                                validate={validateRequired("Le nom")}
                                onSave={saveCompany("name", "Nom")}
                            />
                        ) : (
                            <p className="truncate text-[16px] font-semibold leading-6 text-ink" title={displayName}>{displayName}</p>
                        )}
                    </div>
                    {status && <StatusBadge {...status} />}
                </div>
                {context && <p className="mt-0.5 truncate text-[12px] leading-4 text-ink-3" title={context}>{context}</p>}

                {(company || contact) && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5" aria-label="Informations du prospect, modifiables">
                        {contact && (
                            <>
                                <InlineField label="Fonction" icon={Briefcase} value={contact.title} placeholder="Directeur commercial" onSave={saveContact("title", "Fonction")} />
                                <InlineField
                                    label="Email"
                                    icon={AtSign}
                                    value={contact.email}
                                    inputMode="email"
                                    placeholder="nom@societe.fr"
                                    validate={validateEmail}
                                    onSave={saveContact("email", "Email")}
                                    inputClassName="w-56"
                                />
                            </>
                        )}
                        {company && (
                            <>
                                {contact && (
                                    <InlineField
                                        label="Société"
                                        icon={Building2}
                                        value={company.name}
                                        validate={validateRequired("Le nom")}
                                        onSave={saveCompany("name", "Société")}
                                        inputClassName="w-52"
                                    />
                                )}
                                {!contact && (
                                    <InlineField
                                        label="Email société"
                                        icon={Mail}
                                        value={companyEmail}
                                        inputMode="email"
                                        placeholder="contact@societe.fr"
                                        validate={validateEmail}
                                        onSave={saveCompany("email", "Email société")}
                                        inputClassName="w-56"
                                    />
                                )}
                                <InlineField
                                    label="Site web"
                                    icon={Globe}
                                    value={company.website}
                                    inputMode="url"
                                    placeholder="societe.fr"
                                    validate={validateWebsite}
                                    format={(v) => websiteDomain(v) ?? v}
                                    href={domain ? `https://${domain}` : null}
                                    onSave={saveCompany("website", "Site web")}
                                />
                                <InlineField label="Secteur" icon={Tag} value={company.industry} placeholder="Logiciel, télécom…" onSave={saveCompany("industry", "Secteur")} />
                                <InlineField label="Effectif" icon={Users} value={company.size || headcount} placeholder="50 à 99" onSave={saveCompany("size", "Effectif")} inputClassName="w-28" />
                                <InlineField
                                    label="Pays"
                                    icon={MapPin}
                                    value={company.country}
                                    placeholder="France"
                                    onSave={saveCompany("country", "Pays")}
                                    inputClassName="w-32"
                                    suffix={there ? <span className="shrink-0 text-ink-4 tabular-nums">, {there} sur place</span> : null}
                                />
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

function StatusBadge({ label, when, fresh }: { label: string; when?: string | null; fresh: boolean }) {
    return (
        <span
            // Cut short on a narrow pane: the full text stays one hover away.
            title={when ? `${label}, ${when}` : label}
            className={cn(
                "inline-flex h-6 max-w-[45%] shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium",
                fresh ? "bg-accent-soft text-accent-soft-ink" : "bg-surface-2 text-ink-2",
            )}
        >
            <span className={cn("size-1.5 shrink-0 rounded-full", fresh ? "bg-accent" : "bg-ink-4")} aria-hidden />
            <span className="truncate">
                {label}
                {when ? <span className="font-normal text-ink-3">, {when}</span> : null}
            </span>
        </span>
    );
}

/** The site's favicon when it loads, the initials otherwise. Flat, no gradient. */
function CompanyLogo({ name, domain }: { name: string; domain: string | null }) {
    const [failed, setFailed] = useState<string | null>(null);
    const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join("").toUpperCase() || "?";
    const showImage = !!domain && failed !== domain;
    return (
        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-[10px] border border-line-subtle bg-surface text-[14px] font-semibold text-ink-2" aria-hidden>
            {showImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`https://${domain}/favicon.ico`} alt="" width={20} height={20} className="size-5 object-contain" referrerPolicy="no-referrer" onError={() => setFailed(domain)} />
            ) : (
                initials
            )}
        </span>
    );
}

// ── Local time ───────────────────────────────────────────────────────────────

const ZONES: Record<string, string> = {
    france: "Europe/Paris",
    belgique: "Europe/Brussels",
    suisse: "Europe/Zurich",
    luxembourg: "Europe/Luxembourg",
    monaco: "Europe/Monaco",
    espagne: "Europe/Madrid",
    italie: "Europe/Rome",
    allemagne: "Europe/Berlin",
    "pays-bas": "Europe/Amsterdam",
    portugal: "Europe/Lisbon",
    "royaume-uni": "Europe/London",
    irlande: "Europe/Dublin",
    maroc: "Africa/Casablanca",
    tunisie: "Africa/Tunis",
    algerie: "Africa/Algiers",
    senegal: "Africa/Dakar",
    "cote d'ivoire": "Africa/Abidjan",
    cameroun: "Africa/Douala",
    canada: "America/Toronto",
    quebec: "America/Toronto",
    "etats-unis": "America/New_York",
    usa: "America/New_York",
    "emirats arabes unis": "Asia/Dubai",
    "la reunion": "Indian/Reunion",
    martinique: "America/Martinique",
    guadeloupe: "America/Guadeloupe",
};

/** « 13:32 » in the prospect's country, only when it differs from the SDR's own clock. */
function localTime(country: string | null | undefined): string | null {
    if (!country) return null;
    const key = country.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
    const zone = ZONES[key];
    if (!zone) return null;
    try {
        const now = new Date();
        const opts: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
        const there = now.toLocaleTimeString("fr-FR", { ...opts, timeZone: zone });
        return there === now.toLocaleTimeString("fr-FR", opts) ? null : there;
    } catch {
        return null;
    }
}
