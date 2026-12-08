"use client";

/**
 * Versioned memory of a client's mission: five cards on the left (the version in
 * effect), the change log on the right, and one side panel that shows either a
 * card with its versions or the « Ajouter un changement » form.
 *
 * The panel lives at the folder level (FolderHome): the form opens from any tab.
 */

import { useId, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, BarChart3, ChevronRight, ClipboardCheck, Crosshair, History, Megaphone, Plus, RotateCcw, Target, type LucideIcon } from "@/components/icons";
import type { FolderChangesResponse } from "@/lib/assistant/api-contract";
import { useFolderChanges } from "@/lib/assistant/client/folder-hooks";
import {
    CHANGE_CONTENT_MAX,
    MEMORY_SECTIONS,
    changeLog,
    changedLines,
    checkChange,
    dayLabel,
    isMemorySection,
    memorySection,
    parisToday,
    previousVersion,
    sectionStates,
    type ChangeErrors,
    type MemoryChange,
    type MemorySectionId,
    type SectionState,
} from "@/lib/assistant/mission-memory/logic";
import { cn } from "@/lib/utils";
import { BOARD_CARD, BOARD_CARD_HOVER, Chip, IconTile } from "@/components/ui/board";
import { DateInput } from "@/components/ui/DateInput";
import { Drawer } from "@/components/ui/Drawer";
import { Field, FieldMessage } from "@/components/ui/Field";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/shadcn/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/shadcn/select";
import { Skeleton } from "@/components/ui/shadcn/skeleton";
import { Textarea } from "@/components/ui/shadcn/textarea";
import { DegradedNotice, EmptyState, ErrorState, Spinner } from "./parts";

const SECTION_ICON: Record<MemorySectionId, LucideIcon> = {
    objectifs: Target,
    ciblage: Crosshair,
    discours: Megaphone,
    criteres: ClipboardCheck,
    resultats: BarChart3,
};

const ALL = "all";

/** What the side panel shows. */
export type MemoryPanel =
    | { kind: "section"; section: MemorySectionId; version?: number }
    /** `from`: an older version to start again from. */
    | { kind: "add"; section?: MemorySectionId; from?: MemoryChange };

/** Lines typed with a dash read as a list. */
const bullets = (text: string) => text.replace(/^[ 	]*[-*][ 	]+/gm, "• ");

// ============================================
// The tab
// ============================================

export function MissionMemory({ folderId, onPanel }: { folderId: string; onPanel(panel: MemoryPanel): void }) {
    const { data, error, isLoading, mutate } = useFolderChanges(folderId);

    if (error && !data) return <ErrorState title="Mémoire non chargée" message={error.message} onRetry={() => void mutate()} />;
    if (isLoading || !data) return <MemorySkeleton />;
    return <MissionMemoryView data={data} onPanel={onPanel} />;
}

export function MissionMemoryView({ data, onPanel }: { data: FolderChangesResponse; onPanel(panel: MemoryPanel): void }) {
    const today = parisToday();
    const states = useMemo(() => sectionStates(data.items, today), [data.items, today]);

    return (
        <div className="@container space-y-4">
            {data.degraded && <DegradedNotice>La mémoire de la mission n’est pas encore activée sur cette instance. Rien ne peut être enregistré avant la mise à jour de la base.</DegradedNotice>}
            <div className="grid gap-x-8 gap-y-10 @2xl:grid-cols-2 @4xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                <section aria-labelledby="memory-title">
                    <h2 id="memory-title" className="text-base font-semibold tracking-tight text-ink">
                        Mémoire de la mission
                    </h2>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-ink-3">Captain AI répond avec ces versions, toujours les dernières en vigueur.</p>
                    <ul className="mt-4 space-y-2.5">
                        {states.map((state) => (
                            <li key={state.section.id}>
                                <SectionCard
                                    state={state}
                                    suggested={!!data.suggestions[state.section.id]}
                                    onOpen={() => onPanel(state.latest ? { kind: "section", section: state.section.id } : { kind: "add", section: state.section.id })}
                                />
                            </li>
                        ))}
                    </ul>
                </section>
                <ChangeLog changes={data.items} today={today} onPanel={onPanel} />
            </div>
        </div>
    );
}

