"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarCheck, Clock, MailOpen, PhoneCall } from "@/components/icons";
import { cn } from "@/lib/utils";
import { hhmm } from "@/lib/manager-pilotage/team";
import { clock, isWorking, PRESENCE_LABEL, type FeedEvent, type LiveMember, type LivePresence, type PilotageLivePayload } from "@/lib/manager-pilotage/live";
import { initials, num, shortDay } from "./format";

// ============================================
// « En direct » — the navy band at the top of Pilotage: who is really
// working now (call, action, CRM open), the missions being worked, the pulse
// against the previous working day at the same minute, and the live feed.
// Fed by GET /api/manager/pilotage/live every 15 s; call timers tick here.
// ============================================

const DOT: Record<LivePresence, string> = {
    on_call: "bg-accent",
    active: "bg-success",
    crm_open: "bg-info",
    silent: "bg-warning",
    starting: "bg-inverse-ink-3",
    break: "bg-inverse-line",
    before: "bg-inverse-line",
    done: "bg-inverse-line",
    absent: "bg-inverse-line",
    unplanned: "bg-inverse-ink-3",
};

const INK: Record<LivePresence, string> = {
    on_call: "text-inverse-ink",
    active: "text-inverse-ink",
    crm_open: "text-inverse-ink",
    silent: "text-warning",
    starting: "text-inverse-ink-2",
    break: "text-inverse-ink-3",
    before: "text-inverse-ink-3",
    done: "text-inverse-ink-3",
    absent: "text-inverse-ink-3",
    unplanned: "text-inverse-ink-2",
};

/** Seconds since the payload was generated, ticking while someone is on a call. */
function useElapsed(generatedAt: string, ticking: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        setNow(Date.now());
        if (!ticking) return;
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [generatedAt, ticking]);
    return Math.max(0, Math.floor((now - Date.parse(generatedAt)) / 1000));
}

function stateLine(m: LiveMember, elapsed: number): string {
    switch (m.presence) {
        case "on_call":
            return `${m.ringing ? "Sonne" : "En appel"} · ${clock((m.callSeconds ?? 0) + elapsed)}${m.callLabel ? ` · ${m.callLabel}` : ""}`;
        case "silent":
            return `Inactif en créneau · ${m.silentMinutes ?? 0} min`;
        case "break":
            return m.nextStart !== null ? `Pause · reprise ${hhmm(m.nextStart)}` : "Pause";
        case "before":
            return m.nextStart !== null ? `Créneau à ${hhmm(m.nextStart)}` : "Pas encore en ligne";
        default:
            return PRESENCE_LABEL[m.presence];
    }
}

