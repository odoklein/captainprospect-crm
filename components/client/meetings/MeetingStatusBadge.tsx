import { Badge } from "@/components/ui";
import { isFeedbackOwed, meetingStatus, OUTCOME_LABEL, type ClientMeeting } from "@/lib/client-portal/meetings";

/** One word on where a meeting stands: for a past one, the client's own opinion, or that it is missing. */
export function MeetingStatusBadge({ meeting }: { meeting: ClientMeeting }) {
    const status = meetingStatus(meeting);
    if (status === "cancelled") return <Badge>Annulé</Badge>;
    if (status === "absent") return <Badge variant="warning">Contact absent</Badge>;
    if (status === "upcoming") return <Badge variant="primary">{meeting.callbackDate ? "À venir" : "Date à confirmer"}</Badge>;
    if (isFeedbackOwed(meeting)) return <Badge variant="accent">Avis à donner</Badge>;
    const outcome = meeting.meetingFeedback?.outcome ?? "";
    return <Badge variant={outcome === "POSITIVE" ? "success" : outcome === "NEGATIVE" ? "danger" : "default"}>{OUTCOME_LABEL[outcome] ?? "Passé"}</Badge>;
}
