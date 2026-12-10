"use client";

import Link from "next/link";
import { ArrowLeft } from "@/components/icons";
import { CALL_STATUSES, STATUS_GROUPS } from "@/lib/statuses/catalog";

/** Names of the statuses the ten replaced, as the team knew them. */
const OLD_NAMES: Record<string, string> = {
    BARRAGE_SECRETAIRE: "Barrage secrétaire",
    BAD_CONTACT: "Mauvais contact",
    MAUVAIS_INTERLOCUTEUR: "Mauvais interlocuteur",
    GERE_PAR_SIEGE: "Géré par le siège",
    RAPPEL: "Rappel",
    RELANCE: "Relance",
    PROJET_A_SUIVRE: "Projet à suivre",
    MAIL_DOC: "Mail doc",
    MAIL_UNIQUEMENT: "Mail uniquement",
    REFUS_ARGU: "Refus argumenté",
    NOT_INTERESTED: "Pas intéressé",
    DISQUALIFIED: "Disqualifié",
    FAUX_NUMERO: "Faux numéro",
    INVALIDE: "Invalide",
};

// The ten call statuses are fixed for every mission and client
// (lib/statuses/catalog.ts): this page only shows them.
const olds = (s: (typeof CALL_STATUSES)[number]) => s.absorbs.map((code) => OLD_NAMES[code] ?? code).filter((name) => name !== s.label);

export default function StatusesPage() {
    return (
        <div className="mx-auto w-full max-w-[880px] space-y-6 pb-10">
            <div>
                <Link href="/manager/settings" className="inline-flex items-center gap-1.5 text-[13px] text-ink-3 hover:text-ink">
                    <ArrowLeft size={14} aria-hidden /> Paramètres
                </Link>
                <h1 className="mt-2 text-[24px] font-semibold text-ink">Statuts d&apos;appel</h1>
                <p className="mt-1 text-[14px] text-ink-3">Les mêmes onze statuts pour toutes les missions. Ils ne se configurent plus mission par mission ; les anciens appels se lisent sous le statut qui les remplace.</p>
            </div>
            {STATUS_GROUPS.map((g) => (
                <section key={g.key} aria-labelledby={`g-${g.key}`}>
                    <h2 id={`g-${g.key}`} className="mb-2 text-[13px] font-semibold text-ink-2">{g.label} <span className="font-normal text-ink-3">{g.hint}</span></h2>
                    <ul className="divide-y divide-line rounded-card bg-surface shadow-edge">
                        {CALL_STATUSES.filter((s) => s.group === g.key).map((s) => (
                            <li key={s.code} className="flex items-start gap-3 p-3.5">
                                <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />
                                <div className="min-w-0 flex-1">
                                    <p className="text-[14px] font-semibold text-ink">{s.label}</p>
                                    <p className="text-[13px] text-ink-3">{s.when}. {s.then}</p>
                                    {olds(s).length > 0 && <p className="mt-0.5 text-[12px] text-ink-3">Remplace : {olds(s).join(", ")}</p>}
                                </div>
                                <kbd title={`Touche ${s.key} dans le panneau d'appel`} className="grid h-5 min-w-5 place-items-center rounded-md bg-surface-2 px-1 font-mono text-[12px] text-ink-3">{s.key}</kbd>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}
