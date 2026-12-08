"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, ChevronRight } from "@/components/icons";
import { Button, Drawer } from "@/components/ui";
import { BOARD_CARD, BOARD_LABEL, BOARD_TILE } from "@/components/ui/board";
import { paceLabel, type ListStock } from "@/lib/lists/stock";
import type { ListReadiness } from "@/lib/lists/readiness";
import type { ListHealthMetrics } from "@/lib/types/health";
import { cn } from "@/lib/utils";
import { num, plural } from "./import/source";
import { isCallable, ListReadinessNote } from "./ListReadinessNote";

const PARTS: { id: "treated" | "toCall" | "emailOnly" | "dead"; label: string; color: string }[] = [
    { id: "treated", label: "déjà traités", color: "bg-primary" },
    { id: "toCall", label: "à appeler", color: "bg-primary-300" },
    { id: "emailOnly", label: "email seulement", color: "bg-primary-100" },
    { id: "dead", label: "injoignables", color: "bg-line-strong" },
];

const perDay = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });

/** The list in one card: who is left, and how fast it goes. The rest is one click away. */
export function ListSummary({
    listId,
    stock,
    health,
    healthFailed,
    readiness,
    onChanged,
}: {
    listId: string;
    stock: ListStock;
    health: ListHealthMetrics | undefined;
    healthFailed: boolean;
    readiness: ListReadiness | null;
    onChanged: () => void;
}) {
    const [open, setOpen] = useState(false);
    const loading = !health && !healthFailed;
    const last = health?.daysSinceLastAction;

    return (
        <section className={cn(BOARD_CARD, "@container")} aria-label="Où en est la liste">
            <div className="grid gap-x-10 gap-y-5 p-4 sm:p-5 @min-[820px]:grid-cols-[minmax(0,1fr)_auto] @min-[820px]:items-center">
                <div className="min-w-0">
                    <p className={BOARD_LABEL}>Reste à appeler</p>
                    <p className="mt-0.5 flex items-baseline gap-2">
                        <span className="text-[28px] font-medium leading-9 tracking-[-0.02em] text-ink tabular-nums">{num(stock.toCall)}</span>
                        <span className="text-[13px] text-ink-3">sur {plural(stock.prospects, "prospect")}</span>
                    </p>
                    <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                        {PARTS.filter((p) => stock[p.id] > 0).map((p) => (
                            <span key={p.id} className={cn("h-full min-w-1", p.color)} style={{ width: `${(stock[p.id] / Math.max(1, stock.prospects)) * 100}%` }} />
                        ))}
                    </div>
                    <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-ink-3">
                        {PARTS.filter((p) => stock[p.id] > 0).map((p) => (
                            <li key={p.id} className="flex items-center gap-1.5">
                                <span className={cn("size-2 rounded-full", p.color)} aria-hidden />
                                <span className="font-medium tabular-nums text-ink-2">{num(stock[p.id])}</span> {p.label}
                            </li>
                        ))}
                    </ul>
                </div>

                <div className="flex flex-col gap-2">
                    <dl className="grid grid-cols-3 gap-2 @min-[820px]:w-[420px]">
                        <Tile label="Rythme" loading={loading} value={health ? perDay(health.velocity.actionsPerDay7d) : "?"} note="actions par jour" />
                        <Tile label="De quoi tenir" loading={loading} value={stock.daysLeft === 0 ? "0 j" : paceLabel(stock.daysLeft) || "?"} note={stock.daysLeft === 0 ? "tout est traité" : stock.daysLeft ? "à ce rythme" : "aucun appel récent"} />
                        <Tile label="Rendez-vous" loading={loading} value={health ? num(health.resultBreakdown.meetings) : "?"} note="pris sur la liste" />
                    </dl>
                    <div className="flex items-center justify-between gap-3">
                        <p className="min-w-0 truncate text-[12px] text-ink-3">
                            {loading
                                ? "Calcul de l'activité"
                                : last === undefined
                                  ? "Activité indisponible"
                                  : last === null
                                    ? "Personne n'a encore appelé"
                                    : `Dernière action ${last === 0 ? "aujourd'hui" : last === 1 ? "hier" : `il y a ${num(last)} jours`}`}
                        </p>
                        <Button variant="ghost" size="xs" disabled={!health} onClick={() => setOpen(true)} rightIcon={<ChevronRight className="size-3.5" aria-hidden />} className="-mr-1">
                            Voir le détail
                        </Button>
                    </div>
                </div>
            </div>
            {readiness && !isCallable(readiness) && <ListReadinessNote listId={listId} readiness={readiness} onActivated={onChanged} className="mx-4 mb-4 sm:mx-5 sm:mb-5" />}
            {health && <FollowUp open={open} onClose={() => setOpen(false)} health={health} readiness={readiness} listId={listId} onChanged={onChanged} />}
        </section>
    );
}