function SectionCard({ state, suggested, onOpen }: { state: SectionState; suggested: boolean; onOpen(): void }) {
    const { section, current, planned, latest } = state;
    const text = current?.content ?? planned?.content ?? null;
    return (
        <button type="button" onClick={onOpen} className={cn(BOARD_CARD, BOARD_CARD_HOVER, FOCUS_RING, "group flex w-full items-start gap-3 p-3.5 text-left")}>
            <IconTile icon={SECTION_ICON[section.id]} />
            <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-ink">{section.label}</span>
                    {current && <Chip tone="blue">v{current.version}</Chip>}
                    {planned && (
                        <Chip tone="amber">
                            v{planned.version} le {dayLabel(planned.effectiveOn, { day: "numeric", month: "short" })}
                        </Chip>
                    )}
                </span>
                <span className={cn("mt-1 line-clamp-2 whitespace-pre-line text-[13px] leading-normal", text ? "text-ink-2" : "text-ink-3")}>{text ? bullets(text) : section.hint}</span>
                {!latest && <span className="mt-1.5 block text-[13px] font-medium text-link">{suggested ? "Reprendre le texte de la mission" : "Compléter"}</span>}
            </span>
            <ChevronRight className="mt-2 size-4 shrink-0 text-ink-4 transition-colors duration-150 group-hover:text-ink" aria-hidden />
        </button>
    );
}

// ============================================
// Change log
// ============================================

