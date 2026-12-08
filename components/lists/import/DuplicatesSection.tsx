"use client";

import { useId, useState } from "react";
import { ChevronRight } from "@/components/icons";
import { Checkbox, Spinner } from "@/components/ui";
import { companiesKept, reachOf, type DuplicateChoice, type ImportPlan, type KnownCompanies } from "@/lib/import/plan";
import { cn } from "@/lib/utils";
import { ChoiceRow, FOCUS, PanelSection, TEXT_ACTION } from "./parts";
import { num, plural } from "./source";

const SHOWN = 50;
const TITLE = "Déjà dans le CRM";

/** Asked only when the file brings companies the CRM already has, with what each answer gives. */
export function DuplicatesSection({
    plan,
    known,
    loading,
    failed,
    onRetry,
    choice,
    onChoice,
    skipWorked,
    onSkipWorked,
    scope,
    onScope,
    intoExisting,
}: {
    plan: ImportPlan;
    known: KnownCompanies | null;
    loading: boolean;
    failed: boolean;
    onRetry: () => void;
    choice: DuplicateChoice;
    onChoice: (c: DuplicateChoice) => void;
    skipWorked: boolean;
    onSkipWorked: (v: boolean) => void;
    scope: "list" | "mission";
    onScope: (s: "list" | "mission") => void;
    intoExisting: boolean;
}) {
    const name = useId();
    const listId = useId();
    const [open, setOpen] = useState(false);

    if (failed) {
        return (
            <PanelSection title={TITLE}>
                <p role="alert" className="text-[13px] leading-relaxed text-ink-2">
                    La recherche des doublons n&apos;a pas abouti.{" "}
                    <button type="button" onClick={onRetry} className={TEXT_ACTION}>
                        Réessayer
                    </button>
                </p>
            </PanelSection>
        );
    }
    if (!known) {
        return loading ? (
            <PanelSection title={TITLE}>
                <p className="flex items-center gap-2 text-[13px] text-ink-3">
                    <Spinner /> Recherche des sociétés déjà connues
                </p>
            </PanelSection>
        ) : null;
    }

    const existing = plan.companies.filter((c) => known.existing.has(c.key) && !known.booked.has(c.key));
    const worked = existing.filter((c) => known.existing.get(c.key)!.worked).length;
    const booked = plan.companies.filter((c) => known.booked.has(c.key));
    const narrowed = scope === "list";
    if (existing.length === 0 && booked.length === 0 && !narrowed) return null;

    const result = (c: DuplicateChoice) => plural(reachOf(companiesKept(plan, known, c, skipWorked)).prospects, "prospect");
    const all = [...booked, ...existing];

    return (
        <PanelSection title={TITLE} aside={loading ? <Spinner className="size-3.5 text-ink-3" /> : undefined}>
            {existing.length > 0 && (
                <>
                    <p className="text-[13px] leading-relaxed text-ink-2">
                        {plural(existing.length, "société")} du fichier {existing.length > 1 ? "sont" : "est"} déjà {narrowed ? "dans cette liste" : "dans la mission"}
                        {worked > 0 && `, dont ${num(worked)} déjà ${worked > 1 ? "appelées" : "appelée"}`}.
                    </p>
                    <fieldset className="mt-3 rounded-[14px] bg-surface-2 p-1">
                        <legend className="sr-only">Que faire de ces sociétés, et combien de prospects seront importés</legend>
                        <ChoiceRow
                            name={name}
                            checked={choice === "skip"}
                            onSelect={() => onChoice("skip")}
                            title="Les laisser de côté"
                            body="Leur fiche actuelle ne change pas."
                            aside={result("skip")}
                        />
                        <ChoiceRow
                            name={name}
                            checked={choice === "smart_merge"}
                            onSelect={() => onChoice("smart_merge")}
                            title={intoExisting ? "Compléter leur fiche" : "Les reprendre dans cette liste"}
                            body={
                                intoExisting
                                    ? "Les champs vides sont remplis, les nouveaux contacts et numéros ajoutés."
                                    : "Avec ce que le CRM sait déjà d'elles, pour les appeler aussi ici."
                            }
                            aside={result("smart_merge")}
                        />
                        <ChoiceRow
                            name={name}
                            checked={choice === "overwrite"}
                            onSelect={() => onChoice("overwrite")}
                            title="Faire confiance au fichier"
                            body={
                                intoExisting
                                    ? "Ses infos remplacent celles du CRM. Les numéros connus sont gardés."
                                    : "Reprises ici avec les infos du fichier seulement."
                            }
                            aside={result("overwrite")}
                        />
                    </fieldset>
                    {choice !== "skip" && worked > 0 && (
                        <Checkbox
                            className="mt-3"
                            checked={skipWorked}
                            onChange={(e) => onSkipWorked(e.target.checked)}
                            label={<span className="text-[13px]">Laisser de côté celles déjà appelées</span>}
                        />
                    )}
                </>
            )}
            {booked.length > 0 && (
                <p className={cn("text-[13px] leading-relaxed text-ink-2", existing.length > 0 && "mt-3")}>
                    {booked.length > 1
                        ? `${num(booked.length)} sociétés ont déjà donné un rendez-vous à ce client : elles ne sont pas reprises.`
                        : "1 société a déjà donné un rendez-vous à ce client : elle n'est pas reprise."}
                </p>
            )}
            {all.length > 0 && (
                <div className="mt-2">
                    <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={listId}
                        onClick={() => setOpen(!open)}
                        className={cn("-ml-1 inline-flex h-8 items-center gap-1.5 rounded-md px-1 text-[12.5px] font-medium text-ink-2 hover:text-ink", FOCUS)}
                    >
                        <ChevronRight className={cn("size-3.5 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")} aria-hidden />
                        Voir lesquelles
                    </button>
                    <ul
                        id={listId}
                        hidden={!open}
                        tabIndex={0}
                        aria-label="Sociétés déjà connues"
                        className={cn("mb-1 mt-1 max-h-56 divide-y divide-line-subtle overflow-y-auto rounded-panel border border-line-subtle", FOCUS)}
                    >
                        {open &&
                            all.slice(0, SHOWN).map((c) => {
                                const match = known.existing.get(c.key);
                                return (
                                    <li key={c.key} className="px-3 py-2 text-[12.5px]">
                                        <p className="break-words font-medium text-ink">{c.name}</p>
                                        <p className="mt-0.5 break-words text-[12px] text-ink-3">
                                            {known.booked.has(c.key) ? "Rendez-vous déjà pris" : `${match?.listName ?? "Autre liste"}${match?.worked ? ", déjà appelée" : ""}`}
                                        </p>
                                    </li>
                                );
                            })}
                        {open && all.length > SHOWN && <li className="px-3 py-2 text-[12px] text-ink-3">et {num(all.length - SHOWN)} autres</li>}
                    </ul>
                </div>
            )}
            <Checkbox
                className="mt-2"
                checked={!narrowed}
                onChange={(e) => onScope(e.target.checked ? "mission" : "list")}
                label={<span className="text-[13px]">Chercher dans toutes les listes de la mission</span>}
                description={narrowed ? "Décoché : une société déjà dans une autre liste peut être appelée deux fois." : undefined}
            />
        </PanelSection>
    );
}
