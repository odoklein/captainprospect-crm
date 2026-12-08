"use client";

import { forwardRef, useId, type ReactNode, type SelectHTMLAttributes } from "react";
import { ChevronDown } from "@/components/icons";
import { FieldMessage } from "@/components/ui";
import { cn } from "@/lib/utils";

/** 16px on phones (no zoom on focus), 13px from tablet up. */
export const FIELD_TEXT = "text-base sm:text-[13px]";
export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1";

interface ChoiceProps extends SelectHTMLAttributes<HTMLSelectElement> {
    label: string;
    /** The label is read by screen readers only (the row already shows it). */
    hideLabel?: boolean;
    error?: string;
    hint?: ReactNode;
    /** Nothing chosen yet. */
    muted?: boolean;
}

/** The platform's select: type to find, full-screen picker on phones, announced by every screen reader. */
export const Choice = forwardRef<HTMLSelectElement, ChoiceProps>(({ label, hideLabel, error, hint, muted, className, id: given, children, ...props }, ref) => {
    const auto = useId();
    const id = given ?? auto;
    return (
        <div className={cn("min-w-0", className)}>
            <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1.5 block text-[13px] font-medium text-ink-2"}>
                {label}
            </label>
            <div className="relative">
                <select
                    ref={ref}
                    id={id}
                    aria-invalid={Boolean(error) || undefined}
                    aria-describedby={error || hint ? `${id}-msg` : undefined}
                    className={cn(
                        "h-10 w-full cursor-pointer appearance-none truncate rounded-control border bg-surface pl-3 pr-8 font-medium shadow-2xs transition-[border-color,box-shadow] duration-150 sm:h-9",
                        FIELD_TEXT,
                        "focus:border-primary-400 focus:outline-none focus:ring-4 focus:ring-primary-500/12 disabled:cursor-not-allowed disabled:opacity-50",
                        error ? "border-danger" : "border-line hover:border-line-strong",
                        muted ? "text-ink-3!" : "text-ink",
                    )}
                    {...props}
                >
                    {children}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            </div>
            <FieldMessage id={`${id}-msg`} error={error} hint={hint} />
        </div>
    );
});
Choice.displayName = "Choice";

/** One choice among a few, each with its consequence. Native radios: arrows, names and state for free. */
export function ChoiceRow({ name, checked, onSelect, title, body, aside }: { name: string; checked: boolean; onSelect: () => void; title: ReactNode; body?: ReactNode; aside?: ReactNode }) {
    return (
        <label
            className={cn(
                "flex cursor-pointer items-start gap-3 rounded-[10px] px-3 py-2.5 transition-colors duration-150",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus",
                checked ? "bg-surface shadow-[0_1px_2px_0_rgb(0_0_0/0.08)]" : "hover:bg-surface/60",
            )}
        >
            <input
                type="radio"
                name={name}
                checked={checked}
                onChange={onSelect}
                className="mt-0.5 size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-line-strong bg-surface outline-none transition-[border-width,border-color] duration-150 checked:border-[5px] checked:border-primary"
            />
            <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-ink">{title}</span>
                {body && <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-3">{body}</span>}
            </span>
            {aside && <span className="shrink-0 text-[12px] font-medium tabular-nums text-ink-2">{aside}</span>}
        </label>
    );
}

/** A block of the side panel. */
export function PanelSection({ title, children, aside, className }: { title: string; children: ReactNode; aside?: ReactNode; className?: string }) {
    return (
        <section className={cn("border-b border-line-subtle px-4 py-4 last:border-b-0 sm:px-5", className)}>
            <div className="mb-3 flex min-h-5 items-center justify-between gap-3">
                <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
                {aside}
            </div>
            {children}
        </section>
    );
}

/** Text that acts. 40px high for the finger, quiet for the eye. */
export const TEXT_ACTION = cn(
    "relative inline-flex items-center gap-1.5 rounded-md text-[12.5px] font-medium text-link underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-2.5 hover:underline",
    FOCUS,
);
