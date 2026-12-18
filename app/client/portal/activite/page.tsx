"use client";

// Client portal, Prospects > « Appels »: the calls of a period under their day.
// Same shape as « Rendez-vous »: one row of filters, then the list.

import { useDeferredValue, useMemo, useState } from "react";
import { useFeatureEnabled } from "@/lib/runtime-config/license";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarCheck, CalendarDays, ChevronDown, Mail, Phone, PhoneCall, Search } from "@/components/icons";
import { Button, EmptyState, Input, PageHeader, SegmentedControl, Select, Skeleton, StatCard } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { dayKey, fmtDuration, fmtTime, RESULT_META, type CallItem } from "@/components/activity/CallActivity";
import { canonicalStatus, statusLabel } from "@/lib/statuses/catalog";
import { cn } from "@/lib/utils";

const PERIODS = [
    { value: "7", label: "7 jours" },
    { value: "30", label: "30 jours" },
    { value: "90", label: "3 mois" },
] as const;
type Period = (typeof PERIODS)[number]["value"];

const ANY = "all";
/** Days shown first, then added by « Afficher plus ». */
const DAYS_STEP = 10;

async function getData<T>(url: string, signal: AbortSignal): Promise<T> {
    const res = await fetch(url, { signal });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error ?? "Réessayez dans un instant.");
    return json.data as T;
}

/** The day `days` ago in the reader's own calendar (an ISO date would shift near midnight). */
const daysAgo = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return dayKey(d.toISOString());
};

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const person = (c: CallItem) => [c.contact?.firstName, c.contact?.lastName].filter(Boolean).join(" ");
const company = (c: CallItem) => c.contact?.company?.name ?? c.company?.name ?? "";
const plural = (n: number, word: string) => `${n.toLocaleString("fr-FR")} ${word}${n > 1 ? "s" : ""}`;

