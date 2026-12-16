"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, Play, RefreshCw, Sparkles } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { BriefPayload, BriefQuote, BriefSections, BriefStats, BriefStatus, Figures } from "@/lib/manager-pilotage/brief/types";
import { num, shortDay } from "./format";

// ============================================
// « Brief du matin » — written at 08:00 Paris by the morning-brief cron
// (lib/manager-pilotage/brief), from every real conversation of the previous
// working day in the call vault. Quotes are checked against the transcript,
// figures come from the CRM. Day picker, « Régénérer », running state polled.
// ============================================

const BRIEF_KEY = ["manager", "pilotage", "brief"] as const;

async function fetchBrief(day: string | null): Promise<BriefPayload> {
    const res = await fetch(`/api/manager/pilotage/brief${day ? `?day=${day}` : ""}`);
    const json = await res.json();
    if (!json.success) throw new Error(json.error || "Impossible de charger le brief");
    return json.data as BriefPayload;
}

const STATUS: Record<BriefStatus, { label: string; tone: string }> = {
    RUNNING: { label: "En cours d’écriture", tone: "bg-info-soft text-info-ink" },
    DONE: { label: "Prêt", tone: "bg-success-soft text-success-ink" },
    EMPTY: { label: "Chiffres seuls", tone: "bg-surface-3 text-ink-2" },
    FAILED: { label: "Échec", tone: "bg-danger-soft text-danger-ink" },
};

/** « action:<id> » = a call the CRM recorded itself; anything else is a call vault id. */
const recordingHref = (callId: string) =>
    callId.startsWith("action:") ? `/api/actions/${encodeURIComponent(callId.slice(7))}/recording` : `/api/manager/pilotage/brief/recording/${encodeURIComponent(callId)}`;

export function MorningBrief() {
    const qc = useQueryClient();
    const [day, setDay] = useState<string | null>(null);
    const { data, error, isLoading } = useQuery({
        queryKey: [...BRIEF_KEY, day],
        queryFn: () => fetchBrief(day),
        refetchInterval: (q) => (q.state.data?.brief?.status === "RUNNING" ? 5_000 : 5 * 60_000),
    });
    const regen = useMutation({
        mutationFn: async (briefDate: string | null) => {
            const res = await fetch("/api/manager/pilotage/brief", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ briefDate }) });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Brief non lancé");
            return json.data as { briefDate: string };
        },
        onSuccess: (r) => {
            setDay(r.briefDate);
            void qc.invalidateQueries({ queryKey: BRIEF_KEY });
        },
    });

    const brief = data?.brief ?? null;
    const s = brief?.sections ?? null;

    return (
        <section aria-label="Brief du matin" className="rounded-panel border border-line bg-surface px-5 py-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Sparkles className="h-4 w-4 text-accent" aria-hidden />
                <h2 className="font-display text-[18px] font-semibold tracking-[-0.02em] text-ink">Brief du matin</h2>
                {brief && <span className="text-[13px] text-ink-3">journée du {shortDay(brief.readDay)} · lu le {shortDay(brief.briefDate)}</span>}
                {brief && <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-semibold", STATUS[brief.status].tone)}>{STATUS[brief.status].label}</span>}
                <div className="ml-auto flex items-center gap-2">
                    {data && data.days.length > 1 && (
                        <select
                            aria-label="Jour du brief"
                            value={brief?.briefDate ?? ""}
                            onChange={(e) => setDay(e.target.value || null)}
                            className="h-8 rounded-[10px] border border-line bg-surface px-2 text-[12.5px] text-ink"
                        >
                            {data.days.map((d) => (
                                <option key={d.briefDate} value={d.briefDate}>
                                    {shortDay(d.briefDate)} (journée du {shortDay(d.readDay)}){d.status === "FAILED" ? " · échec" : ""}
                                </option>
                            ))}
                        </select>
                    )}
                    <button
                        type="button"
                        onClick={() => regen.mutate(brief?.briefDate ?? null)}
                        disabled={regen.isPending || brief?.status === "RUNNING"}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-line bg-surface px-3 text-[12.5px] font-medium text-ink hover:bg-surface-2 disabled:opacity-50"
                        title="Réécrit le brief de ce jour à partir des appels de la journée lue"
                    >
                        <RefreshCw className={cn("h-3.5 w-3.5", (regen.isPending || brief?.status === "RUNNING") && "animate-spin motion-reduce:animate-none")} aria-hidden />
                        {brief ? "Régénérer" : "Écrire le brief maintenant"}
                    </button>
                </div>
            </div>

            {regen.error && <p className="mt-2 text-[12.5px] text-danger-ink">{regen.error instanceof Error ? regen.error.message : "Brief non lancé"}</p>}
            {data && <SetupNotes data={data} />}

            {isLoading ? (
                <div className="mt-4 h-[160px] animate-pulse rounded-[14px] bg-surface-3 motion-reduce:animate-none" />
            ) : error ? (
                <p className="mt-4 text-[13px] text-ink-3">{error instanceof Error ? error.message : "Erreur"}</p>
            ) : !brief ? (
                <p className="mt-4 rounded-[14px] bg-surface-2 px-4 py-6 text-center text-[13.5px] text-ink-2">
                    Aucun brief pour l’instant. Il s’écrit chaque jour ouvré à 8 h, à partir des conversations transcrites de la veille (coffre d’appels et appels enregistrés par le CRM).
                </p>
            ) : brief.status === "RUNNING" && !s ? (
                <p className="mt-4 rounded-[14px] bg-info-soft px-4 py-6 text-center text-[13.5px] text-info-ink">
                    Lecture des conversations de la veille en cours… Le brief apparaît ici dès qu’il est prêt (quelques minutes).
                </p>
            ) : brief.status === "FAILED" && !s ? (
                <p className="mt-4 flex items-start gap-2 rounded-[14px] bg-danger-soft px-4 py-4 text-[13.5px] text-danger-ink">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    {brief.error ?? "Le brief n’a pas pu être écrit."}
                </p>
            ) : s ? (
                <BriefBody s={s} stats={brief.stats} error={brief.error} slackPostedAt={brief.slackPostedAt} />
            ) : null}
        </section>
    );
}

