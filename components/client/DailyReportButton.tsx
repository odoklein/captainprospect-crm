"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, FileBarChart2 } from "@/components/icons";
import { Button, ButtonLink, Drawer, EmptyState } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { DailyReportPanel } from "./DailyReportPanel";
import type { DailyInsight, DailyReport } from "@/lib/client/daily-report-types";

/**
 * « Rapport d'hier », in the header of the client's home. The button appears at
 * 7:30 (client's local time), once the report of the last working day is ready.
 * The report is prefetched, so the button says what happened and the panel opens
 * at once. The panel browses working days and shows an AI summary
 * (lib/client/daily-report + /api/client/daily-report/insight).
 */

const SHOW_FROM_MINUTES = 7 * 60 + 30;
const SEEN_KEY = "cp_daily_report_seen";
const INSIGHT_CACHE_PREFIX = "cp_daily_report_insight:";
const MAX_BACK_WORKING_DAYS = 20;

// ─── Local-day helpers (YYYY-MM-DD in the browser's timezone) ────────────────

const toKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromKey = (k: string) => {
    const [y, m, d] = k.split("-").map(Number);
    return new Date(y, m - 1, d);
};
const shiftKey = (k: string, n: number) => {
    const d = fromKey(k);
    d.setDate(d.getDate() + n);
    return toKey(d);
};
const isWeekendKey = (k: string) => [0, 6].includes(fromKey(k).getDay());
/** Nearest working day strictly before `k` (Monday → Friday). */
function previousWorkingDay(k: string): string {
    let d = shiftKey(k, -1);
    while (isWeekendKey(d)) d = shiftKey(d, -1);
    return d;
}
function nextWorkingDay(k: string): string {
    let d = shiftKey(k, 1);
    while (isWeekendKey(d)) d = shiftKey(d, 1);
    return d;
}
const readStore = (store: Storage | undefined, key: string) => {
    try { return store?.getItem(key) ?? null; } catch { return null; }
};
const writeStore = (store: Storage | undefined, key: string, value: string) => {
    try { store?.setItem(key, value); } catch { /* storage unavailable */ }
};

type Load<T> = { status: "idle" | "loading" | "done" | "error"; data?: T };

