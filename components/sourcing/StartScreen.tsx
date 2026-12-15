"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Bell, Briefcase, Building2, Check, Loader2, MapPin, Play, Sparkles, Target, Users, Wand2, X } from "@/components/icons";
import { AiMark, Button, Callout, Checkbox, SegmentedControl, Select, Textarea } from "@/components/ui";
import { EYEBROW, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { SOURCES } from "@/lib/sourcing/catalog";
import { SIGNAL_BY_ID, headcountLabel } from "@/lib/sourcing/intel";
import type { BriefResult, ProvidersStatus, SignalId, SourceId, SourcingQuery, SourcingWatchView } from "@/lib/sourcing/types";
import { QueryComposer } from "./QueryComposer";
import { WatchList } from "./Watches";

// ============================================
// First screen of the sourcing page: four ways in (a sentence, filters,
// companies like our best accounts, a mission's brief), the AI's reading
// shown as chips before anything is spent, and the saved searches.
// ============================================

export type StartMode = "describe" | "filters" | "lookalike" | "mission";

export interface MissionOption {
    id: string;
    name: string;
    client?: { name: string };
}

export interface Understood extends BriefResult {
    sentence: string;
    missionId: string | null;
    missionName: string | null;
    references?: string[];
}

interface Props {
    query: SourcingQuery;
    sources: SourceId[];
    providers: ProvidersStatus | null;
    isRunning: boolean;
    missions: MissionOption[];
    watches: SourcingWatchView[] | null;
    onQueryChange: (patch: Partial<SourcingQuery>) => void;
    onSourcesChange: (sources: SourceId[]) => void;
    /** Launch with the composer as it is (Filtres tab). */
    onRun: () => void;
    /** Launch from what the AI understood. */
    onLaunch: (u: Understood, sources: SourceId[]) => void;
    onOpenWatch: (w: SourcingWatchView) => void;
    onWatchesChange: () => void;
}

const EXAMPLES = [
    "Cabinets d'expertise comptable de 10 à 50 salariés à Lyon et autour, qui recrutent",
    "Agences immobilières indépendantes en Bretagne",
    "Concessions automobiles en Gironde, sans celles déjà au CRM",
    "Plombiers chauffagistes de plus de 5 salariés en Île-de-France",
];

async function postJson<T>(url: string, body: unknown): Promise<T> {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(json.error || `Erreur ${res.status}`);
    return json.data as T;
}

export function StartScreen(p: Props) {
    const [mode, setMode] = useState<StartMode>("describe");
    const [text, setText] = useState("");
    const [missionId, setMissionId] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [understood, setUnderstood] = useState<Understood | null>(null);
    const [refs, setRefs] = useState<{ id: string; name: string; facts: string }[] | null>(null);
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [typedNames, setTypedNames] = useState("");

    const mission = p.missions.find((m) => m.id === missionId) ?? null;
    const missionOptions = useMemo(
        () => p.missions.map((m) => ({ value: m.id, label: m.client?.name ? `${m.name}, ${m.client.name}` : m.name })),
        [p.missions],
    );

    // Lookalikes: the mission's companies that took a meeting.
    useEffect(() => {
        if (mode !== "lookalike" || !missionId) {
            setRefs(null);
            return;
        }
        let alive = true;
        setRefs(null);
        fetch(`/api/prospects/sourcing/lookalike?missionId=${encodeURIComponent(missionId)}`)
            .then((r) => r.json())
            .then((j) => {
                if (!alive) return;
                const list = j.success ? (j.data as { id: string; name: string; facts: string }[]) : [];
                setRefs(list);
                setPicked(new Set(list.slice(0, 12).map((r) => r.id)));
            })
            .catch(() => alive && setRefs([]));
        return () => {
            alive = false;
        };
    }, [mode, missionId]);

    const read = async () => {
        setBusy(true);
        setError(null);
        setUnderstood(null);
        try {
            const base = { missionId: mission?.id ?? null, missionName: mission?.name ?? null };
            if (mode === "describe") {
                const r = await postJson<BriefResult>("/api/prospects/sourcing/brief", { mode: "text", text, missionId: mission?.id });
                setUnderstood({ ...r, ...base, sentence: text.trim() });
            } else if (mode === "mission") {
                const r = await postJson<BriefResult>("/api/prospects/sourcing/brief", { mode: "mission", missionId });
                setUnderstood({ ...r, ...base, sentence: "" });
            } else if (mode === "lookalike") {
                const names = typedNames.split(/\n|,|;/).map((n) => n.trim()).filter((n) => n.length > 1).slice(0, 20);
                const r = await postJson<BriefResult & { references: string[] }>("/api/prospects/sourcing/lookalike", {
                    missionId: mission?.id,
                    companyIds: [...picked],
                    names,
                });
                setUnderstood({ ...r, ...base, sentence: r.traits?.length ? `Sociétés comme ${r.references.slice(0, 3).join(", ")} : ${r.traits.join(", ")}` : "" });
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : "Lecture impossible");
        } finally {
            setBusy(false);
        }
    };

    const canRead =
        !busy &&
        (mode === "describe" ? text.trim().length >= 3 : mode === "mission" ? !!missionId : picked.size + typedNames.split(/\n|,|;/).filter((n) => n.trim().length > 1).length >= 2);

    return (
        <div className="grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_400px]">
            <section className="min-w-0 rounded-card border border-line bg-surface shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
                    <SegmentedControl<StartMode>
                        ariaLabel="Comment chercher"
                        value={mode}
                        onChange={(m) => {
                            setMode(m);
                            setError(null);
                            setUnderstood(null);
                        }}
                        options={[
                            { value: "describe", label: "Décrire", icon: Sparkles },
                            { value: "filters", label: "Filtres", icon: MapPin },
                            { value: "lookalike", label: "Similaires à", icon: Users },
                            { value: "mission", label: "Depuis une mission", icon: Briefcase },
                        ]}
                    />
                    {mode !== "filters" && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-ink-3">
                            <AiMark className="size-3.5 text-accent" /> L&apos;IA lit votre demande, vous validez avant de lancer
                        </span>
                    )}
                </div>

                {mode === "filters" ? (
                    <div className="p-6">
                        <div className="mx-auto max-w-2xl">
                            <QueryComposer
                                query={p.query}
                                sources={p.sources}
                                providers={p.providers}
                                isRunning={p.isRunning}
                                onQueryChange={p.onQueryChange}
                                onSourcesChange={p.onSourcesChange}
                                onRun={p.onRun}
                            />
                        </div>
                    </div>
                ) : (
                    <div className="grid gap-8 p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:p-8">
                        <div className="min-w-0 space-y-5">
                            {mode === "describe" && (
                                <>
                                    <div>
                                        <h2 className="text-xl font-semibold tracking-tight text-ink">Qui cherchez-vous ?</h2>
                                        <p className="mt-1 text-sm text-ink-3">
                                            Écrivez la cible comme à un collègue : métier, zone, taille, ce qui compte. L&apos;IA en tire les filtres.
                                        </p>
                                    </div>
                                    <Textarea
                                        aria-label="Décrivez la cible"
                                        rows={5}
                                        maxLength={2000}
                                        value={text}
                                        onChange={(e) => setText(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && canRead) void read();
                                        }}
                                        placeholder="Ex. : cabinets d'expertise comptable de 10 à 50 salariés à Lyon et autour, qui recrutent"
                                    />
                                    <div className="flex flex-wrap gap-2">
                                        {EXAMPLES.map((e) => (
                                            <button
                                                key={e}
                                                type="button"
                                                onClick={() => setText(e)}
                                                className={cn("rounded-full bg-surface-2 px-3 py-1.5 text-left text-xs text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink", FOCUS_RING)}
                                            >
                                                {e}
                                            </button>
                                        ))}
                                    </div>
                                </>
                            )}
                            {mode === "mission" && (
                                <div>
                                    <h2 className="text-xl font-semibold tracking-tight text-ink">Partir d&apos;une mission</h2>
                                    <p className="mt-1 text-sm text-ink-3">
                                        L&apos;IA lit l&apos;objectif, le brief SDR et la cible des campagnes, puis propose les filtres. Le fit de chaque
                                        société sera noté contre cette mission.
                                    </p>
                                </div>
                            )}
                            {mode === "lookalike" && (
                                <div>
                                    <h2 className="text-xl font-semibold tracking-tight text-ink">Des sociétés comme vos meilleurs comptes</h2>
                                    <p className="mt-1 text-sm text-ink-3">
                                        Choisissez une mission : ses sociétés qui ont pris un rendez-vous servent de modèle. Vous pouvez aussi taper
                                        des noms.
                                    </p>
                                </div>
                            )}

                            <div className="space-y-1.5">
                                <span className="text-sm font-medium text-ink-2">
                                    {mode === "describe" ? "Pour quelle mission ? (facultatif, affine le fit)" : "Mission"}
                                </span>
                                <Select
                                    options={missionOptions}
                                    value={missionId}
                                    onChange={setMissionId}
                                    placeholder={p.missions.length ? "Choisir une mission" : "Aucune mission active"}
                                    searchable
                                />
                            </div>

                            {mode === "lookalike" && (
                                <div className="space-y-3">
                                    {missionId && refs === null && (
                                        <p className="flex items-center gap-2 text-sm text-ink-3">
                                            <Loader2 className="size-4 animate-spin" /> Lecture des rendez-vous de la mission
                                        </p>
                                    )}
                                    {refs && refs.length === 0 && (
                                        <p className="text-sm text-ink-3">Aucune société de cette mission n&apos;a encore pris de rendez-vous. Tapez des noms ci-dessous.</p>
                                    )}
                                    {refs && refs.length > 0 && (
                                        <div className="max-h-72 overflow-y-auto rounded-panel border border-line">
                                            {refs.map((r) => (
                                                <label key={r.id} className="flex cursor-pointer items-start gap-3 border-b border-line-subtle px-3 py-2.5 last:border-b-0 hover:bg-surface-2">
                                                    <Checkbox
                                                        checked={picked.has(r.id)}
                                                        onChange={() =>
                                                            setPicked((s) => {
                                                                const n = new Set(s);
                                                                if (n.has(r.id)) n.delete(r.id);
                                                                else n.add(r.id);
                                                                return n;
                                                            })
                                                        }
                                                        aria-label={r.name}
                                                    />
                                                    <span className="min-w-0">
                                                        <span className="block truncate text-sm font-medium text-ink">{r.name}</span>
                                                        <span className="block truncate text-xs text-ink-3">{r.facts}</span>
                                                    </span>
                                                </label>
                                            ))}
                                        </div>
                                    )}
                                    <Textarea
                                        label="Ou tapez des noms de sociétés"
                                        hint="Une par ligne. Deux sociétés au moins en tout."
                                        rows={3}
                                        value={typedNames}
                                        onChange={(e) => setTypedNames(e.target.value)}
                                    />
                                </div>
                            )}

                            {error && <Callout tone="danger">{error}</Callout>}

                            <Button size="lg" onClick={() => void read()} disabled={!canRead}>
                                {busy ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}
                                {busy ? "Lecture en cours" : mode === "lookalike" ? "Trouver des sociétés similaires" : mode === "mission" ? "Lire la mission" : "Comprendre la demande"}
                            </Button>
                        </div>

                        <UnderstoodPanel
                            understood={understood}
                            busy={busy}
                            providers={p.providers}
                            sources={p.sources}
                            isRunning={p.isRunning}
                            onChange={setUnderstood}
                            onSourcesChange={p.onSourcesChange}
                            onLaunch={(u) => p.onLaunch(u, p.sources)}
                            onAdjust={(u) => {
                                p.onQueryChange(u.query);
                                setMode("filters");
                            }}
                        />
                    </div>
                )}
            </section>

            <aside className="space-y-6">
                <WatchList watches={p.watches} onOpen={p.onOpenWatch} onChange={p.onWatchesChange} />
                <WhatAiDoes />
            </aside>
        </div>
    );
}

