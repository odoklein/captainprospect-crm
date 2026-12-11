"use client";

// ============================================
// RESCHEDULE — the one dialog that moves a RDV or a rappel to a new date.
// Used by Mes RDV (with a note) and by the Rappels board (with quick picks).
// Validation runs on submit: the button stays enabled and says what is missing.
// ============================================

import { useId, useState, type ReactNode } from "react";
import { CalendarClock } from "@/components/icons";
import { Button, DateTimePicker, Modal, ModalFooter, Textarea } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { rescheduleShortcuts, toLocalDatetimeInput } from "../../_lib/formatters";

interface RescheduleMeetingModalProps {
    isOpen: boolean;
    dateValue: string;
    onDateChange: (value: string) => void;
    submitting: boolean;
    onClose: () => void;
    onConfirm: () => void;
    /** Defaults to « Reprogrammer le RDV ». */
    title?: string;
    description?: string;
    /** What is being moved (the prospect, the previous note), shown above the date. */
    context?: ReactNode;
    /** Pass both to offer a note field. */
    note?: string;
    onNoteChange?: (value: string) => void;
    notePlaceholder?: string;
    /** Quick picks (1 h, 2 h, next working day, Monday). */
    showShortcuts?: boolean;
}

export function RescheduleMeetingModal({
    isOpen,
    dateValue,
    onDateChange,
    submitting,
    onClose,
    onConfirm,
    title = "Reprogrammer le RDV",
    description,
    context,
    note,
    onNoteChange,
    notePlaceholder = "Ex : le prospect a demandé à décaler d'une semaine",
    showShortcuts = false,
}: RescheduleMeetingModalProps) {
    const [error, setError] = useState<string | null>(null);
    const shortcutsLabelId = useId();
    const now = new Date();

    const submit = () => {
        if (!dateValue) {
            setError("Choisissez la nouvelle date et l'heure.");
            return;
        }
        if (new Date(dateValue).getTime() < Date.now() - 60_000) {
            setError("La nouvelle date est passée. Choisissez une date à venir.");
            return;
        }
        setError(null);
        onConfirm();
    };

    const close = () => {
        setError(null);
        onClose();
    };

    return (
        <Modal isOpen={isOpen} onClose={close} title={title} description={description} size="sm">
            <div className="space-y-4">
                {context}
                {showShortcuts && (
                    <div role="group" aria-labelledby={shortcutsLabelId}>
                        <p id={shortcutsLabelId} className="mb-2 text-[13px] font-medium text-ink-2">
                            Raccourcis
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {rescheduleShortcuts(now).map((s) => (
                                <button
                                    key={s.label}
                                    type="button"
                                    onClick={() => {
                                        onDateChange(toLocalDatetimeInput(s.date));
                                        setError(null);
                                    }}
                                    className={cn(
                                        "rounded-control border border-transparent bg-surface-2 px-3 py-1.5 text-[13px] font-medium text-ink-2 shadow-edge transition-colors duration-150 hover:bg-surface-3 active:scale-[0.96] motion-reduce:active:scale-100",
                                        FOCUS_RING,
                                    )}
                                >
                                    {s.label}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                <DateTimePicker
                    label="Nouvelle date et heure"
                    required
                    value={dateValue}
                    onChange={(v) => {
                        onDateChange(v);
                        setError(null);
                    }}
                    placeholder="Choisir date et heure"
                    min={toLocalDatetimeInput(now)}
                />
                {onNoteChange && (
                    <Textarea
                        label="Note (facultatif)"
                        value={note ?? ""}
                        onChange={(e) => onNoteChange(e.target.value)}
                        placeholder={notePlaceholder}
                        rows={2}
                        maxLength={500}
                    />
                )}
                {error && (
                    <p role="alert" className="text-[13px] font-medium text-danger-ink">
                        {error}
                    </p>
                )}
            </div>
            <ModalFooter>
                <Button variant="ghost" onClick={close}>
                    Fermer
                </Button>
                <Button onClick={submit} isLoading={submitting} disabled={submitting} className="gap-2">
                    <CalendarClock className="size-4" absoluteStrokeWidth aria-hidden />
                    Enregistrer la nouvelle date
                </Button>
            </ModalFooter>
        </Modal>
    );
}
