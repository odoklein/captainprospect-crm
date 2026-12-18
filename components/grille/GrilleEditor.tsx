"use client";

// Chef de mission: writes the open draft of a grille. The target as lists, the
// criteria by kind (add, remove, reorder, how to check each one), and the note
// the client reads with the proposal. What is still missing before it can be
// proposed is computed here as the text changes (lib/grille/rules), the same
// rules the server applies.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, Plus, Send, Trash2 } from "@/components/icons";
import { Button, Callout, Chip, IconButton, Input, Textarea } from "@/components/ui";
import { CRITERION_KINDS, MANDATORY_MAX, MANDATORY_MIN, normalizeDraft, readinessIssues, type CriterionKind } from "@/lib/grille/rules";
import { KIND_LABELS, TARGET_FIELDS, type GrilleContent, type TargetListKey } from "@/lib/grille/view";
import type { GrilleDraftBody } from "./api";
import { GrilleDiffList } from "./GrilleDiffList";

type Row = { uid: string; kind: CriterionKind; label: string; guidance: string };

type EditorState = {
    lists: Record<TargetListKey, string[]>;
    notes: string;
    rows: Row[];
    changeNote: string;
};

let uidSeq = 0;
const uid = () => `c${++uidSeq}`;

function fromContent(content: GrilleContent | null, changeNote: string | null): EditorState {
    return {
        lists: {
            sectors: content?.target.sectors ?? [],
            companySizes: content?.target.companySizes ?? [],
            zones: content?.target.zones ?? [],
            functions: content?.target.functions ?? [],
        },
        notes: content?.target.notes ?? "",
        rows: (content?.criteria ?? []).map((c) => ({ uid: uid(), kind: c.kind, label: c.label, guidance: c.guidance ?? "" })),
        changeNote: changeNote ?? "",
    };
}

export function toBody(s: EditorState): GrilleDraftBody {
    const notes = s.notes.trim();
    return {
        target: { ...s.lists, ...(notes ? { notes } : {}) },
        criteria: s.rows.map((r) => ({ kind: r.kind, label: r.label, guidance: r.guidance.trim() ? r.guidance : null })),
        changeNote: s.changeNote.trim() ? s.changeNote : null,
    };
}

/** Comparable form: what the server would store. */
function signature(s: EditorState): string {
    return JSON.stringify(normalizeDraft(toBody(s)));
}

