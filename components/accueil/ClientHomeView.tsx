"use client";

// Client portal home (app/client/portal). Built for someone who comes once a
// week: the month against its target and the next meetings first, then how the
// campaign gets there. Pure view over GET /api/client/letter
// (lib/client-portal/letter.ts holds every rule); the page owns fetching.
//
// Two clocks, said on the page: confirmed RDV are live, every other figure is
// as of the last Monday 06:00. Every figure says how it is counted on hover.

import Link from "next/link";
import type { ReactNode } from "react";
import { CalendarDays, ChevronRight } from "@/components/icons";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { BOARD_CARD, BOARD_LABEL, BOARD_VALUE } from "@/components/ui/board";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { formatPercent, paceLabel, type PaceVerdict } from "@/lib/missions/pulse";
import { usePrefetchMeetings } from "@/lib/client-portal/use-meetings";
import { formatEuros, type ClientLetter, type LetterUpcomingMeeting } from "@/lib/client-portal/letter";
import { Shimmer } from "./AccueilUI";
import { DEFINED, Definition } from "@/components/client/letter/Definition";
import { DispositionChart, FunnelChart, ReasonsChart, WeeklyChart } from "@/components/client/letter/LetterCharts";

export interface ClientHomeViewProps {
    letter: ClientLetter;
    userName: string;
    /** « Rapport d'hier ». */
    actions?: ReactNode;
    /** The portal's RDV page: the client admin's by default, /commercial/portal/meetings for a commercial. */
    meetingsHref?: string;
}

const fr = (n: number) => n.toLocaleString("fr-FR");
const CARD = cn(BOARD_CARD, "min-w-0 p-5");

const VERDICT_TONE: Partial<Record<PaceVerdict, "success" | "warning">> = {
    ahead: "success",
    on_track: "success",
    reached: "success",
    behind: "warning",
    ended: "warning",
};