function UnderstoodPanel({
    understood: u,
    busy,
    providers,
    sources,
    isRunning,
    onChange,
    onSourcesChange,
    onLaunch,
    onAdjust,
}: {
    understood: Understood | null;
    busy: boolean;
    providers: ProvidersStatus | null;
    sources: SourceId[];
    isRunning: boolean;
    onChange: (u: Understood) => void;
    onSourcesChange: (s: SourceId[]) => void;
    onLaunch: (u: Understood) => void;
    onAdjust: (u: Understood) => void;
}) {
    if (!u) {
        return (
            <div className="flex min-h-72 flex-col justify-center rounded-panel bg-surface-2 p-6">
                {busy ? (
                    <div className="space-y-3" aria-live="polite">
                        <p className="flex items-center gap-2 text-sm font-medium text-ink-2">
                            <Loader2 className="size-4 animate-spin" /> L&apos;IA lit la demande
                        </p>
                        {[60, 44, 72].map((w) => (
                            <div key={w} className="h-8 animate-pulse rounded-full bg-surface-3" style={{ width: `${w}%` }} />
                        ))}
                    </div>
                ) : (
                    <>
                        <p className={EYEBROW}>Ce que l&apos;IA a compris</p>
                        <p className="mt-2 max-w-sm text-sm text-ink-3">
                            Les filtres lus apparaîtront ici : activités, zones, taille, signaux. Vous retirez ce qui ne va pas, puis vous lancez.
                            Rien n&apos;est dépensé avant.
                        </p>
                    </>
                )}
            </div>
        );
    }
    const q = u.query;
    const activities = q.activities ?? [];
    const locations = q.locations ?? [];
    const size = headcountLabel(q.headcount);
    const usable = sources.filter((s) => providers?.[s]?.configured !== false);
    const canLaunch = activities.length > 0 && locations.length > 0 && usable.length > 0 && !isRunning;
    const set = (patch: Partial<Understood>) => onChange({ ...u, ...patch });
    const setQ = (patch: Partial<SourcingQuery>) => set({ query: { ...q, ...patch } });

    return (
        <div className="flex flex-col rounded-panel border border-line bg-surface p-5 shadow-2xs animate-ds-enter">
            <p className={cn(EYEBROW, "flex items-center gap-1.5")}>
                <AiMark className="size-3.5 text-accent" /> Ce que l&apos;IA a compris
            </p>
            <dl className="mt-4 space-y-4">
                <Row icon={Building2} label="Activités">
                    {activities.length ? (
                        activities.map((a) => (
                            <Token key={a.label} onRemove={() => setQ({ activities: activities.filter((x) => x !== a) })}>
                                {a.label}
                                {a.naf && <span className="font-mono text-3xs text-primary-500">{a.naf}</span>}
                            </Token>
                        ))
                    ) : (
                        <Missing>Aucune activité lue. Ajustez dans Filtres.</Missing>
                    )}
                </Row>
                <Row icon={MapPin} label="Zones">
                    {locations.length ? (
                        locations.map((l) => (
                            <Token key={l} onRemove={() => setQ({ locations: locations.filter((x) => x !== l) })}>
                                {l}
                            </Token>
                        ))
                    ) : (
                        <Missing>Aucune zone lue. Ajustez dans Filtres.</Missing>
                    )}
                </Row>
                {size && (
                    <Row icon={Users} label="Effectif">
                        <Token onRemove={() => setQ({ headcount: undefined })}>{size}</Token>
                    </Row>
                )}
                {(u.signals.length > 0 || u.excludeKnown) && (
                    <Row icon={Target} label="Priorité">
                        {u.signals.map((id: SignalId) => (
                            <Token key={id} tone="accent" onRemove={() => set({ signals: u.signals.filter((x) => x !== id) })}>
                                {SIGNAL_BY_ID[id]?.label ?? id}
                            </Token>
                        ))}
                        {u.excludeKnown && (
                            <Token tone="accent" onRemove={() => set({ excludeKnown: false })}>
                                Sans les sociétés déjà au CRM
                            </Token>
                        )}
                    </Row>
                )}
                {u.traits && u.traits.length > 0 && (
                    <Row icon={Sparkles} label="Points communs">
                        <p className="text-sm text-ink-2">{u.traits.join(", ")}</p>
                    </Row>
                )}
            </dl>
            {u.notes.length > 0 && (
                <p className="mt-4 rounded-control bg-surface-2 px-3 py-2 text-xs text-ink-3">
                    Non transformé en filtre : {u.notes.join(" ; ")}. Le fit IA en tiendra compte.
                </p>
            )}

            <div className="mt-5 border-t border-line pt-4">
                <p className="mb-2 text-xs font-medium text-ink-3">Sources</p>
                <div className="flex flex-wrap gap-2">
                    {SOURCES.map((s) => {
                        const off = providers?.[s.id]?.configured === false;
                        const on = sources.includes(s.id) && !off;
                        return (
                            <button
                                key={s.id}
                                type="button"
                                role="checkbox"
                                aria-checked={on}
                                disabled={off}
                                title={off ? "Source non configurée" : s.tagline}
                                onClick={() => onSourcesChange(on ? sources.filter((x) => x !== s.id) : [...sources, s.id])}
                                className={cn(
                                    "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors disabled:opacity-45",
                                    on ? "bg-primary-50 text-primary-700" : "bg-surface-2 text-ink-3 hover:bg-surface-3",
                                    FOCUS_RING,
                                )}
                            >
                                {on && <Check className="size-3.5" />} {s.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
                <Button onClick={() => onLaunch(u)} disabled={!canLaunch}>
                    <Play className="size-4" /> Lancer la recherche
                </Button>
                <Button variant="ghost" onClick={() => onAdjust(u)}>
                    Ajuster dans Filtres <ArrowRight className="size-4" />
                </Button>
            </div>
        </div>
    );
}

function Row({ icon: Icon, label, children }: { icon: typeof MapPin; label: string; children: React.ReactNode }) {
    return (
        <div className="grid grid-cols-[112px_minmax(0,1fr)] items-start gap-3">
            <dt className="flex items-center gap-1.5 pt-1.5 text-xs font-medium text-ink-3">
                <Icon className="size-3.5" /> {label}
            </dt>
            <dd className="flex flex-wrap gap-1.5">{children}</dd>
        </div>
    );
}

function Token({ children, onRemove, tone = "primary" }: { children: React.ReactNode; onRemove: () => void; tone?: "primary" | "accent" }) {
    return (
        <span
            className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full pl-3 pr-1 text-xs font-semibold",
                tone === "accent" ? "bg-accent-soft text-accent-soft-ink" : "bg-primary-50 text-primary-700",
            )}
        >
            {children}
            <button
                type="button"
                onClick={onRemove}
                aria-label="Retirer"
                className={cn("inline-flex size-6 items-center justify-center rounded-full transition-colors hover:bg-black/5", FOCUS_RING)}
            >
                <X className="size-3" />
            </button>
        </span>
    );
}

function Missing({ children }: { children: React.ReactNode }) {
    return <span className="pt-1.5 text-xs text-warning-ink">{children}</span>;
}

function WhatAiDoes() {
    const items = [
        { icon: Target, title: "Fit A, B ou C", text: "Chaque société est notée contre la mission ou votre phrase, avec la raison d'appeler." },
        { icon: Sparkles, title: "Colonnes IA", text: "Posez une question à chaque société (recrute ? quel logiciel ?), réponse sourcée ou « non trouvé »." },
        { icon: Users, title: "Contacts en cascade", text: "Registre, Apollo, puis le site de la société. Les emails devinés restent marqués « probable »." },
        { icon: Bell, title: "Veilles", text: "Une recherche enregistrée se relance chaque semaine et ne montre que les nouvelles sociétés." },
    ];
    return (
        <div className="rounded-card border border-line bg-surface p-5 shadow-card">
            <p className={EYEBROW}>Ce que fait l&apos;IA ici</p>
            <ul className="mt-4 space-y-4">
                {items.map(({ icon: Icon, title, text }) => (
                    <li key={title} className="flex gap-3">
                        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-control bg-primary-50 text-primary-700">
                            <Icon className="size-4" />
                        </span>
                        <span>
                            <span className="block text-sm font-semibold text-ink">{title}</span>
                            <span className="block text-xs leading-relaxed text-ink-3">{text}</span>
                        </span>
                    </li>
                ))}
            </ul>
            <p className="mt-4 border-t border-line pt-3 text-xs text-ink-4">
                Tout ce que l&apos;IA trouve part sur la fiche de la société à l&apos;import : le SDR le lit sur l&apos;écran d&apos;appel.
            </p>
        </div>
    );
}