function SetupNotes({ data }: { data: BriefPayload }) {
    const notes = [
        !data.enabled && "Brief automatique désactivé (SystemConfig pilotage.brief.enabled = false).",
        !data.modelConfigured && "Aucune clé IA : ajoutez TAILEE_API_KEY (ou OPENAI_API_KEY).",
        !data.vaultConfigured && "Coffre d’appels non relié (VAULT_API_URL / VAULT_API_KEY) : pas de transcriptions à lire.",
        !data.slackConfigured && "Slack non relié : ajoutez SLACK_PILOTAGE_WEBHOOK_URL pour recevoir le brief à 8 h.",
    ].filter(Boolean) as string[];
    if (!notes.length) return null;
    return (
        <ul className="mt-2 flex flex-col gap-0.5 text-[12px] text-warning-ink">
            {notes.map((n) => (
                <li key={n}>· {n}</li>
            ))}
        </ul>
    );
}

function figuresText(f: Figures): string {
    return `${num(f.calls)} appels · ${num(f.reached)} joints · ${num(f.meetings)} RDV · ${num(f.conversations)} conversations lues`;
}

function Quote({ q }: { q: BriefQuote }) {
    if (!q.text) {
        return (
            <a href={recordingHref(q.callId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] font-medium text-link hover:underline">
                <Play className="h-3 w-3" aria-hidden /> Écouter l’appel
            </a>
        );
    }
    return (
        <blockquote className="mt-1 border-l-2 border-accent/50 pl-2.5 text-[12.5px] italic text-ink-2">
            « {q.text} »{" "}
            <a href={recordingHref(q.callId)} target="_blank" rel="noreferrer" className="not-italic font-medium text-link hover:underline">
                Écouter
            </a>
        </blockquote>
    );
}

function BriefBody({ s, stats, error, slackPostedAt }: { s: BriefSections; stats: BriefStats | null; error: string | null; slackPostedAt: string | null }) {
    const [openMission, setOpenMission] = useState<string | null>(s.missions[0]?.missionId ?? null);
    return (
        <div className="mt-3 flex flex-col gap-5">
            <div>
                <p className="text-[15px] font-medium text-ink">{s.headline}</p>
                <p className="mt-1 font-mono text-[12px] tabular-nums text-ink-3">{figuresText(s.team)}</p>
            </div>

            {s.decisions.length > 0 && (
                <div>
                    <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-3">À décider aujourd’hui</h3>
                    <ol className="grid gap-2 md:grid-cols-3">
                        {s.decisions.map((d, i) => (
                            <li key={i} className="rounded-[14px] border border-line bg-surface-2 px-3.5 py-3">
                                <p className="flex gap-2 text-[14px] font-semibold text-ink">
                                    <span className="font-mono text-accent">{i + 1}</span>
                                    {d.title}
                                </p>
                                {d.why && <p className="mt-1 text-[12.5px] text-ink-2">{d.why}</p>}
                                {d.missionId && (
                                    <Link href={`/manager/missions/${d.missionId}`} className="mt-1.5 inline-block text-[12px] font-medium text-link hover:underline">
                                        Ouvrir la mission
                                    </Link>
                                )}
                            </li>
                        ))}
                    </ol>
                </div>
            )}

            {s.missions.length > 0 && (
                <div>
                    <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-3">Par mission · ce que disent les prospects</h3>
                    <ul className="flex flex-col divide-y divide-line-subtle rounded-[14px] border border-line">
                        {s.missions.map((m) => {
                            const open = openMission === m.missionId;
                            return (
                                <li key={m.missionId}>
                                    <button type="button" onClick={() => setOpenMission(open ? null : m.missionId)} aria-expanded={open} className="flex w-full items-start gap-3 px-3.5 py-2.5 text-left hover:bg-surface-2">
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-[14px] font-semibold text-ink">
                                                {m.name}
                                                {m.client ? <span className="font-normal text-ink-3"> · {m.client}</span> : null}
                                            </p>
                                            <p className="truncate text-[12.5px] text-ink-2">{m.headline || figuresText(m.figures)}</p>
                                        </div>
                                        <span className="shrink-0 font-mono text-[12px] tabular-nums text-ink-3">
                                            {m.figures.meetings} RDV · {m.figures.conversations} lues
                                        </span>
                                        <ChevronDown className={cn("mt-0.5 h-4 w-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")} aria-hidden />
                                    </button>
                                    {open && (
                                        <div className="grid gap-4 px-3.5 pb-4 pt-1 lg:grid-cols-2">
                                            <div className="flex flex-col gap-2">
                                                <p className="font-mono text-[12px] tabular-nums text-ink-3">{figuresText(m.figures)}</p>
                                                {m.prospectsSay && <p className="text-[13px] text-ink">{m.prospectsSay}</p>}
                                                {m.pitchChange && (
                                                    <p className="rounded-[10px] bg-accent-soft px-3 py-2 text-[13px] text-accent-soft-ink">
                                                        <b>À changer dans le pitch :</b> {m.pitchChange}
                                                    </p>
                                                )}
                                                <PointList title="Le pitch accroche" items={m.pitchWorks} />
                                                <PointList title="Le pitch bloque" items={m.pitchFails} />
                                                <PointList title="Signaux d’achat" items={m.signals} />
                                            </div>
                                            <div>
                                                <p className="mb-1 text-[12px] font-semibold text-ink-2">Objections</p>
                                                {m.objections.length ? (
                                                    <ul className="flex flex-col gap-2.5">
                                                        {m.objections.map((o) => (
                                                            <li key={o.label}>
                                                                <p className="text-[13px] text-ink">
                                                                    <b>{o.label}</b> <span className="font-mono text-[12px] text-ink-3">· {o.count} appel{o.count > 1 ? "s" : ""}</span>
                                                                </p>
                                                                {o.quotes.map((q) => (
                                                                    <Quote key={q.callId + q.text} q={q} />
                                                                ))}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                ) : (
                                                    <p className="text-[12.5px] text-ink-3">Aucune objection relevée.</p>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}

            {s.sdrs.length > 0 && (
                <div>
                    <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-3">Coaching SDR · visible des managers seulement</h3>
                    <ul className="grid gap-2 md:grid-cols-2">
                        {s.sdrs.map((d) => (
                            <li key={d.sdrId} className="rounded-[14px] border border-line px-3.5 py-3">
                                <div className="flex items-baseline justify-between gap-3">
                                    <p className="truncate text-[14px] font-semibold text-ink">{d.name}</p>
                                    <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-ink-3">
                                        {d.figures.calls} appels · {d.figures.meetings} RDV
                                    </span>
                                </div>
                                {d.strength && <p className="mt-1 text-[12.5px] text-success-ink">+ {d.strength}</p>}
                                {d.fix && <p className="mt-0.5 text-[12.5px] text-warning-ink">→ {d.fix}</p>}
                                {d.replay && (
                                    <div className="mt-1.5">
                                        <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-3">À réécouter</p>
                                        <Quote q={d.replay} />
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {s.rdvRisks.length > 0 && (
                <div>
                    <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-3">RDV à risque</h3>
                    <ul className="flex flex-col gap-2">
                        {s.rdvRisks.map((r) => (
                            <li key={r.callId} className="rounded-[14px] border border-warning-line bg-warning-soft/40 px-3.5 py-2.5">
                                <p className="text-[13px] text-ink">
                                    <b>{r.company ?? "Prospect"}</b>
                                    <span className="text-ink-3">
                                        {" "}
                                        · {r.mission}
                                        {r.sdr ? ` · ${r.sdr}` : ""}
                                    </span>
                                </p>
                                <p className="text-[12.5px] text-ink-2">{r.reason}</p>
                                {r.quote ? <Quote q={r.quote} /> : <Quote q={{ callId: r.callId, text: "" }} />}
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {(s.vaultGaps.length > 0 || s.feedback.expected > 0) && (
                <div className="flex flex-wrap gap-x-8 gap-y-2 text-[12.5px] text-ink-2">
                    {s.feedback.expected > 0 && (
                        <p>
                            Retours journée : <b className="font-mono">{s.feedback.received}</b> sur {s.feedback.expected} SDR
                            {s.feedback.blockers[0] ? ` · blocage le plus cité : « ${s.feedback.blockers[0].label} »` : ""}
                        </p>
                    )}
                    {s.vaultGaps.length > 0 && (
                        <p>
                            Trous dans le coffre : {s.vaultGaps.map((g) => `${g.sdr} (${g.logged - g.inVault} appel${g.logged - g.inVault > 1 ? "s" : ""} absents)`).join(", ")}
                        </p>
                    )}
                </div>
            )}

            <p className="border-t border-line-subtle pt-2 text-[11.5px] text-ink-3">
                {stats
                    ? `${stats.read} conversations lues sur ${stats.eligible} éligibles (≥ 45 s, transcrites)${stats.skipped ? `, ${stats.skipped} non lues (plafond)` : ""} · ${stats.quotesDropped} citation(s) écartée(s) car absentes de la transcription · via ${stats.gateway === "tailee" ? "tailee" : "OpenAI"}, ${stats.modelCalls} appel(s) au modèle, ≈ ${stats.costEurEstimate.toLocaleString("fr-FR")} € au tarif OpenAI · ${Math.round(stats.durationMs / 1000)} s`
                    : ""}
                {slackPostedAt ? " · posté sur Slack" : ""}
                {error ? ` · ${error}` : ""}
            </p>
        </div>
    );
}

function PointList({ title, items }: { title: string; items: { text: string; quote: BriefQuote | null }[] }) {
    if (!items.length) return null;
    return (
        <div>
            <p className="text-[12px] font-semibold text-ink-2">{title}</p>
            <ul className="mt-0.5 flex flex-col gap-1.5">
                {items.map((p, i) => (
                    <li key={i} className="text-[12.5px] text-ink">
                        {p.text}
                        {p.quote && <Quote q={p.quote} />}
                    </li>
                ))}
            </ul>
        </div>
    );
}