function ChangeLog({ changes, today, onPanel }: { changes: MemoryChange[]; today: string; onPanel(panel: MemoryPanel): void }) {
    const [filter, setFilter] = useState<string>(ALL);
    const section = isMemorySection(filter) ? filter : null;
    const entries = changeLog(changes, section);

    return (
        <section aria-labelledby="log-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 id="log-title" className="text-base font-semibold tracking-tight text-ink">
                        Journal des changements
                    </h2>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-ink-3">Ce qui a changé, quand, et pourquoi.</p>
                </div>
                {changes.length > 0 && (
                    <Select value={filter} onValueChange={setFilter}>
                        <SelectTrigger size="sm" aria-label="Filtrer le journal" className="max-w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent align="end">
                            <SelectItem value={ALL}>Tous les changements</SelectItem>
                            {MEMORY_SECTIONS.map((s) => (
                                <SelectItem key={s.id} value={s.id}>
                                    {s.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                )}
            </div>

            {changes.length === 0 ? (
                <EmptyState
                    className="mt-4"
                    icon={History}
                    title="Aucun changement pour l’instant"
                    hint="Une nouvelle cible, un objectif revu, un discours qui évolue : note-le ici et Captain AI en tient compte."
                    action={
                        <Button type="button" variant="outline" size="sm" onClick={() => onPanel({ kind: "add" })}>
                            <Plus aria-hidden />
                            Ajouter le premier changement
                        </Button>
                    }
                />
            ) : entries.length === 0 ? (
                <EmptyState
                    className="mt-4"
                    compact
                    icon={History}
                    title={`Aucun changement sur « ${section ? memorySection(section).label : ""} »`}
                    action={
                        <Button type="button" variant="outline" size="sm" onClick={() => setFilter(ALL)}>
                            Voir tous les changements
                        </Button>
                    }
                />
            ) : (
                <ol className="mt-4">
                    {entries.map((change, i) => (
                        <LogEntry
                            key={change.id}
                            change={change}
                            before={previousVersion(changes, change)}
                            planned={change.effectiveOn > today}
                            last={i === entries.length - 1}
                            onOpen={() => onPanel({ kind: "section", section: change.section, version: change.version })}
                        />
                    ))}
                </ol>
            )}
        </section>
    );
}

function LogEntry({ change, before, planned, last, onOpen }: { change: MemoryChange; before: MemoryChange | null; planned: boolean; last: boolean; onOpen(): void }) {
    const section = memorySection(change.section);
    const Icon = SECTION_ICON[change.section];
    return (
        <li className="relative flex gap-3">
            {/* The line joins one icon to the next, and stops at the last one. */}
            {!last && <span className="absolute bottom-0 left-4 top-9 w-px bg-line" aria-hidden />}
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink-2" aria-hidden>
                <Icon className="size-4" />
            </span>
            <div className={cn("min-w-0 flex-1 pt-1", last ? "pb-1" : "pb-6")}>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
                    <time dateTime={change.effectiveOn} className="tabular-nums">
                        {dayLabel(change.effectiveOn)}
                    </time>
                    {change.authorName && <span>par {change.authorName}</span>}
                    {planned && <Chip tone="amber">Prévu</Chip>}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <button
                        type="button"
                        onClick={onOpen}
                        className={cn("rounded-md text-left text-sm font-semibold text-ink underline-offset-4 hover:underline", FOCUS_RING)}
                        aria-label={`${before ? section.change : section.label}, voir la version ${change.version}`}
                    >
                        {before ? section.change : `${section.label} : première version`}
                    </button>
                    <Chip tone="neutral">v{change.version}</Chip>
                </p>
                {change.note && <p className="mt-1 whitespace-pre-line text-pretty text-[13px] leading-relaxed text-ink-2">{change.note}</p>}
                {before ? (
                    <BeforeAfter before={before.content} after={change.content} />
                ) : (
                    !change.note && <p className="mt-1 line-clamp-2 whitespace-pre-line text-[13px] leading-relaxed text-ink-2">{bullets(change.content)}</p>
                )}
            </div>
        </li>
    );
}

function BeforeAfter({ before, after }: { before: string; after: string }) {
    const { removed, added } = changedLines(before, after);
    if (removed.length === 0 && added.length === 0) return null;
    const line = (label: string, lines: string[], strong: boolean) =>
        lines.length > 0 && (
            <div className="flex min-w-0 gap-2">
                <dt className="w-11 shrink-0 text-ink-3">{label}</dt>
                <dd className={cn("min-w-0 flex-1 line-clamp-2 [overflow-wrap:anywhere]", strong ? "font-medium text-ink" : "text-ink-3")}>
                    {lines[0]}
                    {lines.length > 1 && <span className="font-normal text-ink-3"> +{lines.length - 1}</span>}
                </dd>
            </div>
        );
    return (
        <dl className="mt-2 space-y-1 rounded-[10px] bg-surface-2 px-3 py-2 text-[13px] leading-normal">
            {line("Avant", removed, false)}
            {line("Après", added, true)}
        </dl>
    );
}

function MemorySkeleton() {
    return (
        <div className="@container" aria-busy="true" aria-label="Chargement de la mémoire">
            <div className="grid gap-x-8 gap-y-10 @2xl:grid-cols-2 @4xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                <div className="space-y-2.5">
                    <Skeleton className="mb-4 h-10 w-56 rounded-md" />
                    {[0, 1, 2, 3, 4].map((i) => (
                        <Skeleton key={i} className="h-[82px] rounded-2xl" />
                    ))}
                </div>
                <div className="space-y-6">
                    <Skeleton className="h-10 w-56 rounded-md" />
                    {[0, 1, 2].map((i) => (
                        <div key={i} className="flex gap-3">
                            <Skeleton className="size-8 rounded-full" />
                            <div className="flex-1 space-y-2 pt-1">
                                <Skeleton className="h-3 w-28 rounded-md" />
                                <Skeleton className="h-4 w-52 rounded-md" />
                                <Skeleton className="h-14 rounded-[10px]" />
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

// ============================================
// Side panel
// ============================================

const EMPTY: FolderChangesResponse = { items: [], suggestions: {} };

export function MissionMemoryPanel({
    folderId,
    clientName,
    panel,
    onPanel,
    onSaved,
}: {
    folderId: string;
    clientName: string;
    panel: MemoryPanel | null;
    onPanel(panel: MemoryPanel | null): void;
    onSaved(): void;
}) {
    const { data = EMPTY, isLoading, error, add } = useFolderChanges(panel ? folderId : null);
    const toast = useToast();
    const formId = useId();
    const [dirty, setDirty] = useState(false);
    const [saving, setSaving] = useState(false);
    const today = parisToday();
    const states = sectionStates(data.items, today);

    const go = (next: MemoryPanel | null) => {
        setDirty(false);
        onPanel(next);
    };

    const section = panel?.kind === "section" ? states.find((s) => s.section.id === panel.section) : undefined;
    const shown = section ? (section.versions.find((v) => v.version === (panel?.kind === "section" ? panel.version : undefined)) ?? section.current ?? section.latest) : null;
    const isOld = !!shown && !!section?.latest && shown.version < section.latest.version;

    const save = async (draft: { section: MemorySectionId; content: string; note: string; effectiveOn: string }, baseVersion: number) => {
        setSaving(true);
        try {
            const change = await add({ ...draft, note: draft.note.trim() || null, baseVersion });
            const label = memorySection(change.section).label;
            toast.success(
                `Changement enregistré (v${change.version})`,
                change.effectiveOn > today
                    ? `${label} : Captain AI l’appliquera à partir du ${dayLabel(change.effectiveOn)}.`
                    : `${label} : Captain AI s’en sert dès maintenant dans toutes les conversations du client.`,
            );
            go(null);
            onSaved();
        } finally {
            setSaving(false);
        }
    };

    return (
        <Drawer
            isOpen={panel !== null}
            onClose={() => go(null)}
            portal
            size="md"
            // A click beside the panel must not throw a text away.
            closeOnOverlay={!dirty}
            closeOnEscape={!dirty}
            title={panel?.kind === "section" && section ? section.section.label : "Ajouter un changement"}
            description={clientName}
            headerLeft={
                panel?.kind === "add" && panel.section && states.some((s) => s.section.id === panel.section && s.latest) ? (
                    <Button type="button" variant="ghost" size="icon-sm" aria-label="Revenir à la carte" onClick={() => go({ kind: "section", section: panel.section as MemorySectionId })}>
                        <ArrowLeft aria-hidden />
                    </Button>
                ) : undefined
            }
            footer={
                panel?.kind === "add" ? (
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={() => go(null)} disabled={saving}>
                            Annuler
                        </Button>
                        <Button type="submit" form={formId} disabled={saving || isLoading || !!error}>
                            {saving && <Spinner />}
                            {saving ? "Enregistrement…" : "Enregistrer"}
                        </Button>
                    </div>
                ) : section && shown ? (
                    <div className="flex justify-end">
                        {isOld && shown.effectiveOn <= today && shown !== section.current ? (
                            <Button type="button" variant="outline" onClick={() => go({ kind: "add", section: section.section.id, from: shown })}>
                                <RotateCcw aria-hidden />
                                Repartir de la v{shown.version}
                            </Button>
                        ) : (
                            <Button type="button" onClick={() => go({ kind: "add", section: section.section.id })}>
                                <Plus aria-hidden />
                                Ajouter un changement
                            </Button>
                        )}
                    </div>
                ) : undefined
            }
        >
            {error ? (
                <ErrorState title="Mémoire non chargée" message="Ferme le panneau, vérifie ta connexion, puis réessaie." />
            ) : isLoading ? (
                <div className="space-y-3" aria-busy="true" aria-label="Chargement">
                    <Skeleton className="h-9 rounded-control" />
                    <Skeleton className="h-40 rounded-control" />
                </div>
            ) : panel?.kind === "add" ? (
                <ChangeForm
                    key={`${panel.section ?? ""}:${panel.from?.id ?? ""}`}
                    formId={formId}
                    states={states}
                    suggestions={data.suggestions}
                    initialSection={panel.section}
                    from={panel.from}
                    today={today}
                    onDirty={setDirty}
                    onSave={save}
                />
            ) : section && shown ? (
                <SectionDetail state={section} shown={shown} today={today} onShow={(version) => go({ kind: "section", section: section.section.id, version })} />
            ) : null}
        </Drawer>
    );
}

function SectionDetail({ state, shown, today, onShow }: { state: SectionState; shown: MemoryChange; today: string; onShow(version: number): void }) {
    const statusOf = (v: MemoryChange) => (v.effectiveOn > today ? "planned" : v.id === state.current?.id ? "current" : "old");
    const statusChip = (v: MemoryChange) => {
        const status = statusOf(v);
        return status === "current" ? <Chip tone="lime">En vigueur</Chip> : status === "planned" ? <Chip tone="amber">Prévu</Chip> : null;
    };
    return (
        <div className="space-y-8">
            <section aria-labelledby="version-title">
                <h3 id="version-title" className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                    Version {shown.version}
                    {statusChip(shown)}
                </h3>
                <p className="mt-0.5 text-[13px] text-ink-3">
                    À partir du {dayLabel(shown.effectiveOn)}
                    {shown.authorName && `, par ${shown.authorName}`}
                </p>
                <p className="mt-3 whitespace-pre-line text-pretty text-sm leading-relaxed text-ink [overflow-wrap:anywhere]">{bullets(shown.content)}</p>
                {shown.note && (
                    <div className="mt-4 rounded-[10px] bg-surface-2 px-3 py-2.5">
                        <p className="text-xs font-medium text-ink-3">Pourquoi ce changement</p>
                        <p className="mt-0.5 whitespace-pre-line text-[13px] leading-relaxed text-ink-2">{shown.note}</p>
                    </div>
                )}
            </section>
            {state.versions.length > 1 && (
                <section aria-labelledby="versions-title">
                    <h3 id="versions-title" className="text-sm font-semibold text-ink">
                        Toutes les versions
                    </h3>
                    <ul className="-mx-2 mt-2 space-y-0.5">
                        {state.versions.map((v) => (
                            <li key={v.id}>
                                <button
                                    type="button"
                                    onClick={() => onShow(v.version)}
                                    aria-current={v.id === shown.id ? "true" : undefined}
                                    className={cn(
                                        "flex min-h-10 w-full items-center gap-3 rounded-[10px] px-2 py-1.5 text-left text-[13px] transition-colors duration-150",
                                        v.id === shown.id ? "bg-surface-3 text-ink" : "text-ink-2 hover:bg-surface-2",
                                        FOCUS_RING,
                                    )}
                                >
                                    <span className="w-7 shrink-0 font-semibold tabular-nums">v{v.version}</span>
                                    <span className="min-w-0 flex-1 truncate">
                                        {dayLabel(v.effectiveOn)}
                                        {v.authorName && <span className="text-ink-3"> · {v.authorName}</span>}
                                    </span>
                                    {statusChip(v)}
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}

function ChangeForm({
    formId,
    states: loadedStates,
    suggestions,
    initialSection,
    from,
    today,
    onDirty,
    onSave,
}: {
    formId: string;
    states: SectionState[];
    suggestions: FolderChangesResponse["suggestions"];
    initialSection?: MemorySectionId;
    from?: MemoryChange;
    today: string;
    onDirty(dirty: boolean): void;
    onSave(draft: { section: MemorySectionId; content: string; note: string; effectiveOn: string }, baseVersion: number): Promise<void>;
}) {
    const ids = useId();
    // The versions as they were when the form opened: if another manager writes
    // meanwhile, the save is refused until that version has been read.
    const [states] = useState(loadedStates);
    const stateOf = (id: MemorySectionId) => states.find((s) => s.section.id === id) as SectionState;
    /** The text the manager starts from: the older version asked for, the last one, or what the mission says. */
    const startText = (id: MemorySectionId) => (from?.section === id ? from.content : (stateOf(id).latest?.content ?? suggestions[id] ?? ""));
    /** Today, or the day of a planned version that comes later. */
    const startDay = (id: MemorySectionId) => {
        const latest = stateOf(id).latest;
        return latest && latest.effectiveOn > today ? latest.effectiveOn : today;
    };

    const first = initialSection ?? "ciblage";
    const [section, setSection] = useState<MemorySectionId>(first);
    const [content, setContent] = useState(() => startText(first));
    const [note, setNote] = useState("");
    const [effectiveOn, setEffectiveOn] = useState(() => startDay(first));
    const [errors, setErrors] = useState<ChangeErrors>({});
    const [failure, setFailure] = useState<string | null>(null);

    const { latest, section: meta } = stateOf(section);
    const next = (latest?.version ?? 0) + 1;
    const suggested = !latest && !!suggestions[section] && content === suggestions[section];

    const pickSection = (id: MemorySectionId) => {
        // A text being written follows the manager; an untouched one is replaced by the new card's.
        if (content === startText(section)) setContent(startText(id));
        if (effectiveOn === startDay(section)) setEffectiveOn(startDay(id));
        setSection(id);
        setErrors({});
    };

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setFailure(null);
        const draft = { section, content, note, effectiveOn };
        const found = checkChange(draft, latest);
        setErrors(found);
        const invalid = (["content", "note", "effectiveOn"] as const).find((key) => found[key]);
        if (invalid) {
            document.getElementById(`${ids}-${invalid}`)?.focus();
            return;
        }
        try {
            await onSave(draft, latest?.version ?? 0);
        } catch (err) {
            setFailure(err instanceof Error ? err.message : "Vérifie ta connexion, puis réessaie.");
        }
    };

    const describe = (key: keyof ChangeErrors, hint: boolean) => (errors[key] || hint ? `${ids}-${key}-msg` : undefined);

    return (
        <form id={formId} onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
            <Field label="Type de changement" htmlFor={`${ids}-section`}>
                <Select value={section} onValueChange={(v) => isMemorySection(v) && pickSection(v)}>
                    <SelectTrigger id={`${ids}-section`} className="w-full">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {MEMORY_SECTIONS.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                                {s.change}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Field>

            <Field label={meta.label} htmlFor={`${ids}-content`} aside={<span className="inline-flex items-center gap-1 tabular-nums">{latest ? <>v{latest.version} <ArrowRight className="size-3" aria-label="devient" /> v{next}</> : "v1"}</span>}>
                <Textarea
                    id={`${ids}-content`}
                    value={content}
                    onChange={(e) => {
                        setContent(e.target.value);
                        onDirty(true);
                    }}
                    rows={7}
                    maxLength={CHANGE_CONTENT_MAX}
                    placeholder={meta.placeholder}
                    aria-invalid={errors.content ? true : undefined}
                    aria-describedby={describe("content", true)}
                    className="max-h-[45vh] min-h-40 text-base sm:text-sm"
                />
                <FieldMessage
                    id={`${ids}-content-msg`}
                    error={errors.content}
                    hint={suggested ? "Repris de la mission. Vérifie le texte avant d’enregistrer." : from ? `Repris de la v${from.version}.` : latest ? "Écris le texte complet : il remplace la version actuelle." : meta.hint}
                />
            </Field>

            <Field label="Pourquoi ce changement ?" htmlFor={`${ids}-note`} aside="Facultatif">
                <Textarea
                    id={`${ids}-note`}
                    value={note}
                    onChange={(e) => {
                        setNote(e.target.value);
                        onDirty(true);
                    }}
                    rows={3}
                    placeholder="Ex. : le client a revu ses priorités au point du 2 décembre"
                    aria-invalid={errors.note ? true : undefined}
                    aria-describedby={describe("note", false)}
                    className="max-h-40 text-base sm:text-sm"
                />
                <FieldMessage id={`${ids}-note-msg`} error={errors.note} />
            </Field>

            <Field label="Date d’effet" htmlFor={`${ids}-effectiveOn`}>
                <DateInput
                    id={`${ids}-effectiveOn`}
                    value={effectiveOn}
                    min={latest?.effectiveOn}
                    onChange={(e) => {
                        setEffectiveOn(e.target.value);
                        onDirty(true);
                    }}
                    required
                    aria-invalid={errors.effectiveOn ? true : undefined}
                    aria-describedby={describe("effectiveOn", true)}
                    className={cn(FIELD_BASE, "h-9 w-full px-3 text-sm")}
                />
                <FieldMessage
                    id={`${ids}-effectiveOn-msg`}
                    error={errors.effectiveOn}
                    hint={effectiveOn > today ? "Jusqu’à cette date, Captain AI garde la version actuelle." : "Captain AI s’en sert dès l’enregistrement."}
                />
            </Field>

            {failure && (
                <p role="alert" className="rounded-[10px] border border-danger-line bg-danger-soft px-3 py-2.5 text-[13px] leading-relaxed text-danger-ink">
                    <span className="font-semibold">Changement non enregistré.</span> {failure}
                </p>
            )}
        </form>
    );
}
