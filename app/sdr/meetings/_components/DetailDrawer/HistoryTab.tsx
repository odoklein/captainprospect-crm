import { getMeetingCancellationLabel } from "@/lib/constants/meetingCancellationReasons";
import { getDisplayNote, isCancelledRdv } from "../../_lib/formatters";
import type { Meeting } from "../../_types";

export function HistoryTab({ meeting }: { meeting: Meeting }) {
    const note = getDisplayNote(meeting);
    return (
        <div className="space-y-3 rounded-panel border border-transparent bg-surface p-4 shadow-edge">
            <h3 className="text-[13px] font-semibold text-ink-2">Historique</h3>
            <dl className="space-y-2 text-[14px] text-ink-2">
                <div className="flex gap-1">
                    <dt className="font-semibold">Pris le :</dt>
                    <dd className="tabular-nums">{new Date(meeting.createdAt).toLocaleString("fr-FR")}</dd>
                </div>
                <div className="flex gap-1">
                    <dt className="font-semibold">Statut :</dt>
                    <dd>
                        {isCancelledRdv(meeting) ? "Annulé" : "Pris"}
                        {!isCancelledRdv(meeting) && meeting.confirmationStatus === "CONFIRMED" && ", confirmé par le client"}
                    </dd>
                </div>
                {meeting.cancellationReason && (
                    <div className="flex gap-1">
                        <dt className="font-semibold">Raison de l&apos;annulation :</dt>
                        <dd>{getMeetingCancellationLabel(meeting.cancellationReason)}</dd>
                    </div>
                )}
                {note && (
                    <div>
                        <dt className="font-semibold">Note de prise de RDV :</dt>
                        <dd className="whitespace-pre-wrap break-words italic text-ink-2">&ldquo;{note}&rdquo;</dd>
                    </div>
                )}
            </dl>
        </div>
    );
}
