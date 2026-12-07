"use client";

/**
 * BoardUI dashboard primitives, adapted to the CRM's tokens.
 *
 * Source: BoardUI stat cards, chips, chart cards and segmented control
 * (MIT, (c) 2026 Mertcan Dundar Esmergul, https://github.com/BoardUI/boardui).
 * Kept: the geometry (16 px cards, 10 px inner tiles, 6 px icon tiles), the
 * label-over-figure hierarchy, the lime / rose / neutral delta chips and the
 * count-up headline. Changed: icons are Kubai (components/icons), surfaces are
 * white cards on the CRM canvas, copy and number formats are French.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

/** A white card on the canvas: radius 16, hairline edge, the softest shadow. */
export const BOARD_CARD = "rounded-2xl border border-black/[0.06] bg-surface shadow-[0_1px_1px_0_rgb(0_0_0/0.05)]";
/** Hover for a card that is a link: depth, never a moving border. */
export const BOARD_CARD_HOVER = "transition-[box-shadow,border-color] duration-200 hover:border-black/[0.1] hover:shadow-[0_4px_16px_-6px_rgb(0_0_0/0.12)]";
/** An inner tile inside a card (BoardUI "background/secondary"). */
export const BOARD_TILE = "rounded-[10px] bg-[#f7f7f7]";
/** Card label: 14/20 medium, secondary ink. */
export const BOARD_LABEL = "text-[14px] font-medium leading-5 text-[#737373]";
/** Headline figure (BoardUI "Title 1 / Medium"). */
export const BOARD_VALUE = "text-[28px] font-medium leading-9 tracking-[-0.02em] text-[#0a0a0a] tabular-nums";

export type ChipTone = "lime" | "rose" | "neutral" | "amber" | "blue";

const CHIP: Record<ChipTone, string> = {
    lime: "bg-lime-200 text-lime-800",
    rose: "bg-rose-200 text-rose-800",
    neutral: "bg-[#ebebeb] text-[#737373]",
    amber: "bg-amber-100 text-amber-900",
    blue: "bg-blue-100 text-blue-800",
};

/** BoardUI "bold" chip: a 20 px pill for statuses and percentage deltas. */
export function Chip({ tone = "neutral", children, className, title }: { tone?: ChipTone; children: ReactNode; className?: string; title?: string }) {
    return (
        <span
            title={title}
            className={cn("inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold leading-4 tabular-nums", CHIP[tone], className)}
        >
            {children}
        </span>
    );
}

/**
 * Signed change as a chip. `null` reads "—" instead of a fake 0.
 * `invert` when down is the good direction (no-shows, refunds).
 */
export function DeltaChip({
    value,
    unit = "%",
    invert,
    label,
    className,
}: {
    value: number | null | undefined;
    unit?: "%" | "pt";
    invert?: boolean;
    /** Plain caption after the chip ("vs mois dernier"). */
    label?: ReactNode;
    className?: string;
}) {
    const caption = label ? <span className="text-[12px] font-medium text-[#a3a3a3]">{label}</span> : null;
    if (value === null || value === undefined || Number.isNaN(value)) {
        return (
            <span className={cn("inline-flex items-center gap-1.5", className)}>
                <Chip tone="neutral">—</Chip>
                {caption}
            </span>
        );
    }
    const flat = Math.abs(value) < 0.05;
    const good = invert ? value < 0 : value > 0;
    const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
    const n = Math.abs(value).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
    return (
        <span className={cn("inline-flex items-center gap-1.5", className)}>
            <Chip tone={flat ? "neutral" : good ? "lime" : "rose"}>
                <Icon className="size-3" strokeWidth={2.25} absoluteStrokeWidth aria-hidden />
                {flat ? "0" : `${value > 0 ? "+" : "−"}${n}`}
                {unit === "pt" ? " pt" : " %"}
            </Chip>
            {caption}
        </span>
    );
}

/** 32 px icon tile of a stat card (BoardUI: icon on a light tile, p 6, radius 6). */
export function IconTile({ icon: Icon, tone, className }: { icon: LucideIcon; tone?: "blue" | "lime" | "amber" | "rose" | "violet"; className?: string }) {
    const toneCls = tone
        ? {
              blue: "bg-gradient-to-b from-blue-500 to-blue-600 text-white",
              lime: "bg-gradient-to-b from-emerald-500 to-emerald-600 text-white",
              amber: "bg-gradient-to-b from-orange-400 to-orange-500 text-white",
              rose: "bg-gradient-to-b from-pink-500 to-pink-600 text-white",
              violet: "bg-gradient-to-b from-violet-500 to-violet-600 text-white",
          }[tone]
        : "bg-[#f7f7f7] text-[#0a0a0a]";
    return (
        <span className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-lg", toneCls, className)}>
            <Icon size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
        </span>
    );
}

/** Eases a number to its new value (BoardUI useCountUp). Respects reduced motion. */
export function useCountUp(target: number, duration = 320): number {
    const [display, setDisplay] = useState(target);
    const from = useRef(target);
    useEffect(() => {
        const start = from.current;
        if (start === target) return;
        if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
            from.current = target;
            setDisplay(target);
            return;
        }
        let frame = 0;
        const t0 = performance.now();
        const tick = (now: number) => {
            const p = Math.min(1, (now - t0) / duration);
            const eased = 1 - Math.pow(1 - p, 3);
            const v = start + (target - start) * eased;
            setDisplay(v);
            if (p < 1) frame = requestAnimationFrame(tick);
            else from.current = target;
        };
        frame = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(frame);
            from.current = target;
        };
    }, [target, duration]);
    return display;
}

/** Relative change in %, null when there is no base to compare with. */
export function percentChange(current: number, previous: number): number | null {
    if (!previous) return current ? null : 0;
    return ((current - previous) / previous) * 100;
}
