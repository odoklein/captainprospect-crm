"use client";

import { useId } from "react";
import { CalendarDays } from "@/components/icons";
import type { SdrMeetingsPeriod } from "../_hooks/useSdrMeetingsQuery";

interface SdrMonthPickerProps {
    value: SdrMeetingsPeriod;
    onChange: (period: SdrMeetingsPeriod) => void;
}

/** Current month + the 11 before it, then the full history. */
function monthOptions(now = new Date()): Array<{ value: string; label: string }> {
    const fmt = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });
    return Array.from({ length: 12 }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const label = fmt.format(d);
        return {
            value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
            label: `${label.charAt(0).toUpperCase()}${label.slice(1)}${i === 0 ? " (ce mois-ci)" : ""}`,
        };
    });
}

export function SdrMonthPicker({ value, onChange }: SdrMonthPickerProps) {
    const id = useId();
    return (
        <div className="inline-flex h-10 items-center gap-2 rounded-control border border-transparent bg-surface px-3 text-[14px] text-ink-2 shadow-edge focus-within:ring-2 focus-within:ring-focus focus-within:ring-offset-2 focus-within:ring-offset-surface">
            <CalendarDays className="size-4 text-ink-3" absoluteStrokeWidth aria-hidden />
            <label htmlFor={id} className="text-ink-3">
                RDV pris en
            </label>
            <select
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className="bg-transparent font-medium text-ink outline-none"
            >
                {monthOptions().map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                ))}
                <option value="all">Tout l&apos;historique</option>
            </select>
        </div>
    );
}
