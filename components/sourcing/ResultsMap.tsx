"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "@/components/icons";
import { EYEBROW, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { DEPT_NAME } from "@/lib/sourcing/france";

// ============================================
// Map view of the results: départements shaded by how many companies were
// found there; a click filters the table on that département. Outlines
// come from the mission brief map (lazy chunk).
// ============================================

type Geo = typeof import("@/components/onboarding/mission-studio/france-map-data");

const LEVELS = ["fill-surface-3", "fill-primary-100", "fill-primary-200", "fill-primary-400", "fill-primary-600", "fill-primary-800"];

export function ResultsMap({
    counts,
    picked,
    onToggle,
}: {
    counts: Record<string, number>;
    picked: string[];
    onToggle: (code: string) => void;
}) {
    const [geo, setGeo] = useState<Geo | null>(null);
    const [hover, setHover] = useState<string | null>(null);
    useEffect(() => {
        let alive = true;
        import("@/components/onboarding/mission-studio/france-map-data").then((g) => alive && setGeo(g));
        return () => {
            alive = false;
        };
    }, []);

    const max = Math.max(1, ...Object.values(counts));
    const level = (code: string) => {
        const n = counts[code] ?? 0;
        return n <= 0 ? 0 : 1 + Math.min(4, Math.floor((4 * Math.log1p(n)) / Math.log1p(max)));
    };
    const ranked = useMemo(() => Object.entries(counts).sort((a, b) => b[1] - a[1]), [counts]);
    const total = ranked.reduce((n, [, v]) => n + v, 0);
    const pickedSet = new Set(picked);

    const shape = (s: { code: string; name: string; d: string }) => {
        const n = counts[s.code] ?? 0;
        const on = pickedSet.has(s.code);
        return (
            <path
                key={s.code}
                d={s.d}
                role="button"
                tabIndex={n > 0 ? 0 : -1}
                aria-pressed={on}
                aria-label={`${s.name} (${s.code}), ${n} société${n > 1 ? "s" : ""}`}
                onClick={() => n > 0 && onToggle(s.code)}
                onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && n > 0) {
                        e.preventDefault();
                        onToggle(s.code);
                    }
                }}
                onPointerEnter={() => setHover(s.code)}
                onPointerLeave={() => setHover((h) => (h === s.code ? null : h))}
                className={cn(
                    "stroke-surface outline-none transition-[fill] duration-150 [stroke-width:1.3] focus-visible:[stroke-width:3] focus-visible:stroke-ink",
                    on ? "fill-accent" : LEVELS[level(s.code)],
                    n > 0 ? "cursor-pointer hover:fill-accent/70" : "cursor-default",
                )}
            />
        );
    };

    return (
        <div className="grid gap-6 rounded-card border border-line bg-surface p-6 shadow-card lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="relative mx-auto w-full max-w-[640px]">
                {!geo ? (
                    <div className="flex aspect-[1000/1102] items-center justify-center rounded-panel bg-surface-2 text-sm text-ink-3">
                        <Loader2 className="mr-2 size-4 animate-spin" /> Chargement de la carte
                    </div>
                ) : (
                    <svg viewBox={`0 0 ${geo.MAP_VIEWBOX.w} ${geo.MAP_VIEWBOX.h}`} className="block h-auto w-full" role="group" aria-label="Sociétés trouvées par département">
                        <g>{geo.MAINLAND.map(shape)}</g>
                        <g>
                            <rect x={geo.PARIS_INSET.box.x} y={geo.PARIS_INSET.box.y} width={geo.PARIS_INSET.box.w} height={geo.PARIS_INSET.box.h} rx={12} className="fill-surface-2 stroke-line" />
                            {geo.PARIS_INSET.shapes.map(shape)}
                        </g>
                        {geo.OVERSEAS.map((s) => (
                            <g key={s.code}>
                                <rect x={s.box.x} y={s.box.y} width={s.box.w} height={s.box.h} rx={10} className="fill-surface-2 stroke-line" />
                                {shape(s)}
                            </g>
                        ))}
                    </svg>
                )}
                {hover && (
                    <div className="pointer-events-none absolute left-3 top-3 rounded-control bg-inverse px-3 py-2 text-xs text-inverse-ink shadow-overlay">
                        <span className="font-semibold">
                            {DEPT_NAME[hover] ?? hover} ({hover})
                        </span>
                        <span className="ml-2 tabular-nums text-inverse-ink-2">{(counts[hover] ?? 0).toLocaleString("fr-FR")} sociétés</span>
                    </div>
                )}
            </div>
            <div className="min-w-0">
                <p className={EYEBROW}>Où sont les sociétés</p>
                <p className="mt-1 text-xs text-ink-3">Cliquez un département pour filtrer le tableau. Les sociétés sans code postal ne sont pas sur la carte.</p>
                <ol className="mt-4 space-y-1">
                    {ranked.slice(0, 14).map(([code, n]) => (
                        <li key={code}>
                            <button
                                type="button"
                                onClick={() => onToggle(code)}
                                aria-pressed={pickedSet.has(code)}
                                className={cn("w-full rounded-control px-2 py-1.5 text-left transition-colors", pickedSet.has(code) ? "bg-accent-soft" : "hover:bg-surface-2", FOCUS_RING)}
                            >
                                <span className="flex items-baseline justify-between gap-2 text-sm">
                                    <span className="truncate text-ink-2">
                                        {DEPT_NAME[code] ?? code} <span className="text-ink-4">({code})</span>
                                    </span>
                                    <span className="shrink-0 font-semibold tabular-nums text-ink">{n.toLocaleString("fr-FR")}</span>
                                </span>
                                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-3">
                                    <span className="block h-full rounded-full bg-primary-500" style={{ width: `${Math.max(3, (n / max) * 100)}%` }} />
                                </span>
                            </button>
                        </li>
                    ))}
                </ol>
                {ranked.length > 14 && <p className="mt-2 px-2 text-xs text-ink-4">Et {ranked.length - 14} autres départements</p>}
                <p className="mt-4 border-t border-line pt-3 text-xs text-ink-3 tabular-nums">{total.toLocaleString("fr-FR")} sociétés placées sur la carte</p>
            </div>
        </div>
    );
}
