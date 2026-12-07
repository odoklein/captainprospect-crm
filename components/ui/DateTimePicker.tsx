"use client";

import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { BoardDatePicker } from "./BoardDatePicker";
import { FIELD_BASE } from "./recipes";

export interface DateTimePickerProps {
    /** Value in datetime-local format: YYYY-MM-DDTHH:mm */
    value?: string;
    onChange: (value: string) => void;
    label?: ReactNode;
    placeholder?: string;
    disabled?: boolean;
    required?: boolean;
    /** When true, any past date can be chosen (e.g. historique / import). Ignored if `min` is set. */
    allowPastDates?: boolean;
    /** Min datetime (no dates/times before this). Defaults to now unless `allowPastDates` is true. */
    min?: string;
    max?: string;
    /** "sm" is a 32 px field for dense rows. */
    size?: "md" | "sm";
    /** Id of the field, for an outside `<label htmlFor>`. */
    id?: string;
    className?: string;
    /** Optional extra class for the trigger button (e.g. border-amber-200 for rappel) */
    triggerClassName?: string;
}

/** Date and time field (RDV, rappels) on the BoardUI scheduler. */
export function DateTimePicker({ label, allowPastDates = false, size = "md", id, className, triggerClassName, ...rest }: DateTimePickerProps) {
    const autoId = useId();
    return (
        <div className={className}>
            {label && (
                <label htmlFor={id ?? autoId} className="mb-1.5 block text-[13px] font-medium text-ink-2">
                    {label}
                </label>
            )}
            <BoardDatePicker
                mode="datetime"
                fromNow={!allowPastDates}
                id={id ?? autoId}
                className={cn(FIELD_BASE, size === "sm" ? "h-8 px-2.5 text-[13px]" : "h-10 px-3 text-sm", triggerClassName)}
                {...rest}
            />
        </div>
    );
}

export default DateTimePicker;