export function GrilleEditor({
    version,
    initial,
    initialChangeNote,
    base,
    baseVersion,
    saving,
    proposing,
    onSave,
    onPropose,
    onDiscard,
}: {
    /** Number this version will carry (shown in the header). */
    version: number;
    initial: GrilleContent | null;
    initialChangeNote: string | null;
    /** The version in force, to show what this draft changes. */
    base: GrilleContent | null;
    baseVersion: number | null;
    saving: boolean;
    proposing: boolean;
    onSave: (body: GrilleDraftBody) => Promise<boolean>;
    onPropose: (body: GrilleDraftBody, dirty: boolean) => Promise<void>;
    /** Only for a draft never saved: drop it. */
    onDiscard?: () => void;
}) {
    const [state, setState] = useState<EditorState>(() => fromContent(initial, initialChangeNote));
    const [savedSig, setSavedSig] = useState(() => signature(fromContent(initial, initialChangeNote)));
    const sig = useMemo(() => signature(state), [state]);
    const dirty = sig !== savedSig || Boolean(onDiscard);
    const body = useMemo(() => toBody(state), [state]);
    const normalized = useMemo(() => normalizeDraft(body), [body]);
    const issues = useMemo(() => readinessIssues(normalized), [normalized]);
    const preview: GrilleContent = useMemo(
        () => ({ target: normalized.target, criteria: normalized.criteria.map((c) => ({ kind: c.kind, label: c.label, guidance: c.guidance })) }),
        [normalized],
    );

    // A page left with unsaved changes asks first.
    useEffect(() => {
        if (!dirty) return;
        const warn = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty]);

    const setList = (key: TargetListKey, items: string[]) => setState((s) => ({ ...s, lists: { ...s.lists, [key]: items } }));
    const patchRow = (id: string, patch: Partial<Row>) => setState((s) => ({ ...s, rows: s.rows.map((r) => (r.uid === id ? { ...r, ...patch } : r)) }));
    const removeRow = (id: string) => setState((s) => ({ ...s, rows: s.rows.filter((r) => r.uid !== id) }));
    const addRow = (kind: CriterionKind) => setState((s) => ({ ...s, rows: [...s.rows, { uid: uid(), kind, label: "", guidance: "" }] }));
    const moveRow = (id: string, dir: -1 | 1) =>
        setState((s) => {
            const row = s.rows.find((r) => r.uid === id);
            if (!row) return s;
            const sameKind = s.rows.filter((r) => r.kind === row.kind);
            const i = sameKind.findIndex((r) => r.uid === id);
            const j = i + dir;
            if (j < 0 || j >= sameKind.length) return s;
            [sameKind[i], sameKind[j]] = [sameKind[j], sameKind[i]];
            const others = s.rows.filter((r) => r.kind !== row.kind);
            return { ...s, rows: [...others, ...sameKind] };
        });

    const save = async () => {
        if (await onSave(body)) setSavedSig(sig);
    };

    const mandatoryCount = normalized.criteria.filter((c) => c.kind === "MANDATORY").length;
    const busy = saving || proposing;

    return (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-6">
                <fieldset className="space-y-4 rounded-card border border-transparent bg-surface p-6 shadow-edge">
                    <legend className="sr-only">Cible</legend>
                    <div>
                        <h3 className="text-[15px] font-semibold text-ink">Cible</h3>
                        <p className="mt-0.5 text-[13px] text-ink-3">Les entreprises et les personnes que les SDR appellent pour cette mission.</p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {TARGET_FIELDS.map((f) => (
                            <TagListField key={f.key} label={f.label} placeholder={f.placeholder} items={state.lists[f.key]} onChange={(items) => setList(f.key, items)} />
                        ))}
                    </div>
                    <Textarea
                        label="Précisions sur la cible"
                        hint="Facultatif. Ce qui ne tient pas dans les listes : filiales, cas limites…"
                        rows={3}
                        maxLength={4000}
                        value={state.notes}
                        onChange={(e) => setState((s) => ({ ...s, notes: e.target.value }))}
                    />
                </fieldset>

                {CRITERION_KINDS.map((kind) => {
                    const labels = KIND_LABELS[kind];
                    const rows = state.rows.filter((r) => r.kind === kind);
                    const full = kind === "MANDATORY" && rows.length >= MANDATORY_MAX;
                    return (
                        <fieldset key={kind} className="space-y-3 rounded-card border border-transparent bg-surface p-6 shadow-edge">
                            <legend className="sr-only">{labels.many}</legend>
                            <div>
                                <h3 className="text-[15px] font-semibold text-ink">
                                    {labels.many}
                                    {kind === "MANDATORY" && (
                                        <span className="ml-2 text-[13px] font-normal tabular-nums text-ink-3">
                                            {mandatoryCount} sur {MANDATORY_MIN} à {MANDATORY_MAX}
                                        </span>
                                    )}
                                </h3>
                                <p className="mt-0.5 text-[13px] text-ink-3 text-pretty">{labels.help}</p>
                            </div>
                            {rows.length > 0 && (
                                <ol className="space-y-3">
                                    {rows.map((r, i) => (
                                        <li key={r.uid} className="rounded-panel border border-line-subtle bg-surface-2/40 p-3">
                                            <div className="flex items-start gap-2">
                                                <span className="mt-2.5 w-5 shrink-0 text-right text-[13px] font-semibold tabular-nums text-ink-4">{i + 1}.</span>
                                                <div className="min-w-0 flex-1 space-y-2">
                                                    <Input
                                                        aria-label={`${capitalize(labels.one)} ${i + 1}`}
                                                        placeholder={kind === "MANDATORY" ? "Ex. Le contact décide de l'achat" : kind === "WISHED" ? "Ex. Budget connu" : "Ex. Clients existants"}
                                                        maxLength={300}
                                                        value={r.label}
                                                        onChange={(e) => patchRow(r.uid, { label: e.target.value })}
                                                    />
                                                    <Textarea
                                                        aria-label={`${labels.guidance}, ${labels.one} ${i + 1}`}
                                                        placeholder={kind === "MANDATORY" ? `${labels.guidance} : ce qu'il faut entendre dans l'appel` : `${labels.guidance} (facultatif)`}
                                                        rows={2}
                                                        maxLength={2000}
                                                        className="min-h-14"
                                                        value={r.guidance}
                                                        onChange={(e) => patchRow(r.uid, { guidance: e.target.value })}
                                                    />
                                                </div>
                                                <div className="flex shrink-0 flex-col gap-1">
                                                    <IconButton icon={ArrowUp} label="Monter" size="sm" variant="ghost" disabled={i === 0} onClick={() => moveRow(r.uid, -1)} />
                                                    <IconButton icon={ArrowDown} label="Descendre" size="sm" variant="ghost" disabled={i === rows.length - 1} onClick={() => moveRow(r.uid, 1)} />
                                                    <IconButton icon={Trash2} label="Retirer" size="sm" variant="danger" onClick={() => removeRow(r.uid)} />
                                                </div>
                                            </div>
                                        </li>
                                    ))}
                                </ol>
                            )}
                            <div className="flex flex-wrap items-center gap-3">
                                <Button variant="secondary" size="sm" leftIcon={<Plus className="size-3.5" aria-hidden />} disabled={full} onClick={() => addRow(kind)}>
                                    {labels.add}
                                </Button>
                                {full && <span className="text-[13px] text-ink-3">{MANDATORY_MAX} critères obligatoires au plus.</span>}
                            </div>
                        </fieldset>
                    );
                })}

                <fieldset className="rounded-card border border-transparent bg-surface p-6 shadow-edge">
                    <legend className="sr-only">Note pour le client</legend>
                    <Textarea
                        label="Note pour le client"
                        hint={baseVersion ? `Ce qui change par rapport à la version ${baseVersion}, et pourquoi. Le client la lit avec la proposition.` : "Facultatif. Le client la lit avec la proposition."}
                        rows={3}
                        maxLength={4000}
                        value={state.changeNote}
                        onChange={(e) => setState((s) => ({ ...s, changeNote: e.target.value }))}
                    />
                </fieldset>
            </div>

            <aside className="min-w-0 space-y-4 xl:sticky xl:top-4">
                <div className="space-y-4 rounded-card border border-transparent bg-surface p-5 shadow-edge">
                    <div>
                        <p className="text-[15px] font-semibold text-ink">Version {version}, brouillon</p>
                        <p className="mt-0.5 text-[13px] text-ink-3">Le client ne la voit pas tant qu&apos;elle n&apos;est pas proposée.</p>
                    </div>
                    {issues.length ? (
                        <Callout tone="warning" title="Avant de la proposer">
                            <ul className="list-disc space-y-0.5 pl-4">
                                {issues.map((issue) => (
                                    <li key={issue}>{issue}</li>
                                ))}
                            </ul>
                        </Callout>
                    ) : (
                        <Callout tone="success" title="Prête à être proposée">
                            Le client pourra l&apos;accepter ou demander des changements.
                        </Callout>
                    )}
                    <div className="flex flex-col gap-2">
                        <Button variant="primary" leftIcon={<Send className="size-4" aria-hidden />} disabled={issues.length > 0 || busy} isLoading={proposing} onClick={() => void onPropose(body, dirty)}>
                            Proposer au client
                        </Button>
                        <Button variant="secondary" disabled={!dirty || busy} isLoading={saving} onClick={() => void save()}>
                            {dirty ? "Enregistrer le brouillon" : "Brouillon enregistré"}
                        </Button>
                        {onDiscard && (
                            <Button variant="ghost" disabled={busy} onClick={onDiscard}>
                                Abandonner
                            </Button>
                        )}
                    </div>
                </div>
                {base && (
                    <div className="rounded-card border border-transparent bg-surface p-5 shadow-edge">
                        <p className="text-[14px] font-semibold text-ink">Ce qui change</p>
                        <GrilleDiffList className="mt-2" before={base} after={preview} beforeLabel={baseVersion ? `la version ${baseVersion}, en vigueur` : undefined} />
                    </div>
                )}
            </aside>
        </div>
    );
}