export function LiveHero({ data, loading }: { data: PilotageLivePayload | undefined; loading: boolean }) {
    const ticking = !!data?.team.some((m) => m.presence === "on_call");
    const elapsed = useElapsed(data?.generatedAt ?? new Date(0).toISOString(), ticking);

    if (!data) {
        return <div className={cn("h-[340px] rounded-panel bg-inverse/90", loading && "animate-pulse motion-reduce:animate-none")} aria-busy={loading} />;
    }
    const c = data.counts;
    const working = data.team.filter((m) => isWorking(m.presence)).length;

    return (
        <section aria-label="En direct" className="rounded-panel bg-inverse px-5 py-5 text-inverse-ink sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
                <div className="min-w-0">
                    <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-inverse-ink-3">
                        <span className="relative flex h-2 w-2" aria-hidden>
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60 motion-reduce:animate-none" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
                        </span>
                        En direct · {hhmm(data.today.minute)}
                    </p>
                    <div className="mt-1 flex items-baseline gap-3">
                        <span className="font-display text-[64px] font-semibold leading-[0.9] tracking-[-0.05em] tabular-nums">{working}</span>
                        <span className="text-[16px] text-inverse-ink-2">
                            SDR au travail sur {data.team.length}
                        </span>
                    </div>
                    <p className="mt-2 text-[13px] text-inverse-ink-2">
                        <Count n={c.on_call} label="en appel" dot="bg-accent" /> · <Count n={c.active} label="actif" plural="actifs" dot="bg-success" /> ·{" "}
                        <Count n={c.crm_open} label="CRM ouvert" plural="CRM ouverts" dot="bg-info" />
                        {c.silent > 0 && (
                            <>
                                {" "}
                                · <Count n={c.silent} label="inactif en créneau" plural="inactifs en créneau" dot="bg-warning" />
                            </>
                        )}
                    </p>
                </div>
                <PulseRow pulse={data.pulse} />
            </div>

            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-5">
                <div className="min-w-0 flex-[3_1_520px]">
                    <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-inverse-ink-3">L’équipe</h3>
                    {data.team.length ? (
                        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                            {data.team.map((m) => (
                                <MemberChip key={m.id} m={m} elapsed={elapsed} />
                            ))}
                        </ul>
                    ) : (
                        <p className="rounded-[14px] border border-inverse-line px-4 py-6 text-center text-[13px] text-inverse-ink-2">
                            Personne n’est planifié, connecté ou en appel pour l’instant.
                        </p>
                    )}
                </div>

                <div className="flex min-w-0 flex-[2_1_360px] flex-col gap-5">
                    <div>
                        <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-inverse-ink-3">Missions en cours</h3>
                        {data.missions.length ? (
                            <ul className="flex flex-col gap-1.5">
                                {data.missions.slice(0, 6).map((m) => (
                                    <li key={m.id}>
                                        <Link
                                            href={`/manager/missions/${m.id}`}
                                            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-[12px] bg-inverse-raised px-3 py-2 transition-colors hover:bg-inverse-line"
                                        >
                                            <div className="min-w-0">
                                                <p className="truncate text-[13.5px] font-semibold">
                                                    {m.name}
                                                    {m.client ? <span className="font-normal text-inverse-ink-3"> · {m.client}</span> : null}
                                                </p>
                                                <p className="truncate text-[12px] text-inverse-ink-3">
                                                    {m.sdrs.length ? m.sdrs.map((s) => s.name.split(" ")[0]).join(", ") : "Personne en créneau"} · {m.calls60} appel{m.calls60 > 1 ? "s" : ""} / h, {m.reached60} joint
                                                    {m.reached60 > 1 ? "s" : ""}
                                                </p>
                                            </div>
                                            <div className="text-right">
                                                <p className={cn("font-mono text-[17px] tabular-nums", m.meetingsToday ? "text-inverse-ink" : "text-inverse-ink-3")}>{m.meetingsToday}</p>
                                                <p className="text-[11px] text-inverse-ink-3">RDV auj.</p>
                                            </div>
                                        </Link>
                                    </li>
                                ))}
                                {data.missions.length > 6 && <li className="px-1 text-[12px] text-inverse-ink-3">+ {data.missions.length - 6} autre(s)</li>}
                            </ul>
                        ) : (
                            <p className="text-[13px] text-inverse-ink-2">Aucune mission travaillée en ce moment (ni créneau en cours, ni action depuis 30 min).</p>
                        )}
                    </div>

                    <div>
                        <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-inverse-ink-3">Fil du jour</h3>
                        {data.feed.length ? (
                            <ul className="flex max-h-[232px] flex-col gap-0.5 overflow-y-auto pr-1">
                                {data.feed.map((e) => (
                                    <FeedRow key={e.id} e={e} />
                                ))}
                            </ul>
                        ) : (
                            <p className="text-[13px] text-inverse-ink-2">Rien encore aujourd’hui : ni RDV, ni conversation de plus de 2 min, ni rappel, ni mail ouvert.</p>
                        )}
                    </div>
                </div>
            </div>

            <p className="mt-4 border-t border-inverse-line pt-3 text-[11.5px] text-inverse-ink-3">
                En appel : un appel qui sonne ou en conversation. Actif : une action il y a moins de 15 min. CRM ouvert : une session vue il y a moins de 4 min. Inactif en créneau : rien de tout cela pendant un créneau planifié.
            </p>
        </section>
    );
}

function Count({ n, label, plural, dot }: { n: number; label: string; plural?: string; dot: string }) {
    return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className={cn("h-1.5 w-1.5 rounded-full", dot)} aria-hidden />
            <b className="font-mono font-medium text-inverse-ink">{n}</b> {n > 1 && plural ? plural : label}
        </span>
    );
}

function PulseRow({ pulse }: { pulse: PilotageLivePayload["pulse"] }) {
    const items: { label: string; now: number; before: number | null }[] = [
        { label: "Appels", now: pulse.calls, before: pulse.before?.calls ?? null },
        { label: "Joints", now: pulse.reached, before: pulse.before?.reached ?? null },
        { label: "RDV", now: pulse.meetings, before: pulse.before?.meetings ?? null },
    ];
    return (
        <dl className="flex flex-wrap gap-x-7 gap-y-2" aria-label="Aujourd’hui comparé au jour ouvré précédent à la même heure">
            {items.map((i) => {
                const d = i.before === null ? null : i.now - i.before;
                return (
                    <div key={i.label}>
                        <dt className="text-[12px] text-inverse-ink-3">{i.label} aujourd’hui</dt>
                        <dd className="flex items-baseline gap-2">
                            <span className="font-mono text-[26px] tabular-nums">{num(i.now)}</span>
                            {d !== null && (
                                <span
                                    className={cn("font-mono text-[12px] tabular-nums", d > 0 ? "text-success" : d < 0 ? "text-warning" : "text-inverse-ink-3")}
                                    title={pulse.before ? `${i.before} le ${shortDay(pulse.before.day)} à la même heure` : undefined}
                                >
                                    {d > 0 ? "+" : d < 0 ? "−" : "±"}
                                    {Math.abs(d)}
                                </span>
                            )}
                        </dd>
                    </div>
                );
            })}
            {pulse.before && <p className="basis-full text-[11.5px] text-inverse-ink-3">Écart avec le {shortDay(pulse.before.day)} à la même heure.</p>}
        </dl>
    );
}

