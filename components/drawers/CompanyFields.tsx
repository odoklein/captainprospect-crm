"use client";

// ============================================
// COMPANY FIELDS — the company of the fiche, every field edited in place.
//
// Same gesture as the contact: click a value (or « + Ajouter »), type, Entrée
// or leaving the field saves, Échap cancels. No form to open, no save button
// to find. Email, city and LinkedIn have no column: they are kept in the
// company's customData (lib/companies/extra-fields).
// ============================================

import type { ReactNode } from "react";
import { Building2 } from "@/components/icons";
import { websiteDomain } from "@/components/sdr/workspace/ProspectIdentity";
import { companyExtra } from "@/lib/companies/extra-fields";
import { displayPhone } from "@/lib/sdr-queue/display";
import { InlineField, validateEmail, validatePhone, validateRequired, validateWebsite } from "./InlineField";
import { patchCompany } from "./ProspectPaneHeader";

export interface CompanyFieldsCompany {
    id: string;
    name: string;
    phone: string | null;
    website: string | null;
    industry: string | null;
    size: string | null;
    country: string | null;
    customData?: Record<string, unknown> | null;
}

type Field = "name" | "phone" | "email" | "website" | "linkedin" | "industry" | "size" | "city" | "country";

function linkedinHref(v: string): string {
    return /^https?:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, "")}`;
}

function linkedinShort(v: string): string {
    return v.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "");
}

const validateLinkedin = (v: string) => (!v || /linkedin\.com\//i.test(v) ? null : "Lien LinkedIn invalide, par exemple linkedin.com/company/societe");

export function CompanyFields({
    company,
    headcount,
    onSaved,
    onError,
    actions,
}: {
    company: CompanyFieldsCompany;
    /** Headcount read from the import when `size` is empty. */
    headcount?: string | null;
    onSaved: () => void;
    onError: (message: string) => void;
    /** Icon buttons at the right of the title (blacklist…). */
    actions?: ReactNode;
}) {
    const save = (field: Field, label: string) => async (next: string) => {
        try {
            await patchCompany(company.id, { [field]: next || null });
            onSaved();
        } catch (e) {
            onError(e instanceof Error ? e.message : `${label} non enregistré`);
            throw e;
        }
    };

    const email = companyExtra(company.customData, "email");
    const city = companyExtra(company.customData, "city");
    const linkedin = companyExtra(company.customData, "linkedin");
    const domain = websiteDomain(company.website);

    const rows: { label: string; node: ReactNode }[] = [
        {
            label: "Nom",
            node: <InlineField variant="row" label="Nom de la société" value={company.name} validate={validateRequired("Le nom")} onSave={save("name", "Nom")} />,
        },
        {
            label: "Standard",
            node: (
                <InlineField
                    variant="row"
                    label="Standard"
                    value={company.phone}
                    inputMode="tel"
                    placeholder="01 84 60 12 34"
                    validate={validatePhone}
                    format={(v) => displayPhone(v)?.text ?? v}
                    onSave={save("phone", "Standard")}
                />
            ),
        },
        {
            label: "Email",
            node: (
                <InlineField
                    variant="row"
                    label="Email de la société"
                    value={email}
                    inputMode="email"
                    placeholder="contact@societe.fr"
                    validate={validateEmail}
                    href={email ? `mailto:${email}` : null}
                    onSave={save("email", "Email")}
                />
            ),
        },
        {
            label: "Site web",
            node: (
                <InlineField
                    variant="row"
                    label="Site web"
                    value={company.website}
                    inputMode="url"
                    placeholder="societe.fr"
                    validate={validateWebsite}
                    format={(v) => websiteDomain(v) ?? v}
                    href={domain ? `https://${domain}` : null}
                    onSave={save("website", "Site web")}
                />
            ),
        },
        {
            label: "LinkedIn",
            node: (
                <InlineField
                    variant="row"
                    label="LinkedIn de la société"
                    value={linkedin}
                    inputMode="url"
                    placeholder="linkedin.com/company/societe"
                    validate={validateLinkedin}
                    format={linkedinShort}
                    href={linkedin ? linkedinHref(linkedin) : null}
                    onSave={save("linkedin", "LinkedIn")}
                />
            ),
        },
        {
            label: "Secteur",
            node: <InlineField variant="row" label="Secteur" value={company.industry} placeholder="Logiciel, télécom…" onSave={save("industry", "Secteur")} />,
        },
        {
            label: "Effectif",
            node: <InlineField variant="row" label="Effectif" value={company.size || headcount} placeholder="50 à 99" onSave={save("size", "Effectif")} />,
        },
        {
            label: "Ville",
            node: <InlineField variant="row" label="Ville" value={city} placeholder="Lyon" onSave={save("city", "Ville")} />,
        },
        {
            label: "Pays",
            node: <InlineField variant="row" label="Pays" value={company.country} placeholder="France" onSave={save("country", "Pays")} />,
        },
    ];

    return (
        <section aria-label={`Société ${company.name}, champs modifiables`} className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="flex items-center gap-2 py-1 pl-3.5 pr-1.5">
                <Building2 size={14} strokeWidth={1.75} absoluteStrokeWidth className="shrink-0 text-ink-4" aria-hidden />
                <h3 className="flex-1 text-[11.5px] font-medium text-ink-3">Société</h3>
                <span className="text-[11px] text-ink-4">Cliquez une valeur pour la modifier</span>
                {actions}
            </div>
            <dl className="grid grid-cols-[minmax(76px,auto)_1fr] items-center gap-x-3 px-3.5 pb-2 text-[12.5px] leading-5">
                {rows.map((r) => (
                    <div key={r.label} className="contents">
                        <dt className="truncate py-px text-ink-4">{r.label}</dt>
                        <dd className="min-w-0 py-px">{r.node}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}