export function ClientHomeView({ letter, userName, actions, meetingsHref = "/client/portal/meetings" }: ClientHomeViewProps) {
    const asOf = `Arrêté au ${letter.cutoffLabel}.`;
    const since = letter.sinceLabel ? `le ${letter.sinceLabel}` : "le lancement";
    const called = letter.funnel.find((s) => s.key === "called")?.count ?? 0;
    const reached = letter.funnel.find((s) => s.key === "reached")?.count ?? 0;
    const base = letter.funnel.find((s) => s.key === "base")?.count ?? 0;
    const notReached = letter.dispositions.find((d) => d.key === "notReached")?.count ?? 0;
    const neverCalled = Math.max(0, base - called);
    const hasCost = letter.roi.costPerRdv !== null;

    return (
        <div className="mx-auto w-full max-w-[1200px] space-y-4 pb-10 text-ink">
            <PageHeader
                title={userName ? `Bonjour ${userName}` : "Accueil"}
                subtitle={[letter.headline.title, letter.headline.detail].filter(Boolean).join(" ")}
                actions={actions}
                className="mb-0"
            />

            {/* The answer first: the month, then who is coming up. */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                <MonthCard month={letter.month} />
                <NextMeetings meetings={letter.upcoming.slice(0, 3)} total={letter.upcomingTotal} href={meetingsHref} />
            </div>

            <section aria-label="Chiffres clés de la campagne" className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", hasCost && "lg:grid-cols-3")}>
                <Figure
                    label="Décideurs contactés"
                    definition={`Décideurs de votre cible appelés au moins une fois, depuis ${since} jusqu’au ${letter.cutoffLabel}.`}
                    value={fr(called)}
                    note={base ? `sur ${fr(base)} dans votre cible, soit ${formatPercent(called / base)}` : "Aucune liste active pour l’instant"}
                />
                <Figure
                    label="Décideurs joints"
                    definition={`Part des décideurs appelés qu’on a eus en ligne au moins une fois (tout sauf pas de réponse, barrage, numéro invalide). ${asOf}`}
                    value={called ? formatPercent(reached / called) : "Aucun"}
                    note={`${fr(reached)} ${reached > 1 ? "décideurs ont décroché" : "décideur a décroché"}`}
                />
                {hasCost && (
                    <Figure
                        label="Coût par rendez-vous confirmé"
                        definition={`Montant HT facturé pour ${letter.roi.investedLabel}, divisé par les RDV confirmés sur ces mêmes mois. ${asOf}`}
                        value={formatEuros(letter.roi.costPerRdv as number)}
                        note={`${formatEuros(letter.roi.invested as number)} pour ${letter.roi.confirmedInvoiced} RDV, ${letter.roi.investedLabel}`}
                        className="sm:max-lg:col-span-2"
                    />
                )}
            </section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <section aria-labelledby="letter-weeks" className={CARD}>
                    <CardHead id="letter-weeks" title="Rendez-vous confirmés par semaine" sub="Par semaine de confirmation." />
                    {letter.weeks.length ? <WeeklyChart weeks={letter.weeks} letterWeekStart={letter.week.start} /> : <Empty>La campagne n’a pas encore commencé.</Empty>}
                </section>
                <section aria-labelledby="letter-funnel" className={CARD}>
                    <CardHead id="letter-funnel" title="De votre cible aux rendez-vous" sub={`Depuis ${since}. À droite, la part de l’étape précédente.`} />
                    <FunnelChart steps={letter.funnel} />
                </section>
                <section aria-labelledby="letter-dispositions" className={CARD}>
                    <CardHead id="letter-dispositions" title={called > 1 ? `Où en sont les ${fr(called)} décideurs contactés` : "Où en sont les décideurs contactés"} sub="La situation actuelle de chaque décideur appelé." />
                    {called ? (
                        <>
                            <DispositionChart items={letter.dispositions} total={called} />
                            {(notReached > 0 || neverCalled > 0) && (
                                <p className="mt-4 text-[13px] text-ink-3">
                                    {notReached > 0 && <>{fr(notReached)} {notReached > 1 ? "décideurs appelés restent" : "décideur appelé reste"} à joindre. </>}
                                    {neverCalled > 0 && <>{fr(neverCalled)} {neverCalled > 1 ? "décideurs de votre cible n’ont" : "décideur de votre cible n’a"} pas encore été {neverCalled > 1 ? "appelés" : "appelé"}.</>}
                                </p>
                            )}
                        </>
                    ) : (
                        <Empty>Aucun décideur appelé à cette date.</Empty>
                    )}
                </section>
                <section aria-labelledby="letter-market" className={CARD}>
                    <CardHead
                        id="letter-market"
                        title="Pourquoi certains refusent"
                        sub={letter.refusals.total
                            ? `${fr(letter.refusals.total)} ${letter.refusals.total > 1 ? "décideurs ont décliné" : "décideur a décliné"}, par motif noté pendant l’appel.`
                            : "Les motifs notés par l’équipe pendant l’appel."}
                    />
                    {letter.refusals.total ? <ReasonsChart refusals={letter.refusals} /> : <Empty>Aucun refus enregistré à cette date.</Empty>}
                </section>
            </div>

            <p className="text-xs text-ink-3">
                Les rendez-vous confirmés sont en direct. Les autres chiffres sont arrêtés au {letter.cutoffLabel}. Passez sur un chiffre pour voir comment il est compté.
            </p>
        </div>
    );
}

// ── The month ─────────────────────────────────────────────────────────────

const todayLabel = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" });

function MonthCard({ month }: { month: ClientLetter["month"] }) {
    const { pace, target, confirmed } = month;
    const expected = pace.expected !== null ? Math.round(pace.expected) : null;
    const showPace = expected !== null && (pace.verdict === "on_track" || pace.verdict === "ahead" || pace.verdict === "behind");
    const definition = target
        ? `RDV confirmés en ${month.label}, en direct. Objectif du mois : l’objectif de la mission réparti sur sa durée, soit ${target} en ${month.label}. Le repère montre où en serait un rythme régulier.`
        : `RDV confirmés en ${month.label}, en direct. La mission n’a pas d’objectif chiffré.`;
    return (
        <Definition text={definition} className="rounded-2xl">
            <section aria-label={`Rendez-vous confirmés en ${month.label}`} className={cn(CARD, "flex h-full flex-col")}>
                <div className="flex items-start justify-between gap-3">
                    <h2 className={cn(BOARD_LABEL, DEFINED)}>Rendez-vous confirmés en {month.label}</h2>
                    {pace.verdict !== "no_target" && <Badge variant={VERDICT_TONE[pace.verdict] ?? "default"}>{paceLabel(pace.verdict)}</Badge>}
                </div>
                <p className="mt-2 text-[44px] font-medium leading-[52px] tracking-[-0.03em] text-ink tabular-nums">
                    {confirmed}
                    {target && <span className="ml-2 text-lg font-medium tracking-normal text-ink-3">sur {target}</span>}
                </p>
                <div className="mt-auto pt-4">
                    {target ? (
                        <>
                            <div className="relative h-2.5 rounded-full bg-surface-3" aria-hidden>
                                <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${Math.min(100, (confirmed / target) * 100)}%` }} />
                                {expected !== null && expected > 0 && (
                                    <div className="absolute -inset-y-1 w-0.5 rounded-full bg-ink" style={{ left: `${Math.min(99, (expected / target) * 100)}%` }} />
                                )}
                            </div>
                            {showPace && (
                                <p className="mt-2.5 text-[13px] text-ink-3">
                                    Repère : {expected} {expected > 1 ? "attendus" : "attendu"} au {todayLabel.format(new Date())}
                                </p>
                            )}
                        </>
                    ) : (
                        <p className="text-[13px] text-ink-3">Votre campagne n’a pas d’objectif chiffré.</p>
                    )}
                </div>
            </section>
        </Definition>
    );
}

function Figure({ label, definition, value, note, className }: { label: string; definition: string; value: string; note: string; className?: string }) {
    return (
        <Definition text={definition} className={cn("rounded-2xl", className)}>
            <div className={cn(BOARD_CARD, "h-full p-4")}>
                <p className={cn(BOARD_LABEL, DEFINED)}>{label}</p>
                <p className={cn(BOARD_VALUE, "mt-0.5")}>{value}</p>
                <p className="text-[13px] text-ink-3">{note}</p>
            </div>
        </Definition>
    );
}

// ── Next meetings ─────────────────────────────────────────────────────────

const dayFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Paris" });
const timeFmt = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const dayKey = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" });

function meetingDay(iso: string): string {
    const at = new Date(iso);
    const key = dayKey.format(at);
    const now = new Date();
    if (key === dayKey.format(now)) return "Aujourd’hui";
    if (key === dayKey.format(new Date(now.getTime() + 86_400_000))) return "Demain";
    const label = dayFmt.format(at);
    return label.charAt(0).toUpperCase() + label.slice(1);
}

function NextMeetings({ meetings, total, href }: { meetings: LetterUpcomingMeeting[]; total: number; href: string }) {
    const prefetch = usePrefetchMeetings();
    return (
        <section aria-labelledby="letter-upcoming" className={cn(CARD, "flex flex-col")} onPointerEnter={prefetch} onFocus={prefetch}>
            <div className="flex items-center justify-between gap-4">
                <h2 id="letter-upcoming" className="text-base font-semibold text-ink">Prochains rendez-vous</h2>
                {total > 0 && <ButtonLink href={href} variant="link" size="sm">{total > meetings.length ? `Voir les ${total}` : "Tout voir"}</ButtonLink>}
            </div>
            {meetings.length === 0 ? (
                <EmptyState
                    variant="inline"
                    icon={CalendarDays}
                    title="Aucun rendez-vous à venir"
                    description="Il apparaîtra ici dès que votre manager de mission l’aura confirmé."
                    className="my-auto py-4"
                />
            ) : (
                <ul className="-mx-2 mt-2 space-y-0.5">
                    {meetings.map((m) => (
                        <li key={m.id}>
                            <Link
                                href={`${href}?rdv=${encodeURIComponent(m.id)}`}
                                className={cn("group flex min-h-[56px] items-center gap-3 rounded-[10px] px-2 py-2 transition-colors hover:bg-surface-2", FOCUS_RING)}
                            >
                                <span className="w-[6.5rem] shrink-0">
                                    <span className="block text-[13px] font-semibold text-ink">{m.date ? meetingDay(m.date) : "Date à fixer"}</span>
                                    {m.date && <span className="block text-xs tabular-nums text-ink-3">{timeFmt.format(new Date(m.date))}</span>}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium text-ink">{m.person}</span>
                                    <span className="block truncate text-xs text-ink-3">{[m.title, m.company].filter(Boolean).join(", ")}</span>
                                </span>
                                {m.format && <Badge variant="default" className="max-sm:hidden">{m.format}</Badge>}
                                <ChevronRight className="size-4 shrink-0 text-ink-4 group-hover:text-ink-2" aria-hidden />
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

// ── Small parts ───────────────────────────────────────────────────────────

function CardHead({ id, title, sub }: { id: string; title: string; sub: string }) {
    return (
        <div className="mb-4">
            <h2 id={id} className="text-base font-semibold text-ink">{title}</h2>
            <p className="mt-0.5 text-[13px] text-ink-3">{sub}</p>
        </div>
    );
}

function Empty({ children }: { children: ReactNode }) {
    return <p className="rounded-[10px] bg-surface-2 px-4 py-6 text-center text-[13px] text-ink-3">{children}</p>;
}

export function ClientHomeSkeleton() {
    return (
        <div className="mx-auto w-full max-w-[1200px] space-y-4 pb-10" aria-busy="true" aria-label="Chargement de votre accueil">
            <div className="space-y-2">
                <Shimmer className="h-7 w-52 rounded-md" />
                <Shimmer className="h-4 w-80 max-w-full rounded-md" />
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                <Shimmer className="h-[228px] rounded-2xl" />
                <Shimmer className="h-[228px] rounded-2xl" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2].map((i) => <Shimmer key={i} className="h-[112px] rounded-2xl" />)}
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Shimmer className="h-[300px] rounded-2xl" />
                <Shimmer className="h-[300px] rounded-2xl" />
            </div>
        </div>
    );
}
