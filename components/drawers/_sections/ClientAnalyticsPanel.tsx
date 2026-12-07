"use client";

import { useCallback, useEffect, useState } from "react";
import { DateInput } from "@/components/ui";
import { CalendarCheck, Clock, Loader2, Phone, RefreshCw, TrendingUp, Zap } from "@/components/icons";

// « Performance » of a client: call KPIs over a period and the profiles that
// convert. Moved from the old /manager/clients/[id] page, same endpoints.

interface Kpis {
    totalCalls?: number;
    meetings?: number;
    conversionRate?: number;
    totalTalkTime?: number;
}

interface PersonaRow {
    value: string;
    calls: number;
    meetings: number;
    conversionRate: number;
}

interface Persona {
    byFunction?: PersonaRow[];
    bySector?: PersonaRow[];
}

const isoDay = (date: Date) => date.toISOString().split("T")[0];

function Kpi({ label, value, icon: Icon }: { label: string; value: string | number; icon: typeof Phone }) {
    return (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <Icon className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                {label}
            </div>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
        </div>
    );
}

function PersonaList({ title, rows }: { title: string; rows: PersonaRow[] }) {
    return (
        <div>
            <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h4>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                {rows.slice(0, 8).map((row) => (
                    <li key={row.value} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
                        <span className="min-w-0 truncate font-medium text-slate-800" title={row.value}>{row.value}</span>
                        <span className="flex shrink-0 items-center gap-4 text-xs tabular-nums">
                            <span className="text-slate-500">{row.calls} appels</span>
                            <span className="font-semibold text-emerald-700">{row.meetings} RDV</span>
                            <span className="w-10 text-right font-semibold text-primary-700">{row.conversionRate}%</span>
                        </span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export function ClientAnalyticsPanel({ clientId, missionIds }: { clientId: string; missionIds: string[] }) {
    const [range, setRange] = useState(() => {
        const to = new Date();
        const from = new Date();
        from.setDate(from.getDate() - 30);
        return { from: isoDay(from), to: isoDay(to) };
    });
    const [kpis, setKpis] = useState<Kpis | null>(null);
    const [persona, setPersona] = useState<Persona | null>(null);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    const missionKey = missionIds.join(",");

    const load = useCallback(async () => {
        if (!range.from || !range.to) return;
        setLoading(true);
        setFailed(false);
        try {
            const stats = new URLSearchParams({ from: range.from, to: range.to });
            stats.append("clientIds[]", clientId);
            const personaParams = new URLSearchParams({ from: range.from, to: range.to });
            missionKey.split(",").filter(Boolean).forEach((id) => personaParams.append("missionIds[]", id));
            const [statsRes, personaRes] = await Promise.all([
                fetch(`/api/analytics/stats?${stats}`).then((r) => r.json()),
                missionKey ? fetch(`/api/analytics/persona?${personaParams}`).then((r) => r.json()) : Promise.resolve(null),
            ]);
            setKpis(statsRes?.success ? statsRes.data?.kpis ?? null : null);
            setPersona(personaRes?.success ? personaRes.data : null);
        } catch {
            setFailed(true);
        } finally {
            setLoading(false);
        }
    }, [clientId, missionKey, range.from, range.to]);

    useEffect(() => {
        void load();
    }, [load]);

    const hasPersona = (persona?.byFunction?.length ?? 0) > 0 || (persona?.bySector?.length ?? 0) > 0;

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-base font-bold text-slate-900">Performance</h3>
                    <p className="mt-0.5 text-sm text-slate-500">Appels, rendez-vous et profils qui convertissent sur la période.</p>
                </div>
                <div className="flex items-center gap-2">
                    <DateInput
                        value={range.from}
                        onChange={(e) => setRange((p) => ({ ...p, from: e.target.value }))}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                    />
                    <span className="text-slate-400" aria-hidden>→</span>
                    <DateInput
                        value={range.to}
                        onChange={(e) => setRange((p) => ({ ...p, to: e.target.value }))}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                    />
                    <button
                        type="button"
                        onClick={() => void load()}
                        aria-label="Actualiser"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                    >
                        <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden />
                    </button>
                </div>
            </div>

            {failed && (
                <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                    Impossible de charger les statistiques. <button type="button" className="underline" onClick={() => void load()}>Réessayer</button>
                </p>
            )}

            {loading && !kpis ? (
                <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-primary-500" aria-label="Chargement" /></div>
            ) : kpis ? (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <Kpi label="Appels" value={kpis.totalCalls ?? 0} icon={Phone} />
                    <Kpi label="RDV" value={kpis.meetings ?? 0} icon={CalendarCheck} />
                    <Kpi label="Conversion" value={`${kpis.conversionRate ?? 0}%`} icon={TrendingUp} />
                    <Kpi label="Temps de parole" value={`${Math.round((kpis.totalTalkTime ?? 0) / 60)} min`} icon={Clock} />
                </div>
            ) : (
                !failed && <p className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">Aucune donnée pour cette période.</p>
            )}

            <section aria-labelledby="persona-title" className="space-y-4">
                <h3 id="persona-title" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Zap className="h-4 w-4 text-primary-500" aria-hidden />
                    Cibles qui performent
                </h3>
                {hasPersona ? (
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                        {(persona?.byFunction?.length ?? 0) > 0 && <PersonaList title="Par fonction" rows={persona!.byFunction!} />}
                        {(persona?.bySector?.length ?? 0) > 0 && <PersonaList title="Par secteur" rows={persona!.bySector!} />}
                    </div>
                ) : (
                    <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
                        {loading ? "Chargement…" : "Pas encore de données sur les profils."}
                    </p>
                )}
            </section>
        </div>
    );
}