export function DailyReportButton() {
    const [available, setAvailable] = useState(false);
    const [isOpen, setIsOpen] = useState(false);
    const [unseen, setUnseen] = useState(false);
    const [today] = useState(() => toKey(new Date()));
    const defaultDay = previousWorkingDay(today);
    const [day, setDay] = useState(defaultDay);
    const [reports, setReports] = useState<Record<string, Load<DailyReport>>>({});
    const [insights, setInsights] = useState<Record<string, Load<DailyInsight>>>({});

    const queryFor = useCallback(
        (d: string) => new URLSearchParams({ day: d, today, tz: String(new Date().getTimezoneOffset()) }).toString(),
        [today]
    );

    const loadReport = useCallback(async (d: string) => {
        setReports((prev) => ({ ...prev, [d]: { status: "loading", data: prev[d]?.data } }));
        try {
            const res = await fetch(`/api/client/daily-report?${queryFor(d)}`, { cache: "no-store" });
            const json = await res.json();
            if (!res.ok || !json.success) throw new Error();
            setReports((prev) => ({ ...prev, [d]: { status: "done", data: json.data } }));
        } catch {
            setReports((prev) => ({ ...prev, [d]: { status: "error" } }));
        }
    }, [queryFor]);

    const loadInsight = useCallback(async (d: string) => {
        const cacheKey = `${INSIGHT_CACHE_PREFIX}${d}:${today}`;
        const cached = readStore(typeof window !== "undefined" ? sessionStorage : undefined, cacheKey);
        if (cached) {
            try {
                setInsights((prev) => ({ ...prev, [d]: { status: "done", data: JSON.parse(cached) } }));
                return;
            } catch { /* corrupted cache: refetch */ }
        }
        setInsights((prev) => ({ ...prev, [d]: { status: "loading" } }));
        try {
            const res = await fetch(`/api/client/daily-report/insight?${queryFor(d)}`, { cache: "no-store" });
            const json = await res.json();
            if (!res.ok || !json.success) throw new Error();
            writeStore(sessionStorage, cacheKey, JSON.stringify(json.data));
            setInsights((prev) => ({ ...prev, [d]: { status: "done", data: json.data } }));
        } catch {
            setInsights((prev) => ({ ...prev, [d]: { status: "error" } }));
        }
    }, [queryFor, today]);

    // Reveal at 7:30 — immediately if already past, otherwise when the clock gets there.
    useEffect(() => {
        const now = new Date();
        const reveal = () => {
            setAvailable(true);
            setUnseen(readStore(localStorage, SEEN_KEY) !== today);
            void loadReport(defaultDay); // prefetch: the panel opens at once and the button can say what happened
        };
        const wait = (SHOW_FROM_MINUTES - (now.getHours() * 60 + now.getMinutes())) * 60_000 - now.getSeconds() * 1000;
        if (wait <= 0) {
            reveal();
            return;
        }
        const t = window.setTimeout(reveal, wait);
        return () => window.clearTimeout(t);
        // Runs once per mount; `today` and `defaultDay` are fixed for the page's life.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const open = () => {
        setIsOpen(true);
        setUnseen(false);
        writeStore(localStorage, SEEN_KEY, today);
        setDay(defaultDay);
        if (!reports[defaultDay] || reports[defaultDay].status === "error") void loadReport(defaultDay);
        if (!insights[defaultDay]) void loadInsight(defaultDay);
    };

    const goTo = (d: string) => {
        setDay(d);
        if (!reports[d]) void loadReport(d);
        if (!insights[d]) void loadInsight(d);
    };

    if (!available) return null;

    const current = reports[day];
    const report = current?.data ?? null;
    const insightState = insights[day];
    const prefetched = reports[defaultDay]?.data;
    const oldestDay = (() => {
        let d = defaultDay;
        for (let i = 0; i < MAX_BACK_WORKING_DAYS; i++) d = previousWorkingDay(d);
        return d;
    })();
    const canGoBack = day > oldestDay;
    const canGoForward = day < defaultDay;
    const dayLabel = fromKey(day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    const isLastDay = day === defaultDay;
    // Monday speaks about Friday, so « hier » only when it is true.
    const reportName = defaultDay === shiftKey(today, -1) ? "Rapport d'hier" : `Rapport de ${fromKey(defaultDay).toLocaleDateString("fr-FR", { weekday: "long" })}`;

    const buttonText = prefetched?.totals.meetings
        ? `${reportName} : ${prefetched.totals.meetings} RDV`
        : prefetched?.totals.calls
            ? `${reportName} : ${prefetched.totals.calls} ${prefetched.totals.calls > 1 ? "appels" : "appel"}`
            : reportName;
    const title = dayLabel.charAt(0).toUpperCase() + dayLabel.slice(1);

    return (
        <>
            <Button variant="secondary" size="sm" onClick={open} leftIcon={<FileBarChart2 className="size-4" aria-hidden />}>
                {buttonText}
                {unseen && <span className="size-2 rounded-full bg-accent" aria-hidden />}
            </Button>

            <Drawer
                isOpen={isOpen}
                onClose={() => setIsOpen(false)}
                title={title}
                description={isLastDay ? "Le dernier jour travaillé par l'équipe" : "Un jour précédent"}
                headerActions={
                    <div className="flex items-center gap-1">
                        <DayButton label="Jour ouvré précédent" disabled={!canGoBack} onClick={() => goTo(previousWorkingDay(day))}><ChevronLeft className="size-4" aria-hidden /></DayButton>
                        <DayButton label="Jour ouvré suivant" disabled={!canGoForward} onClick={() => goTo(nextWorkingDay(day))}><ChevronRight className="size-4" aria-hidden /></DayButton>
                    </div>
                }
                bodyClassName="p-0"
                footer={
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <ButtonLink href="/client/portal/reporting" variant="secondary" size="sm">Voir les rapports</ButtonLink>
                    </div>
                }
            >
                <style>{`
                    @keyframes cpDrIn { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
                    @keyframes cpDrWord { from { opacity: 0; filter: blur(3px) } to { opacity: 1; filter: none } }
                    @keyframes cpDrGrow { from { transform: scaleY(0) } to { transform: scaleY(1) } }
                    @keyframes cpDrShimmer { from { background-position: -200px 0 } to { background-position: 200px 0 } }
                    .cp-dr-shimmer { background: linear-gradient(90deg,var(--ds-surface-3) 0%,var(--ds-line) 50%,var(--ds-surface-3) 100%); background-size: 400px 100%; animation: cpDrShimmer 1.2s linear infinite; }
                    @media (prefers-reduced-motion: reduce) { .cp-dr-anim, .cp-dr-shimmer { animation: none !important; } }
                `}</style>
                {report ? (
                    <div key={day} className={cn("transition-opacity", current?.status === "loading" && "opacity-60")}>
                        <DailyReportPanel report={report} insight={insightState?.data ?? null} insightLoading={insightState?.status === "loading"} />
                    </div>
                ) : current?.status === "error" ? (
                    <EmptyState
                        variant="inline"
                        icon={FileBarChart2}
                        title="Impossible de charger ce rapport"
                        description="Réessayez dans un instant."
                        action={<Button variant="secondary" size="sm" onClick={() => void loadReport(day)}>Réessayer</Button>}
                    />
                ) : (
                    <div className="space-y-3 px-5 py-5" aria-busy="true" aria-label="Chargement du rapport">
                        <div className="h-24 rounded-xl cp-dr-shimmer" />
                        <div className="grid grid-cols-2 gap-2.5">
                            {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-[86px] rounded-xl cp-dr-shimmer" />)}
                        </div>
                        <div className="h-32 rounded-xl cp-dr-shimmer" />
                    </div>
                )}
            </Drawer>
        </>
    );
}

function DayButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={label}
            className={cn("inline-flex size-8 items-center justify-center rounded-lg text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink disabled:pointer-events-none disabled:opacity-35", FOCUS_RING)}
        >
            {children}
        </button>
    );
}
