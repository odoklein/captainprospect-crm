import { Ban, MessageSquareQuote, PauseCircle, RotateCcw } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { MeetingFeedbackData } from "../_types";

/**
 * What the client or the commercial said about the RDV, shown to the team.
 *
 * The verdict alone ("Négatif", "Absent") tells an SDR nothing actionable:
 * the reason is the whole point, and it used to live only in the manager's
 * back-office. This block carries both, and never truncates the comment.
 */

const OUTCOME_TONE: Record<MeetingFeedbackData["outcome"], { label: string; wrap: string; chip: string; quote: string }> = {
    POSITIVE: {
        label: "Retour positif",
        wrap: "bg-success-soft/60",
        chip: "bg-success-soft text-success-ink border-success-line",
        quote: "border-success-line",
    },
    NEUTRAL: {
        label: "Retour neutre",
        wrap: "bg-surface-2",
        chip: "bg-surface-3 text-ink-2 border-line",
        quote: "border-line-strong",
    },
    NEGATIVE: {
        label: "Retour négatif",
        wrap: "bg-warning-soft/60",
        chip: "bg-warning-soft text-warning-ink border-warning-line",
        quote: "border-warning-line",
    },
    NO_SHOW: {
        label: "Contact absent",
        wrap: "bg-danger-soft/60",
        chip: "bg-danger-soft text-danger-ink border-danger-line",
        quote: "border-danger-line",
    },
};

const RECONTACT_LABEL: Record<MeetingFeedbackData["recontactRequested"], string | null> = {
    YES: "À recontacter",
    MAYBE: "Recontact possible",
    NO: "Ne pas recontacter",
};

interface MeetingFeedbackPanelProps {
    feedback: MeetingFeedbackData;
    className?: string;
}

export function MeetingFeedbackPanel({ feedback, className }: MeetingFeedbackPanelProps) {
    const tone = OUTCOME_TONE[feedback.outcome];
    const recontact = RECONTACT_LABEL[feedback.recontactRequested];
    const reportedAt = feedback.createdAt
        ? new Date(feedback.createdAt).toLocaleDateString("fr-FR", {
            day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
        })
        : null;

    return (
        <div className={cn("rounded-panel border border-transparent p-4 shadow-edge", tone.wrap, className)}>
            <div className="flex flex-wrap items-center gap-2">
                <MessageSquareQuote className="size-4 shrink-0 text-ink-3" absoluteStrokeWidth aria-hidden />
                <h3 className="text-[14px] font-semibold text-ink">
                    Retour sur le RDV
                </h3>
                <span className={cn("rounded-full border px-2.5 py-0.5 text-[12px] font-semibold", tone.chip)}>
                    {tone.label}
                </span>
                {recontact && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[12px] font-semibold text-ink-2">
                        <RotateCcw className="size-3" absoluteStrokeWidth aria-hidden /> {recontact}
                    </span>
                )}
                {feedback.outOfScopeAt ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[12px] font-semibold text-ink-2">
                        <Ban className="size-3" absoluteStrokeWidth aria-hidden /> Hors scope, ne pas rappeler
                    </span>
                ) : feedback.standByAt && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[12px] font-semibold text-ink-2">
                        <PauseCircle className="size-3" absoluteStrokeWidth aria-hidden /> En stand by
                    </span>
                )}
            </div>

            {feedback.clientNote ? (
                <p className={cn("mt-3 whitespace-pre-wrap break-words border-l-2 pl-3 text-[14px] italic leading-relaxed text-ink-2", tone.quote)}>
                    &ldquo;{feedback.clientNote}&rdquo;
                </p>
            ) : (
                <p className="mt-3 text-[14px] text-ink-3">
                    Aucun commentaire n&apos;a été laissé avec ce retour.
                </p>
            )}

            {feedback.outOfScopeAt && feedback.outOfScopeReason && (
                <p className="mt-2 text-[12px] text-ink-3">
                    Hors scope : {feedback.outOfScopeReason}
                </p>
            )}
            {feedback.standByReason && (
                <p className="mt-2 text-[12px] text-ink-3">
                    Stand by : {feedback.standByReason}
                </p>
            )}
            {reportedAt && (
                <p className="mt-2 text-[12px] text-ink-3">Retour enregistré le {reportedAt}</p>
            )}
        </div>
    );
}
