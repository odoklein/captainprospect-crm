"use client";

import { useMemo, useState } from "react";
import { Building2, Mail, Phone, PhoneOff } from "@/components/icons";
import type { KnownCompanies, PlannedCompany, PlannedPerson, Reach } from "@/lib/import/plan";
import { cn } from "@/lib/utils";
import { FOCUS } from "./parts";
import { num } from "./source";

type Filter = "all" | "callable" | "emailOnly" | "unreachable";

const PAGE = 25;
const wayOf = (p: PlannedPerson): Exclude<Filter, "all"> => (p.phone ? "callable" : p.email ? "emailOnly" : "unreachable");

const PARTS: { id: Exclude<Filter, "all">; label: string; bar: string }[] = [
    { id: "callable", label: "avec un numéro", bar: "bg-primary" },
    { id: "emailOnly", label: "email seulement", bar: "bg-primary-300" },
    { id: "unreachable", label: "sans numéro ni email", bar: "bg-line-strong" },
];

/** The answer to « combien vais-je pouvoir appeler ? », then the prospects as the SDRs will read them. */
export function ProspectPreview({ companies, reach, known }: { companies: PlannedCompany[]; reach: Reach; known: KnownCompanies | null }) {
    const [filter, setFilter] = useState<Filter>("all");
    const [shown, setShown] = useState(PAGE);
    const active = filter !== "all" && reach[filter] === 0 ? "all" : filter;

    const rows = useMemo(() => {
        const out: { company: PlannedCompany; person: PlannedPerson; key: string }[] = [];
        for (const company of companies) {
            company.people.forEach((person, i) => {
                if (out.length < shown && (active === "all" || wayOf(person) === active)) out.push({ company, person, key: `${company.key}|${i}` });
            });
            if (out.length >= shown) break;
        }
        return out;
    }, [companies, active, shown]);
    const total = active === "all" ? reach.prospects : reach[active];

    return (
        <div>
            <div className="px-4 pb-4 sm:px-5">
                {/* Read as one sentence by screen readers; the buttons under it carry the figures. */}
                <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
                    {PARTS.filter((p) => reach[p.id] > 0).map((p) => (
                        <span key={p.id} className={cn("h-full min-w-1 first:rounded-l-full last:rounded-r-full", p.bar)} style={{ width: `${(reach[p.id] / Math.max(1, reach.prospects)) * 100}%` }} />
                    ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Filtrer l'aperçu">
                    {PARTS.map((p) => (
                        <button
                            key={p.id}
                            type="button"
                            aria-pressed={active === p.id}
                            disabled={reach[p.id] === 0}
                            onClick={() => {
                                setFilter(active === p.id ? "all" : p.id);
                                setShown(PAGE);
                            }}
                            className={cn(
                                "inline-flex h-8 items-center gap-2 rounded-full px-3 text-[12.5px] transition-colors duration-150 disabled:cursor-default disabled:text-ink-3",
                                active === p.id ? "bg-primary-soft font-medium text-primary-soft-ink" : "bg-surface-2 text-ink-2 enabled:hover:bg-surface-3",
                                FOCUS,
                            )}
                        >
                            <span className={cn("size-2 rounded-full", p.bar)} aria-hidden />
                            <span className="font-semibold tabular-nums">{num(reach[p.id])}</span> {p.label}
                        </button>
                    ))}
                </div>
            </div>

            <table className="w-full table-fixed border-collapse border-t border-line-subtle text-[13px]">
                <caption className="sr-only">Aperçu des prospects tels que les SDR les verront</caption>
                <thead>
                    <tr className="h-9 bg-surface-2 text-left text-[12px] font-medium text-ink-3">
                        <th scope="col" className="w-[42%] px-4 font-medium sm:w-auto sm:px-5">Prospect</th>
                        <th scope="col" className="hidden px-3 font-medium sm:table-cell">Société</th>
                        <th scope="col" className="px-3 pr-4 font-medium sm:w-[220px] sm:pr-5">Pour le joindre</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map(({ company, person, key }) => {
                        const match = known?.existing.get(company.key);
                        return (
                            <tr key={key} className="border-t border-line-subtle align-top">
                                <td className="px-4 py-2.5 sm:px-5">
                                    <p className="truncate font-medium text-ink" title={person.name || company.name}>
                                        {person.name || <span className="inline-flex items-center gap-1.5"><Building2 className="size-3.5 shrink-0 text-ink-3" aria-hidden />{company.name}</span>}
                                    </p>
                                    <p className="mt-0.5 truncate text-[12px] text-ink-3">{person.title || (person.name ? "Fonction inconnue" : "Aucun nom dans le fichier")}</p>
                                    <p className="mt-0.5 truncate text-[12px] text-ink-2 sm:hidden">{person.name && company.name}</p>
                                </td>
                                <td className="hidden px-3 py-2.5 sm:table-cell">
                                    <p className="truncate text-ink-2" title={company.name}>{company.name}</p>
                                    <p className="mt-0.5 truncate text-[12px] text-ink-3">
                                        {match ? (match.worked ? "Déjà appelée" : "Déjà dans le CRM") : company.city || company.website}
                                    </p>
                                </td>
                                <td className="px-3 py-2.5 pr-4 sm:pr-5">
                                    {person.phone ? (
                                        <p className="flex items-center gap-1.5 font-medium tabular-nums text-ink">
                                            <Phone className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                                            <span className="truncate" title={person.phone}>{person.phone}</span>
                                        </p>
                                    ) : !person.email ? (
                                        <p className="flex items-center gap-1.5 text-ink-3">
                                            <PhoneOff className="size-3.5 shrink-0" aria-hidden /> Injoignable
                                        </p>
                                    ) : null}
                                    {person.email ? (
                                        <p className={cn("flex items-center gap-1.5", person.phone ? "mt-0.5 text-[12px] text-ink-3" : "text-ink")}>
                                            <Mail className={cn("shrink-0 text-ink-3", person.phone ? "size-3" : "size-3.5")} aria-hidden />
                                            <span className="truncate" title={person.email}>{person.email}</span>
                                        </p>
                                    ) : person.viaCompany && person.name ? (
                                        <p className="mt-0.5 text-[12px] text-ink-3">Numéro de la société</p>
                                    ) : null}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            {rows.length < total && (
                <div className="flex items-center justify-between gap-3 border-t border-line-subtle px-4 py-2.5 text-[12px] text-ink-3 sm:px-5">
                    <span className="tabular-nums">{num(rows.length)} sur {num(total)}</span>
                    <button type="button" onClick={() => setShown(shown + 100)} className={cn("h-8 rounded-control px-3 text-[12.5px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink", FOCUS)}>
                        En voir plus
                    </button>
                </div>
            )}
        </div>
    );
}
