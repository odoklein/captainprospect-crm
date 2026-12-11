import { useId, useState } from "react";
import { XCircle } from "@/components/icons";
import { Button, Modal, ModalFooter, Textarea } from "@/components/ui";
import { FIELD_BASE, FIELD_ERROR } from "@/components/ui/recipes";
import { MEETING_CANCELLATION_REASONS } from "@/lib/constants/meetingCancellationReasons";
import { cn } from "@/lib/utils";

interface CancelMeetingModalProps {
    isOpen: boolean;
    reason: string;
    onReasonChange: (value: string) => void;
    note: string;
    onNoteChange: (value: string) => void;
    submitting: boolean;
    onClose: () => void;
    onConfirm: () => void;
}

export function CancelMeetingModal({ isOpen, reason, onReasonChange, note, onNoteChange, submitting, onClose, onConfirm }: CancelMeetingModalProps) {
    const id = useId();
    const [error, setError] = useState<string | null>(null);

    const submit = () => {
        if (!reason.trim()) {
            setError("Choisissez la raison de l'annulation.");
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
        <Modal isOpen={isOpen} onClose={close} title="Annuler le RDV" size="sm">
            <div className="space-y-4">
                <p className="text-[14px] text-ink-2">
                    Le RDV passe en « Annulé » et le contact redevient disponible dans la file de prospection.
                </p>
                <div>
                    <label htmlFor={`${id}-reason`} className="mb-1.5 block text-[13px] font-medium text-ink-2">
                        Raison de l&apos;annulation
                        <span className="ml-0.5 text-accent" aria-hidden>*</span>
                    </label>
                    <select
                        id={`${id}-reason`}
                        value={reason}
                        onChange={(e) => {
                            onReasonChange(e.target.value);
                            setError(null);
                        }}
                        required
                        aria-invalid={!!error || undefined}
                        aria-describedby={error ? `${id}-error` : undefined}
                        className={cn(FIELD_BASE, "h-10 px-3 text-[14px]", error && FIELD_ERROR)}
                    >
                        <option value="">Choisir une raison</option>
                        {MEETING_CANCELLATION_REASONS.map((r) => (
                            <option key={r.code} value={r.code}>{r.label}</option>
                        ))}
                    </select>
                    {error && (
                        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[12px] font-medium text-danger-ink">
                            {error}
                        </p>
                    )}
                </div>
                <Textarea
                    label="Note (facultatif)"
                    value={note}
                    onChange={(e) => onNoteChange(e.target.value)}
                    placeholder="Ce que le prospect a dit"
                    rows={2}
                    maxLength={500}
                />
            </div>
            <ModalFooter>
                <Button variant="ghost" onClick={close}>
                    Garder le RDV
                </Button>
                <Button variant="danger" onClick={submit} isLoading={submitting} disabled={submitting} className="gap-2">
                    <XCircle className="size-4" absoluteStrokeWidth aria-hidden />
                    Annuler le RDV
                </Button>
            </ModalFooter>
        </Modal>
    );
}