function capitalize(s: string): string {
    return s.charAt(0).toLocaleUpperCase("fr") + s.slice(1);
}

/** A list of short items: type, Entrée to add; × to remove. */
function TagListField({ label, placeholder, items, onChange }: { label: string; placeholder: string; items: string[]; onChange: (items: string[]) => void }) {
    const [text, setText] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);
    const add = () => {
        const parts = text
            .split(/[;\n]/)
            .map((p) => p.trim())
            .filter(Boolean);
        if (!parts.length) return;
        const seen = new Set(items.map((i) => i.toLocaleLowerCase("fr")));
        const next = [...items];
        for (const p of parts) {
            if (seen.has(p.toLocaleLowerCase("fr"))) continue;
            seen.add(p.toLocaleLowerCase("fr"));
            next.push(p.slice(0, 120));
        }
        onChange(next);
        setText("");
    };
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
            e.preventDefault();
            add();
        } else if (e.key === "Backspace" && !text && items.length) {
            onChange(items.slice(0, -1));
        }
    };
    return (
        <div className="min-w-0">
            <div className="flex items-end gap-2">
                <Input ref={inputRef} label={label} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} onBlur={add} maxLength={240} />
                <IconButton
                    icon={Plus}
                    label={`Ajouter à ${label.toLocaleLowerCase("fr")}`}
                    variant="outline"
                    disabled={!text.trim()}
                    onClick={() => {
                        add();
                        inputRef.current?.focus();
                    }}
                />
            </div>
            {items.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={label}>
                    {items.map((item) => (
                        <li key={item}>
                            <Chip onRemove={() => onChange(items.filter((i) => i !== item))}>{item}</Chip>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
