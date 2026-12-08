"use client";

import { useId, useMemo, useState } from "react";
import { ChevronRight } from "@/components/icons";
import { IMPORT_FIELDS, fieldLabel, isStandardField, setColumnTarget } from "@/lib/import/columns";
import type { ColumnMapping } from "@/lib/import/rows";
import type { ImportTable } from "@/lib/import/table";
import { cn } from "@/lib/utils";
import { Choice, FIELD_TEXT, FOCUS } from "./parts";
import { num, plural } from "./source";

const FREE_COMPANY = "__company";
const FREE_CONTACT = "__contact";

interface ColumnFacts {
    filled: number;
    sample: string[];
}

/** The file's columns and what they become. Those left out stay folded: 57 columns must not be a wall. */
export function ColumnList({ table, mappings, onChange }: { table: ImportTable; mappings: ColumnMapping[]; onChange: (next: ColumnMapping[]) => void }) {
    const [open, setOpen] = useState(false);
    // A column just set to « Ne pas reprendre » stays where it is until the folded list is opened:
    // a row that jumps away under the cursor reads as a mistake.
    const [pinned, setPinned] = useState<Set<string>>(() => new Set());
    const foldId = useId();

    const facts = useMemo(() => {
        const out = new Map<string, ColumnFacts>();
        table.headers.forEach((h, i) => {
            const sample: string[] = [];
            let filled = 0;
            for (const row of table.rows) {
                const v = row[i];
                if (!v) continue;
                filled++;
                if (sample.length < 3 && !sample.includes(v)) sample.push(v);
            }
            out.set(h, { filled, sample });
        });
        return out;
    }, [table]);

    const kept = mappings.filter((m) => m.targetField || pinned.has(m.csvColumn));
    const left = mappings.filter((m) => !m.targetField && !pinned.has(m.csvColumn));
    const row = (m: ColumnMapping) => (
        <ColumnRow
            key={m.csvColumn}
            mapping={m}
            facts={facts.get(m.csvColumn) ?? { filled: 0, sample: [] }}
            total={table.rows.length}
            onChange={(target) => {
                setPinned((p) => new Set(p).add(m.csvColumn));
                onChange(setColumnTarget(mappings, m.csvColumn, target));
            }}
        />
    );

    return (
        <div>
            <div className="hidden grid-cols-[minmax(0,1fr)_240px] gap-6 border-b border-line-subtle px-4 pb-2 text-[12px] font-medium text-ink-3 sm:grid sm:px-5" aria-hidden>
                <span>Dans votre fichier</span>
                <span>Dans la fiche prospect</span>
            </div>
            <ul className="divide-y divide-line-subtle">{kept.map(row)}</ul>
            {left.length > 0 && (
                <div className="border-t border-line-subtle">
                    <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={foldId}
                        onClick={() => {
                            setPinned(new Set());
                            setOpen(!open);
                        }}
                        className={cn("flex h-11 w-full items-center gap-2 px-4 text-left text-[13px] font-medium text-ink-2 transition-colors hover:bg-surface-2 sm:px-5", FOCUS, "focus-visible:ring-inset")}
                    >
                        <ChevronRight className={cn("size-4 text-ink-3 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")} aria-hidden />
                        {plural(left.length, "colonne non reprise", "colonnes non reprises")}
                        {!open && <span className="min-w-0 truncate font-normal text-ink-3">{left.slice(0, 6).map((m) => m.csvColumn).join(", ")}</span>}
                    </button>
                    <ul id={foldId} hidden={!open} className="divide-y divide-line-subtle border-t border-line-subtle">
                        {open && left.map(row)}
                    </ul>
                </div>
            )}
        </div>
    );
}

function ColumnRow({ mapping, facts, total, onChange }: { mapping: ColumnMapping; facts: ColumnFacts; total: number; onChange: (target: string) => void }) {
    const { csvColumn, targetField } = mapping;
    const free = Boolean(targetField) && !isStandardField(targetField);
    const entity = targetField.startsWith("contact.") ? "contact" : "company";
    const nameId = useId();

    const pick = (value: string) => {
        if (value === FREE_COMPANY) onChange(`company.${csvColumn}`);
        else if (value === FREE_CONTACT) onChange(`contact.${csvColumn}`);
        else onChange(value);
    };

    return (
        <li className="grid gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_240px] sm:items-center sm:px-5">
            <div className="min-w-0">
                <p className="flex items-baseline gap-2">
                    <span className={cn("min-w-0 break-words text-[13px] font-medium", targetField ? "text-ink" : "text-ink-2")}>{csvColumn}</span>
                    <span className="shrink-0 text-[12px] tabular-nums text-ink-3">
                        {facts.filled === 0 ? "vide" : facts.filled === total ? "" : `${num(facts.filled)} sur ${num(total)}`}
                    </span>
                </p>
                {facts.sample.length > 0 && (
                    <p className="mt-0.5 truncate text-[12px] text-ink-3" title={facts.sample.join("\n")}>
                        {facts.sample.map((s) => s.replace(/\s+/g, " ")).join(", ")}
                    </p>
                )}
            </div>
            <div className="min-w-0 space-y-2">
                <Choice
                    label={`Que faire de la colonne ${csvColumn}`}
                    hideLabel
                    muted={!targetField}
                    value={free ? (entity === "contact" ? FREE_CONTACT : FREE_COMPANY) : targetField}
                    onChange={(e) => pick(e.target.value)}
                >
                    <option value="">Ne pas reprendre</option>
                    <optgroup label="Société">
                        {IMPORT_FIELDS.filter((f) => f.group === "company").map((f) => (
                            <option key={f.value} value={f.value}>{f.label}</option>
                        ))}
                        <option value={FREE_COMPANY}>Autre info sur la société</option>
                    </optgroup>
                    <optgroup label="Contact">
                        {IMPORT_FIELDS.filter((f) => f.group === "contact").map((f) => (
                            <option key={f.value} value={f.value}>{f.label}</option>
                        ))}
                        <option value={FREE_CONTACT}>Autre info sur le contact</option>
                    </optgroup>
                </Choice>
                {free && (
                    <div className="flex items-center gap-2">
                        <label htmlFor={nameId} className="shrink-0 text-[12px] text-ink-3">
                            Affichée sous
                        </label>
                        <input
                            id={nameId}
                            defaultValue={fieldLabel(targetField)}
                            onBlur={(e) => {
                                // A dot or an empty name would break the field's address.
                                const name = e.target.value.replace(/\./g, " ").replace(/\s+/g, " ").trim() || csvColumn;
                                e.target.value = name;
                                if (`${entity}.${name}` !== targetField) onChange(`${entity}.${name}`);
                            }}
                            className={cn("h-9 w-full min-w-0 rounded-control border border-line bg-surface px-2.5 text-ink sm:h-8 focus:border-primary-400 focus:outline-none focus:ring-4 focus:ring-primary-500/12", FIELD_TEXT)}
                        />
                    </div>
                )}
            </div>
        </li>
    );
}