function dayTitle(key: string): string {
    if (key === daysAgo(0)) return "Aujourd'hui";
    if (key === daysAgo(1)) return "Hier";
    const label = new Date(`${key}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    return label.charAt(0).toUpperCase() + label.slice(1);
}

export default function ClientPortalCallsPage() {
    const staffing = useFeatureEnabled("staffing");
    const [period, setPeriod] = useState<Period>("30");
    const [result, setResult] = useState(ANY);
    const [typed, setTyped] = useState("");
    const query = useDeferredValue(typed);
    const [shownDays, setShownDays] = useState(DAYS_STEP);

    const calls = useQuery({
        queryKey: ["client", "calls", period],
        queryFn: ({ signal }) => getData<{ items: CallItem[] }>(`/api/client/calls?startDate=${daysAgo(Number(period))}&endDate=${daysAgo(0)}`, signal),
        // Changing the period keeps the list on screen until the new one is there.
        placeholderData: keepPreviousData,
        gcTime: 30 * 60_000,
        retry: 1,
    });

    const items = calls.data?.items;
    const matching = useMemo(() => {
        const needle = fold(query.trim());
        if (!needle) return items ?? [];
        return (items ?? []).filter((c) => fold([person(c), company(c), c.contact?.title, c.contact?.email, c.contact?.phone, c.note].filter(Boolean).join(" ")).includes(needle));
    }, [items, query]);

    const resultCounts = useMemo(() => {
        const counts = new Map<string, number>();
        for (const c of matching) {
            const code = canonicalStatus(c.result);
            counts.set(code, (counts.get(code) ?? 0) + 1);
        }
        return [...counts].sort((a, b) => b[1] - a[1]);
    }, [matching]);

    const visible = useMemo(() => (result === ANY ? matching : matching.filter((c) => canonicalStatus(c.result) === result)), [matching, result]);
    const days = useMemo(() => {
        const byDay = new Map<string, CallItem[]>();
        for (const c of visible) {
            const key = dayKey(c.createdAt);
            const list = byDay.get(key);
            if (list) list.push(c);
            else byDay.set(key, [c]);
        }
        return [...byDay].sort((a, b) => b[0].localeCompare(a[0]));
    }, [visible]);

    // Day by day figures of the whole period: they do not follow the search or the result filter.
    const perDay = useMemo(() => {
        const byDay = new Map<string, { calls: number; people: Set<string>; meetings: number }>();
        for (const c of items ?? []) {
            const key = dayKey(c.createdAt);
            const day = byDay.get(key) ?? { calls: 0, people: new Set<string>(), meetings: 0 };
            day.calls += 1;
            const who = person(c) || company(c);
            day.people.add(c.contact?.id ?? (who ? `${who}|${company(c)}` : c.id));
            if (c.result === "MEETING_BOOKED") day.meetings += 1;
            byDay.set(key, day);
        }
        return [...byDay]
            .sort((a, b) => b[0].localeCompare(a[0]))
            .map(([key, d]) => ({ key, calls: d.calls, people: d.people.size, meetings: d.meetings }));
    }, [items]);

    const restart = () => setShownDays(DAYS_STEP);
    const searching = typed.trim() !== "" || result !== ANY;

    return (
        <div className="mx-auto w-full max-w-[1200px] space-y-4 pb-10">
            <PageHeader title="Appels" subtitle="Les appels passés par l'équipe, jour par jour." className="mb-0" />

            {!items ? (
                calls.isError ? (
                    <EmptyState icon={AlertTriangle} title="Les appels n'ont pas pu être chargés" description={calls.error.message} action={<Button onClick={() => void calls.refetch()}>Réessayer</Button>} />
                ) : <CallsLoading />
            ) : (
                <>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <StatCard density="compact" label="Appels" value={visible.length.toLocaleString("fr-FR")} icon={PhoneCall} />
                        <StatCard density="compact" label="Rendez-vous obtenus" value={visible.filter((c) => c.result === "MEETING_BOOKED").length.toLocaleString("fr-FR")} icon={CalendarCheck} />
                        <StatCard density="compact" label={staffing ? "Jours travaillés" : "Jours avec appels"} value={days.length.toLocaleString("fr-FR")} icon={CalendarDays} />
                    </div>

                    {perDay.length > 0 && <CallsPerDay days={perDay} stale={calls.isPlaceholderData} />}

                    <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                        <SegmentedControl<Period> sliding ariaLabel="Période" options={[...PERIODS]} value={period} onChange={(p) => { setPeriod(p); restart(); }} />
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <Select
                                className="sm:w-60"
                                value={result}
                                onChange={(v) => { setResult(v); restart(); }}
                                options={[
                                    { value: ANY, label: "Tous les résultats" },
                                    ...resultCounts.map(([code, n]) => ({ value: code, label: `${statusLabel(code)} (${n.toLocaleString("fr-FR")})` })),
                                    // The chosen result stays listed even when the search leaves none of it.
                                    ...(result !== ANY && !resultCounts.some(([code]) => code === result) ? [{ value: result, label: `${statusLabel(result)} (0)` }] : []),
                                ]}
                            />
                            <div className="sm:w-64">
                                <Input type="search" size="md" icon={<Search className="size-4" aria-hidden />} value={typed} onChange={(e) => { setTyped(e.target.value); restart(); }} placeholder="Contact ou entreprise" aria-label="Rechercher un appel" />
                            </div>
                        </div>
                    </div>

                    {days.length === 0 ? (
                        <div className={cn(BOARD_CARD, "animate-ds-enter")}>
                            {searching
                                ? <EmptyState variant="inline" icon={Search} title="Aucun appel trouvé" description="Essayez un autre nom ou un autre résultat." action={<Button variant="secondary" size="sm" onClick={() => { setTyped(""); setResult(ANY); restart(); }}>Effacer les filtres</Button>} />
                                : <EmptyState variant="inline" icon={PhoneCall} title="Aucun appel sur cette période" description="Choisissez une période plus longue." />}
                        </div>
                    ) : (
                        <div className={cn("space-y-5 transition-opacity duration-200", calls.isPlaceholderData && "opacity-60")} aria-busy={calls.isPlaceholderData}>
                            {days.slice(0, shownDays).map(([key, rows], i) => (
                                <section key={key} aria-label={dayTitle(key)} className="animate-ds-enter" style={{ animationDelay: `${Math.min(i, 4) * 35}ms` }}>
                                    <h2 className="mb-2 flex items-baseline gap-2 px-1 text-[13px] font-semibold text-ink">
                                        {dayTitle(key)}
                                        <span className="font-normal tabular-nums text-ink-3">{plural(rows.length, "appel")}</span>
                                    </h2>
                                    <ul className={cn(BOARD_CARD, "divide-y divide-line-subtle overflow-hidden")}>
                                        {rows.map((c) => <CallRow key={c.id} call={c} label={statusLabel(c.result)} color={RESULT_META[c.result]?.color} />)}
                                    </ul>
                                </section>
                            ))}
                            {days.length > shownDays && (
                                <div className="flex justify-center">
                                    <Button variant="secondary" size="sm" onClick={() => setShownDays((n) => n + DAYS_STEP)}>Afficher les jours précédents</Button>
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

type DayFigures = { key: string; calls: number; people: number; meetings: number };

/** One line per day worked: how many calls, how many different people reached, how many meetings. */
function CallsPerDay({ days, stale }: { days: DayFigures[]; stale: boolean }) {
    const [all, setAll] = useState(false);
    const shown = all ? days : days.slice(0, DAYS_STEP);
    const peak = Math.max(...days.map((d) => d.calls), 1);

    return (
        <section aria-label="Appels par jour" aria-busy={stale} className={cn(BOARD_CARD, "overflow-hidden transition-opacity duration-200", stale && "opacity-60")}>
            <h2 className="px-4 pb-1 pt-3.5 text-[13px] font-semibold text-ink">Appels par jour</h2>
            <table className="w-full text-sm">
                <thead>
                    <tr className="text-left text-xs text-ink-3">
                        <th scope="col" className="px-4 py-2 font-medium">Jour</th>
                        <th scope="col" className="px-2 py-2 font-medium">Appels</th>
                        <th scope="col" className="px-2 py-2 text-right font-medium">Personnes appelées</th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">Rendez-vous</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                    {shown.map((d) => (
                        <tr key={d.key}>
                            <th scope="row" className="whitespace-nowrap px-4 py-2 text-left font-normal text-ink">{dayTitle(d.key)}</th>
                            <td className="w-full px-2 py-2">
                                <div className="flex items-center gap-3">
                                    <span className="w-8 shrink-0 text-right font-medium tabular-nums text-ink">{d.calls.toLocaleString("fr-FR")}</span>
                                    <span aria-hidden className="hidden h-2 flex-1 rounded-full bg-surface-2 sm:block">
                                        <span className="block h-full rounded-full bg-primary-500" style={{ width: `${Math.max(3, (d.calls / peak) * 100)}%` }} />
                                    </span>
                                </div>
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums text-ink-2">{d.people.toLocaleString("fr-FR")}</td>
                            <td className="px-4 py-2 text-right tabular-nums text-ink-2">{d.meetings.toLocaleString("fr-FR")}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {days.length > DAYS_STEP && (
                <div className="flex justify-center border-t border-line-subtle py-2">
                    <Button variant="secondary" size="sm" onClick={() => setAll((v) => !v)}>{all ? "Réduire" : `Voir les ${days.length} jours`}</Button>
                </div>
            )}
        </section>
    );
}

function CallRow({ call: c, label, color }: { call: CallItem; label: string; color?: string }) {
    const [open, setOpen] = useState(false);
    const name = person(c) || company(c) || "Contact inconnu";
    const about = [c.contact?.title, person(c) ? company(c) : null].filter(Boolean).join(", ");
    const { email, phone } = c.contact ?? {};
    const more = Boolean(c.note || email || phone);
    const duration = fmtDuration(c.duration);

    const line = (
        <>
            <span className="w-12 shrink-0 text-[13px] tabular-nums text-ink-3">{fmtTime(c.createdAt)}</span>
            <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{name}</span>
                {about && <span className="block truncate text-[13px] text-ink-3">{about}</span>}
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-2 sm:hidden"><Dot color={color} />{label}</span>
            </span>
            <span className="hidden w-16 shrink-0 text-right text-[13px] tabular-nums text-ink-3 md:block">{duration}</span>
            <span className="hidden w-52 shrink-0 items-center gap-2 text-[13px] text-ink-2 sm:flex"><Dot color={color} /><span className="truncate">{label}</span></span>
            <ChevronDown className={cn("size-4 shrink-0 text-ink-3 transition-transform duration-200", open && "rotate-180", !more && "invisible")} aria-hidden />
        </>
    );
    const row = "flex w-full items-center gap-3 px-4 py-2.5 text-left sm:gap-4";

    return (
        <li className="[contain-intrinsic-size:auto_60px] [content-visibility:auto]">
            {more ? (
                <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(row, "outline-none transition-colors duration-150 hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus", open && "bg-surface-2")}>
                    {line}
                </button>
            ) : <div className={row}>{line}</div>}
            {open && (
                <div className="animate-ds-enter space-y-2 bg-surface-2 px-4 pb-3.5 pt-0.5 sm:pl-20">
                    {c.note && <p className="max-w-[70ch] whitespace-pre-line text-[13px] leading-5 text-ink-2">{c.note}</p>}
                    {(phone || email) && (
                        <p className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
                            {phone && <a href={`tel:${phone}`} className="inline-flex items-center gap-1.5 text-primary-700 hover:underline"><Phone className="size-3.5" aria-hidden />{phone}</a>}
                            {email && <a href={`mailto:${email}`} className="inline-flex items-center gap-1.5 break-all text-primary-700 hover:underline"><Mail className="size-3.5 shrink-0" aria-hidden />{email}</a>}
                        </p>
                    )}
                </div>
            )}
        </li>
    );
}

const Dot = ({ color }: { color?: string }) => <span aria-hidden className="size-2 shrink-0 rounded-full bg-ink-4" style={color ? { background: color } : undefined} />;

function CallsLoading() {
    return (
        <div aria-busy="true" aria-label="Chargement des appels" className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[74px] rounded-2xl" />)}</div>
            <Skeleton className="h-9 w-64 rounded-[10px]" />
            <div className={cn(BOARD_CARD, "divide-y divide-line-subtle")}>
                {Array.from({ length: 6 }, (_, i) => <div key={i} className="px-4 py-3"><Skeleton className="h-8" /></div>)}
            </div>
        </div>
    );
}