function Tile({ label, value, note, loading }: { label: string; value: string; note: string; loading: boolean }) {
    const unknown = value === "?";
    return (
        <div className={cn(BOARD_TILE, "min-w-0 px-3 py-2.5")}>
            <dt className="truncate text-[12px] text-ink-3">{label}</dt>
            <dd>
                {loading ? (
                    <span className="my-1.5 block h-3.5 w-12 animate-pulse rounded bg-surface-3 motion-reduce:animate-none" />
                ) : (
                    <span className="block text-[16px] font-medium leading-6 tabular-nums text-ink">{unknown ? <span className="text-ink-3">Inconnu</span> : value}</span>
                )}
                <span className="block text-pretty text-[12px] leading-4 text-ink-3">{note}</span>
            </dd>
        </div>
    );
}

// ── Detail ──────────────────────────────────────

const RESULTS: { id: "positive" | "neutral" | "negative" | "badContact"; label: string; color: string }[] = [
    { id: "positive", label: "Positifs", color: "bg-success" },
    { id: "neutral", label: "Sans réponse ou barrage", color: "bg-line-strong" },
    { id: "negative", label: "Refus", color: "bg-ink-4" },
    { id: "badContact", label: "Mauvais numéros", color: "bg-warning" },
];
const CONFIDENCE: Record<string, string> = { HIGH: "fiable", MEDIUM: "assez fiable", LOW: "peu fiable" };

function FollowUp({
    open,
    onClose,
    health,
    readiness,
    listId,
    onChanged,
}: {
    open: boolean;
    onClose: () => void;
    health: ListHealthMetrics;
    readiness: ListReadiness | null;
    listId: string;
    onChanged: () => void;
}) {
    const { velocity, eta, resultBreakdown: results } = health;
    const total = RESULTS.reduce((n, r) => n + results[r.id], 0);
    const advice = health.hints.filter((h) => h.type === "CRITICAL" || h.type === "WARNING");
    const pct = (n: number | null) => (n === null ? "Inconnu" : `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`);

    return (
        <Drawer isOpen={open} onClose={onClose} title="Suivi de la liste" description="Calculé sur les actions enregistrées par les SDR." size="md">
            <div className="space-y-7 pb-2">
                {advice.length > 0 && (
                    <ul className="space-y-2">
                        {advice.map((h) => (
                            <li key={h.message} className="flex items-start gap-2 rounded-panel bg-warning-soft px-3 py-2.5 text-[13px] leading-relaxed text-warning-ink">
                                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                                <span>
                                    <span className="block font-medium">{h.message}</span>
                                    {h.detail && <span className="block">{h.detail}</span>}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}

                <Block title="Rythme">
                    <Facts
                        rows={[
                            ["Ces 7 derniers jours", `${plural(health.actions7d, "action")}, ${perDay(velocity.actionsPerDay7d)} par jour`],
                            ["Ces 30 derniers jours", `${plural(health.actions30d, "action")}, ${perDay(velocity.actionsPerDay30d)} par jour`],
                            ["Depuis le début", plural(health.totalActions, "action")],
                            [
                                "Fin estimée",
                                eta.etaDate && eta.etaDays
                                    ? `${new Date(eta.etaDate).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}${CONFIDENCE[eta.confidence] ? ` (${CONFIDENCE[eta.confidence]})` : ""}`
                                    : "Pas assez d'appels récents",
                            ],
                        ]}
                    />
                </Block>

                {total > 0 && (
                    <Block title="Résultats">
                        <div className="mb-3 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
                            {RESULTS.filter((r) => results[r.id] > 0).map((r) => (
                                <span key={r.id} className={cn("h-full min-w-1", r.color)} style={{ width: `${(results[r.id] / total) * 100}%` }} />
                            ))}
                        </div>
                        <Facts
                            rows={[
                                ...RESULTS.map((r): [ReactNode, string] => [
                                    <span key={r.id} className="flex items-center gap-2">
                                        <span className={cn("size-2 rounded-full", r.color)} aria-hidden /> {r.label}
                                    </span>,
                                    `${num(results[r.id])}, soit ${pct((results[r.id] / total) * 100)}`,
                                ]),
                                ["Actions donnant un rendez-vous", pct(health.meetingRate)],
                            ]}
                        />
                    </Block>
                )}

                {health.topSdrs.length > 0 && (
                    <Block title="Qui l'appelle">
                        <Facts
                            rows={health.topSdrs.map((s) => [
                                s.sdrName,
                                `${plural(s.actionCount, "action")}${s.meetingsBooked > 0 ? `, ${num(s.meetingsBooked)} RDV` : ""}`,
                            ])}
                        />
                    </Block>
                )}

                {readiness && <ListReadinessNote listId={listId} readiness={readiness} onActivated={onChanged} />}
            </div>
        </Drawer>
    );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section>
            <h3 className="mb-1.5 text-[13px] font-semibold text-ink">{title}</h3>
            {children}
        </section>
    );
}

function Facts({ rows }: { rows: [ReactNode, string][] }) {
    return (
        <dl className="divide-y divide-line-subtle">
            {rows.map(([label, value], i) => (
                <div key={i} className="flex min-h-9 items-center justify-between gap-4 py-2 text-[13px]">
                    <dt className="text-ink-2">{label}</dt>
                    <dd className="text-right font-medium tabular-nums text-ink">{value}</dd>
                </div>
            ))}
        </dl>
    );
}
