"use client";

import type { CSSProperties } from "react";
import { BoardDatePicker } from "./BoardDatePicker";

export interface DateInputProps {
    type?: "date" | "datetime-local";
    value?: string;
    /** Called like an input's onChange, once a date is chosen: read `e.target.value`. */
    onChange?: (e: { target: { value: string } }) => void;
    min?: string | number;
    max?: string | number;
    required?: boolean;
    disabled?: boolean;
    placeholder?: string;
    id?: string;
    name?: string;
    title?: string;
    /** When the field already shows its own icon. */
    hideIcon?: boolean;
    className?: string;
    style?: CSSProperties;
    "aria-label"?: string;
    "aria-invalid"?: boolean | "true" | "false" | "grammar" | "spelling";
    "aria-describedby"?: string;
}

/**
 * Takes the place of `<input type="date">` with the same props, so a field keeps
 * its own size and look and only its calendar becomes the BoardUI one.
 */
export function DateInput({
    type = "date", onChange, min, max, className, "aria-label": ariaLabel, "aria-invalid": invalid, "aria-describedby": describedBy, ...rest
}: DateInputProps) {
    return (
        <BoardDatePicker
            mode={type === "date" ? "date" : "datetime"}
            min={min?.toString()}
            max={max?.toString()}
            onChange={(value) => onChange?.({ target: { value } })}
            invalid={invalid === true || invalid === "true"}
            ariaLabel={ariaLabel}
            ariaDescribedBy={describedBy}
            placeholder={type === "date" ? "jj/mm/aaaa" : undefined}
            className={className}
            {...rest}
        />
    );
}

export default DateInput;
