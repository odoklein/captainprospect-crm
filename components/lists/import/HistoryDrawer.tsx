"use client";

import { STATUS_FILTER_OPTIONS } from "@/lib/statuses/catalog";
import { Plus, Sparkles, Trash2 } from "@/components/icons";
import { Button, Drawer, IconButton, SegmentedControl } from "@/components/ui";
import { CHANNEL_LABELS } from "@/lib/types";
import type { ActionColumns } from "@/lib/import/rows";
import { cn } from "@/lib/utils";
import { NOT_IMPORTED, setChannel, setResult, type HistorySettings, type HistorySummary } from "./history";
import { Choice } from "./parts";
import { num, plural } from "./source";

const COLUMNS: { key: keyof ActionColumns; label: string; none: string }[] = [
    { key: "statusColumn", label: "Résultat de l'appel", none: "Choisir une colonne" },
    { key: "dateColumn", label: "Date de l'appel", none: "Aucune : date d'aujourd'hui" },
    { key: "callbackDateColumn", label: "Date de rappel ou de RDV", none: "Aucune" },
    { key: "noteColumn", label: "Commentaire", none: "Aucune" },
    { key: "channelColumn", label: "Canal", none: "Aucune : ce sont des appels" },
];

/** Where the past calls are in the file, and what each word of the client means in the CRM. */
export function HistoryDrawer({
    open,
    onClose,
    headers,
    value,
    onChange,
    summary,
    sdrs,
}: {
    open: boolean;
    onClose: () => void;
    headers: string[];
    value: HistorySettings;
    onChange: (next: HistorySettings) => void;
    summary: HistorySummary;
    sdrs: { id: string; name: string }[];
}) {
    const columnChoice = (columns: ActionColumns, set: (next: ActionColumns) => void, key: keyof ActionColumns, label: string, none: string) => (
        <Choice key={key} label={label} value={columns[key] ?? ""} muted={!columns[key]} onChange={(e) => set({ ...columns, [key]: e.target.value })}>
            <option value="">{none}</option>
            {headers.map((h) => (
                <option key={h} value={h}>{h}</option>
            ))}
        </Choice>
    );

    return (
        <Drawer
            isOpen={open}
            onClose={onClose}
            title="Appels déjà passés"
            description="Ils rejoignent l'historique de chaque prospect. Les SDR savent alors qui a déjà répondu quoi."
            footer={
                <div className="flex items-center justify-between gap-3">
                    <p className="text-[12.5px] text-ink-3" role="status">
                        {summary.undecided > 0
                            ? `${plural(summary.undecided, "résultat")} à préciser`
                            : summary.calls > 0
                              ? `${plural(summary.calls, "appel")} à reprendre`
                              : "Aucun appel trouvé dans ces colonnes"}
                    </p>
                    <Button size="sm" onClick={onClose}>Terminer</Button>
                </div>
            }
        >
            <div className="space-y-6 pb-2">
                <Choice label="Au nom de qui" value={value.sdrId} muted={!value.sdrId} onChange={(e) => onChange({ ...value, sdrId: e.target.value })} hint="La personne qui a passé ces appels, ou qui reprend le fichier.">
                    <option value="">Choisir un SDR</option>
                    {sdrs.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                </Choice>

                <section>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-[13px] font-semibold text-ink">Colonnes du fichier</h3>
                        <SegmentedControl
                            size="sm"
                            ariaLabel="Organisation des appels dans le fichier"
                            value={value.mode}
                            onChange={(mode) =>
                                onChange({ ...value, mode, groups: mode === "several" && value.groups.length === 0 ? [{ ...value.columns }, {}] : value.groups })
                            }
                            options={[
                                { value: "one", label: "Une série" },
                                { value: "several", label: "Une par appel" },
                            ]}
                        />
                    </div>
                    {value.mode === "one" ? (
                        <>
                            <div className="grid gap-3 sm:grid-cols-2">{COLUMNS.map((c) => columnChoice(value.columns, (columns) => onChange({ ...value, columns }), c.key, c.label, c.none))}</div>
                            <p className="mt-2 text-[12px] leading-relaxed text-ink-3">Plusieurs appels dans une même cellule sont séparés s&apos;il y a un point-virgule ou un retour à la ligne entre eux.</p>
                        </>
                    ) : (
                        <div className="space-y-3">
                            {value.groups.map((group, i) => {
                                const setGroup = (next: ActionColumns) => onChange({ ...value, groups: value.groups.map((g, j) => (j === i ? next : g)) });
                                return (
                                    <fieldset key={i} className="rounded-panel bg-surface-2 p-4">
                                        <legend className="sr-only">Appel {i + 1}</legend>
                                        <div className="mb-2 flex items-center justify-between">
                                            <p className="text-[13px] font-medium text-ink" aria-hidden>Appel {i + 1}</p>
                                            {value.groups.length > 1 && (
                                                <IconButton icon={Trash2} label={`Retirer l'appel ${i + 1}`} size="sm" variant="danger" onClick={() => onChange({ ...value, groups: value.groups.filter((_, j) => j !== i) })} />
                                            )}
                                        </div>
                                        <div className="grid gap-3 sm:grid-cols-2">{COLUMNS.map((c) => columnChoice(group, setGroup, c.key, c.label, c.none))}</div>
                                    </fieldset>
                                );
                            })}
                            <Button variant="secondary" size="sm" leftIcon={<Plus className="size-4" />} onClick={() => onChange({ ...value, groups: [...value.groups, {}] })}>
                                Ajouter un appel
                            </Button>
                        </div>
                    )}
                </section>

                {summary.statuses.length > 0 && (
                    <section>
                        <h3 className="text-[13px] font-semibold text-ink">Ce que veulent dire les résultats</h3>
                        {summary.statuses.some((s) => s.suggested) && (
                            <p className="mt-1 text-[12px] leading-relaxed text-ink-3">Les résultats marqués IA sont une proposition : corrigez ceux qui ne conviennent pas.</p>
                        )}
                        <ul className="mt-2 divide-y divide-line-subtle">
                            {summary.statuses.map((s) => (
                                <li key={s.value} className="grid gap-x-4 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_240px] sm:items-center">
                                    <p className="min-w-0 text-[13px]">
                                        <span className="break-words font-medium text-ink">{s.value}</span> <span className="tabular-nums text-ink-3">{num(s.count)}</span>
                                        {s.suggested && (
                                            <span className="ml-2 inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 align-middle text-[11px] font-medium text-ink-2">
                                                <Sparkles className="size-3" aria-hidden />
                                                IA<span className="sr-only"> : résultat proposé par l&apos;IA</span>
                                            </span>
                                        )}
                                    </p>
                                    <Choice
                                        label={`Résultat CRM pour ${s.value}`}
                                        hideLabel
                                        value={s.result}
                                        muted={!s.result}
                                        className={cn(!s.result && "[&_select]:border-warning")}
                                        onChange={(e) => onChange(setResult(value, s.value, e.target.value))}
                                    >
                                        <option value="" disabled>À préciser</option>
                                        <option value={NOT_IMPORTED}>Ne pas reprendre</option>
                                        {STATUS_FILTER_OPTIONS.map((o) => (
                                            <option key={o.value} value={o.value}>{o.label}</option>
                                        ))}
                                    </Choice>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                {summary.channels.length > 0 && (
                    <section>
                        <h3 className="text-[13px] font-semibold text-ink">Canaux</h3>
                        <ul className="mt-2 divide-y divide-line-subtle">
                            {summary.channels.map((c) => (
                                <li key={c.value} className="grid gap-x-4 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_240px] sm:items-center">
                                    <p className="min-w-0 text-[13px]">
                                        <span className="break-words font-medium text-ink">{c.value}</span> <span className="tabular-nums text-ink-3">{num(c.count)}</span>
                                    </p>
                                    <Choice label={`Canal pour ${c.value}`} hideLabel value={c.channel} onChange={(e) => onChange(setChannel(value, c.value, e.target.value))}>
                                        {Object.entries(CHANNEL_LABELS).map(([id, label]) => (
                                            <option key={id} value={id}>{label}</option>
                                        ))}
                                    </Choice>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
        </Drawer>
    );
}
