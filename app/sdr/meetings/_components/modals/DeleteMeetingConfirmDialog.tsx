import { ConfirmModal } from "@/components/ui";

interface DeleteMeetingConfirmDialogProps {
    isOpen: boolean;
    isLoading: boolean;
    /** Who the RDV is with, to say what will go. */
    label?: string;
    onClose: () => void;
    onConfirm: () => void;
}

export function DeleteMeetingConfirmDialog({ isOpen, isLoading, label, onClose, onConfirm }: DeleteMeetingConfirmDialogProps) {
    return (
        <ConfirmModal
            isOpen={isOpen}
            onClose={onClose}
            onConfirm={onConfirm}
            title="Supprimer ce RDV ?"
            message={`Le RDV${label ? ` avec ${label}` : ""} sera supprimé pour de bon, avec sa note. Cela ne peut pas être annulé. Pour un RDV qui n'aura pas lieu, préférez « Annuler le RDV » : il reste dans l'historique.`}
            confirmText="Supprimer le RDV"
            cancelText="Garder le RDV"
            variant="danger"
            isLoading={isLoading}
        />
    );
}
