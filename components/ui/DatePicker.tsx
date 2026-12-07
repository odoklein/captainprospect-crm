"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import { BoardDatePicker } from "./BoardDatePicker";
import { FIELD_BASE, FIELD_ERROR } from "./recipes";

interface DatePickerProps {
    value?: string; // ISO date string
    onChange: (value: string) => void;
    label?: string;
    placeholder?: string;
    error?: string;
    disabled?: boolean;
    minDate?: string;
    maxDate?: string;
    className?: string;
}

/** Date field with a label, on the BoardUI date picker. */
export function DatePicker({ value, onChange, label, placeholder = "Choisir une date", error, disabled, minDate, maxDate, className }: DatePickerProps) {
    const id = useId();
    return (
        <div className={className}>
            {label && (
                <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-ink-2">
                    {label}
                </label>
            )}
            <BoardDatePicker
                mode="date"
                id={id}
                value={value}
                onChange={onChange}
                placeholder={placeholder}
                disabled={disabled}
                min={minDate}
                max={maxDate}
                invalid={!!error}
                className={cn(FIELD_BASE, "h-10 px-3 text-sm", error && FIELD_ERROR)}
            />
            {error && <p className="mt-1 text-[13px] text-danger">{error}</p>}
        </div>
    );
}

export default DatePicker;
