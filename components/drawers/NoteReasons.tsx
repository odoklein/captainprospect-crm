"use client";

// One-tap reasons above the note: they write the words in it, so the reason is
// saved and read like any note. A second tap takes it out.

import { Check, Plus } from "@/components/icons";
import { cn } from "@/lib/utils";

const parts = (note: string) => note.split(",").map((p) => p.trim()).filter(Boolean);

export function toggleReason(note: string, reason: string): string {
    const list = parts(note);
    if (list.includes(reason)) return list.filter((p) => p !== reason).join(", ");
    // Reasons come first, what was typed stays as it is after them.
    return note.trim() ? `${reason}, ${note.trim()}` : reason;
}

export function NoteReasons({ reasons, note, onChange }: { reasons: readonly string[]; note: string; onChange: (note: string) => void }) {
    if (reasons.length === 0) return null;
    const chosen = parts(note);
    return (
        <div role="group" aria-label="Raisons fréquentes" className="mb-2 flex flex-wrap gap-1.5">
            {reasons.map((r) => {
                const on = chosen.includes(r);
                const Icon = on ? Check : Plus;
                return (
                    <button
                        key={r}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onChange(toggleReason(note, r))}
                        className={cn(
                            "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[13px] font-medium",
                            "transition-[transform,background-color,color,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2",
                            on ? "border-ink bg-ink text-surface" : "border-transparent bg-surface text-ink-2 shadow-edge hover:bg-surface-2 hover:text-ink",
                        )}
                    >
                        <Icon size={12} strokeWidth={2.5} absoluteStrokeWidth aria-hidden />
                        {r}
                    </button>
                );
            })}
        </div>
    );
}
