import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { FOCUS_RING, type Tone } from "./recipes";
import { BOARD_CARD, BOARD_CARD_HOVER, BOARD_LABEL, BOARD_VALUE, DeltaChip, IconTile } from "./board";

interface KpiCardProps {
    label: string;
    value: ReactNode;
    /** "/ 40" after the value. */
    target?: ReactNode;
    /** Signed change; null shows "—" instead of a fake 0. */
    delta?: number | null;
    deltaUnit?: "%" | "pt";
    /** "vs mois dernier". */
    deltaLabel?: string;
    /** Set when going down is the good direction (no-shows, churn). */
    invertDelta?: boolean;
    hint?: ReactNode;
    icon?: LucideIcon;
    tone?: Tone;
    /** Right-hand visual: ring, sparkline… */
    visual?: ReactNode;
    href?: string;
    loading?: boolean;
    className?: string;
}

export function Delta({ value, unit = "%", label, invert, onInverse }: { value: number | null; unit?: "%" | "pt"; label?: string; invert?: boolean; onInverse?: boolean }) {
    // On the brand surface the chip would clash: keep the plain inline reading there.
    if (onInverse) {
        if (value === null || Number.isNaN(value)) {
            return (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-inverse-ink-3">
                    <Minus className="size-3" aria-hidden />—
                </span>
            );
        }
        const flat = value === 0;
        const good = invert ? value < 0 : value > 0;
        const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
        const n = Math.abs(value).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
        return (
            <span className={cn("inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums", flat ? "text-inverse-ink-2" : good ? "text-success-line" : "text-danger-line")}>
                <Icon className="size-3.5" aria-hidden />
                {flat ? "0" : `${value > 0 ? "+" : "−"}${n}`}
                {unit === "pt" ? " pt" : " %"}
                {label && <span className="ml-1 font-medium text-inverse-ink-3">{label}</span>}
            </span>
        );
    }
    return <DeltaChip value={value} unit={unit} invert={invert} label={label} />;
}

/**
 * Headline figure of a dashboard row, as a BoardUI stat card: icon tile, label
 * over the figure, the delta as a lime / rose chip beside it, one line of context.
 */
export function KpiCard({
    label,
    value,
    target,
    delta,
    deltaUnit,
    deltaLabel,
    invertDelta,
    hint,
    icon: Icon,
    visual,
    href,
    loading,
    className,
}: KpiCardProps) {
    const body = (
        <>
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
                {Icon && <IconTile icon={Icon} />}
                <div className="min-w-0">
                    <span className={cn(BOARD_LABEL, "block truncate")}>{label}</span>
                    {loading ? (
                        <div className="mt-1.5 h-8 w-24 rounded-lg bg-[#f2f2f2] motion-safe:animate-pulse" />
                    ) : (
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className={BOARD_VALUE}>{value}</span>
                            {target !== undefined && <span className="text-[14px] font-medium text-[#a3a3a3]">/ {target}</span>}
                            {delta !== undefined && <DeltaChip value={delta} unit={deltaUnit} invert={invertDelta} />}
                        </div>
                    )}
                    {(deltaLabel || hint) && (
                        <p className="mt-1 truncate text-[12px] font-medium leading-4 text-[#a3a3a3]">
                            {[deltaLabel, hint].filter(Boolean).map((part, i) => (
                                <span key={i}>{i > 0 && " · "}{part}</span>
                            ))}
                        </p>
                    )}
                </div>
            </div>
            {visual && <div className="shrink-0 self-center">{visual}</div>}
        </>
    );

    const cls = cn(BOARD_CARD, "flex min-w-0 gap-4 p-4", className);
    return href ? (
        <Link href={href} className={cn(cls, BOARD_CARD_HOVER, FOCUS_RING)}>
            {body}
        </Link>
    ) : (
        <div className={cls}>{body}</div>
    );
}

export default KpiCard;