function MemberChip({ m, elapsed }: { m: LiveMember; elapsed: number }) {
    const scale = Math.max(1, m.dayQuota ?? 0, m.calls);
    const behind = m.expected !== null && m.expected - m.calls >= 4;
    return (
        <li
            className={cn(
                "rounded-[14px] border px-3 py-2.5",
                m.presence === "on_call" ? "border-accent/60 bg-inverse-raised" : m.presence === "silent" ? "border-warning/50 bg-transparent" : "border-inverse-line bg-transparent",
            )}
        >
            <div className="flex items-center gap-2.5">
                <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-inverse-raised text-[11.5px] font-semibold" aria-hidden>
                    {initials(m.name)}
                    <span className={cn("absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--ds-inverse)]", DOT[m.presence], m.presence === "on_call" && "animate-pulse motion-reduce:animate-none")} />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-semibold">{m.name}</p>
                    <p className={cn("flex items-center gap-1 truncate text-[12px]", INK[m.presence])}>
                        {m.presence === "on_call" && <PhoneCall className="h-3 w-3 shrink-0" aria-hidden />}
                        <span className="truncate">{stateLine(m, elapsed)}</span>
                    </p>
                </div>
                <div className="text-right">
                    <p className={cn("font-mono text-[15px] tabular-nums", m.meetings ? "text-inverse-ink" : "text-inverse-ink-3")}>{m.meetings}</p>
                    <p className="text-[10.5px] text-inverse-ink-3">RDV</p>
                </div>
            </div>
            <div className="mt-2 flex items-center gap-2">
                <div className="relative h-1 flex-1 rounded-full bg-inverse-line">
                    <span className={cn("absolute inset-y-0 left-0 rounded-full", behind ? "bg-warning" : "bg-info")} style={{ width: `${Math.min(100, (m.calls / scale) * 100)}%` }} />
                    {m.expected !== null && m.expected > 0 && (
                        <span className="absolute -inset-y-[3px] w-0.5 rounded-sm bg-inverse-ink" style={{ left: `${Math.min(100, (m.expected / scale) * 100)}%` }} aria-hidden />
                    )}
                </div>
                <span
                    className="shrink-0 font-mono text-[11px] tabular-nums text-inverse-ink-2"
                    title={m.expected !== null ? `${m.calls} appels pour ${m.expected} attendus à cette heure (quota du jour ${m.dayQuota})` : "Pas de créneau planifié aujourd’hui"}
                >
                    {m.calls} / {m.expected ?? "—"}
                </span>
            </div>
            {m.mission && <p className="mt-1 truncate text-[11.5px] text-inverse-ink-3">{m.mission.name}</p>}
        </li>
    );
}

const FEED_ICON = { meeting: CalendarCheck, conversation: PhoneCall, callback: Clock, email_open: MailOpen } as const;
const FEED_VERB = { meeting: "RDV pris", conversation: "Conversation", callback: "Rappel demandé", email_open: "Mail ouvert" } as const;

function FeedRow({ e }: { e: FeedEvent }) {
    const Icon = FEED_ICON[e.kind];
    const time = new Date(e.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
    const body = (
        <>
            <span className="w-10 shrink-0 font-mono text-[11.5px] tabular-nums text-inverse-ink-3">{time}</span>
            <Icon className={cn("h-3.5 w-3.5 shrink-0", e.kind === "meeting" ? "text-success" : "text-inverse-ink-3")} aria-hidden />
            <span className="min-w-0 flex-1 truncate">
                <span className="font-medium text-inverse-ink">{FEED_VERB[e.kind]}</span>
                {e.seconds ? <span className="text-inverse-ink-3"> · {clock(e.seconds)}</span> : null}
                <span className="text-inverse-ink-2"> · {e.label}</span>
                {e.sdr ? <span className="text-inverse-ink-3"> · {e.sdr}</span> : null}
            </span>
        </>
    );
    return (
        <li>
            {e.href ? (
                <Link href={e.href} className="flex items-center gap-2 rounded-[8px] px-1.5 py-1 text-[12.5px] hover:bg-inverse-raised">
                    {body}
                </Link>
            ) : (
                <div className="flex items-center gap-2 px-1.5 py-1 text-[12.5px]">{body}</div>
            )}
        </li>
    );
}
