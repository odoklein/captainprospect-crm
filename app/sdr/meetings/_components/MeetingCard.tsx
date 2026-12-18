import {
    Ban,
    CalendarClock,
    Check,
    Circle,
    Eye,
    Linkedin,
    Mail,
    MapPin,
    MessageSquareQuote,
    PauseCircle,
    Phone,
    Video,
    XCircle,
} from "@/components/icons";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import {
    getAvatarColor,
    getDisplayNote,
    getInitials,
    getMeetingDisplayDate,
    getRdvStatus,
    formatCardMonth,
    formatCardTime,
    isAbsentToCallBack,
    isCancelledRdv,
    isOpenNoShow,
    isSetAsideNoShow,
} from "../_lib/formatters";
import { ABSENCE_STATE_LABELS } from "../_lib/absence";
import { StatusBadge } from "./StatusBadge";
import { SdrSasChip, useSdrSasOutcome } from "@/components/sas/SdrSasOutcome";
import type { Meeting } from "../_types";

interface MeetingCardProps {
    meeting: Meeting;
    /** Handlers are optional: without them the card is read-only (manager view). */
    onOpen?: (meeting: Meeting) => void;
    onReschedule?: (meeting: Meeting) => void;
    onCancel?: (meeting: Meeting) => void;
    onContextMenu?: (event: React.MouseEvent, meeting: Meeting) => void;
}

const CHIP = "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium";
const LINK_CHIP = cn(
    "inline-flex items-center gap-1 rounded-control px-1.5 py-0.5 text-[12px] text-primary-700 bg-primary-50 hover:bg-primary-100 transition-colors duration-150",
    FOCUS_RING,
);
const ACTION_BUTTON = cn(
    "inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-control border border-transparent px-2 text-[13px] font-medium shadow-edge transition-[background-color,color,transform] duration-150 active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100",
    FOCUS_RING,
);

function contactName(m: Meeting): string {
    return [m.contact.firstName, m.contact.lastName].filter(Boolean).join(" ");
}

export function MeetingCard({ meeting, onOpen, onReschedule, onCancel, onContextMenu }: MeetingCardProps) {
    const d = getMeetingDisplayDate(meeting);
    const status = getRdvStatus(meeting);
    // Proof instance: the sas decides, not the client; its chip replaces the confirmation ones.
    const { sasRequired } = useSdrSasOutcome(meeting.id);
    const feedback = meeting.meetingFeedback;
    const openNoShow = isOpenNoShow(meeting);
    const toCallBack = isAbsentToCallBack(meeting);
    const cancelled = isCancelledRdv(meeting);
    const displayNote = getDisplayNote(meeting);
    const name = contactName(meeting);

    // An absence a manager set aside is not the SDR's to work: one quiet line,
    // so it stops pushing the real RDV and the absences to call back off screen.
    if (isSetAsideNoShow(meeting) && feedback) {
        const outOfScope = !!feedback.outOfScopeAt;
        const reason = outOfScope ? feedback.outOfScopeReason : feedback.standByReason;
        const label = (
            <>
                {outOfScope ? (
                    <Ban className="size-4 shrink-0 text-ink-3" absoluteStrokeWidth aria-hidden />
                ) : (
                    <PauseCircle className="size-4 shrink-0 text-ink-3" absoluteStrokeWidth aria-hidden />
                )}
                <span className="min-w-0 flex-1 truncate" title={[name || "Contact", meeting.contact.company.name, reason].filter(Boolean).join(", ")}>
                    <span className="font-semibold text-ink-2">{name || "Contact"}</span>
                    <span className="ml-2 text-[12px] text-ink-3">{meeting.contact.company.name}</span>
                    {reason && <span className="ml-2 text-[12px] italic text-ink-3">({reason})</span>}
                </span>
                {d && (
                    <span className="hidden shrink-0 text-[12px] text-ink-3 tabular-nums sm:inline">
                        RDV du {d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                    </span>
                )}
                <span className={cn(CHIP, "shrink-0 border-line bg-surface text-ink-2")}>
                    Absent, {outOfScope ? "hors scope" : "en stand by"}
                </span>
            </>
        );
        const rowClass = "flex w-full items-center gap-3 rounded-panel border border-dashed border-line bg-surface-2 px-4 py-2.5 text-left text-[14px]";
        return onOpen ? (
            <button
                type="button"
                className={cn(rowClass, "transition-colors duration-150 hover:bg-surface-3", FOCUS_RING)}
                onClick={() => onOpen(meeting)}
                onContextMenu={onContextMenu ? (e) => onContextMenu(e, meeting) : undefined}
            >
                {label}
            </button>
        ) : (
            <div className={rowClass}>{label}</div>
        );
    }

    return (
        // The whole card opens the RDV for the mouse; the « Détail » button is the
        // keyboard and screen reader way in.
        <article
            aria-label={`RDV ${name || meeting.contact.company.name}`}
            className={cn(
                "group overflow-hidden rounded-panel border border-transparent shadow-edge transition-shadow duration-150 hover:shadow-edge-hover",
                onOpen && "cursor-pointer",
                toCallBack ? "bg-danger-soft/40" : "bg-surface",
            )}
            onClick={onOpen ? () => onOpen(meeting) : undefined}
            onContextMenu={onContextMenu ? (e) => onContextMenu(e, meeting) : undefined}
        >
            <div className="flex flex-col sm:flex-row">
                <div className="flex shrink-0 flex-row items-center justify-center gap-2 border-b border-line-subtle bg-surface-2 px-3 py-3 sm:w-[84px] sm:flex-col sm:border-b-0 sm:border-r">
                    {d ? (
                        <>
                            <div className="text-center">
                                <div className="text-[20px] font-semibold leading-none tracking-tight text-ink tabular-nums">{d.getDate()}</div>
                                <div className="mt-0.5 text-[12px] font-semibold uppercase tracking-wide text-ink-3">{formatCardMonth(d)}</div>
                            </div>
                            <div className="rounded-control bg-primary-50 px-2 py-0.5 text-[12px] font-semibold text-primary-700 tabular-nums">
                                {formatCardTime(d)}
                            </div>
                        </>
                    ) : (
                        <div className="text-center text-[12px] font-semibold text-ink-3">Date à confirmer</div>
                    )}
                </div>

                <div className="flex flex-1 flex-col gap-2 p-3 sm:p-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={status} />
                        <SdrSasChip actionId={meeting.id} pending={meeting.confirmationStatus === "PENDING" && !cancelled} />
                        {!sasRequired && meeting.confirmationStatus === "CONFIRMED" && !cancelled && (
                            <span className={cn(CHIP, "border-info-line bg-info-soft text-info-ink")}>
                                <Check className="size-3" absoluteStrokeWidth aria-hidden />
                                Confirmé par le client
                            </span>
                        )}
                        {!sasRequired && meeting.confirmationStatus === "PENDING" && !cancelled && status === "upcoming" && (
                            <span className={cn(CHIP, "border-warning-line bg-warning-soft text-warning-ink")}>
                                <Circle className="size-2 fill-current" absoluteStrokeWidth aria-hidden />
                                Confirmation client en attente
                            </span>
                        )}
                        {feedback?.outcome === "NO_SHOW" && (
                            <span
                                className={cn(
                                    CHIP,
                                    toCallBack ? "border-danger-line bg-danger-soft text-danger-ink" : "border-line bg-surface-2 text-ink-2",
                                )}
                            >
                                {toCallBack ? (
                                    <XCircle className="size-3" absoluteStrokeWidth aria-hidden />
                                ) : feedback.outOfScopeAt ? (
                                    <Ban className="size-3" absoluteStrokeWidth aria-hidden />
                                ) : (
                                    <PauseCircle className="size-3" absoluteStrokeWidth aria-hidden />
                                )}
                                {openNoShow && meeting.absenceState
                                    ? `Absent, ${ABSENCE_STATE_LABELS[meeting.absenceState].toLowerCase()}`
                                    : feedback.outOfScopeAt
                                        ? "Absent, hors scope"
                                        : feedback.standByAt
                                            ? "Absent, en stand by"
                                            : "Absent"}
                            </span>
                        )}
                        {feedback && feedback.outcome !== "NO_SHOW" && (
                            <span
                                className={cn(
                                    CHIP,
                                    feedback.outcome === "POSITIVE"
                                        ? "border-success-line bg-success-soft text-success-ink"
                                        : feedback.outcome === "NEUTRAL"
                                            ? "border-line bg-surface-2 text-ink-2"
                                            : "border-warning-line bg-warning-soft text-warning-ink",
                                )}
                            >
                                Retour {feedback.outcome === "POSITIVE" ? "positif" : feedback.outcome === "NEUTRAL" ? "neutre" : "négatif"}
                            </span>
                        )}
                        {meeting.meetingType && (
                            <span className={cn(CHIP, "border-line bg-surface-2 text-ink-2")}>
                                {meeting.meetingType === "VISIO" && <><Video className="size-3 shrink-0" absoluteStrokeWidth aria-hidden />Visio</>}
                                {meeting.meetingType === "PHYSIQUE" && <><MapPin className="size-3 shrink-0" absoluteStrokeWidth aria-hidden />Physique</>}
                                {meeting.meetingType === "TELEPHONIQUE" && <><Phone className="size-3 shrink-0" absoluteStrokeWidth aria-hidden />Téléphonique</>}
                            </span>
                        )}
                        {meeting.mission && (
                            <span className={cn(CHIP, "border-transparent bg-primary-50 text-primary-700")}>{meeting.mission.name}</span>
                        )}
                        {meeting.list && <span className="text-[12px] text-ink-3">Liste {meeting.list.name}</span>}
                    </div>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-5">
                        <div className="flex items-center gap-2.5">
                            <div
                                className="flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold text-white"
                                style={{ backgroundColor: getAvatarColor(meeting) }}
                                aria-hidden
                            >
                                {getInitials(meeting)}
                            </div>
                            <div>
                                <div className="text-[13px] font-semibold text-ink">{name || "Société (sans contact)"}</div>
                                {meeting.contact.title && <div className="text-[12px] text-ink-3">{meeting.contact.title}</div>}
                                <div className="mt-0.5 flex flex-wrap gap-1">
                                    {meeting.contact.email && (
                                        <a href={`mailto:${meeting.contact.email}`} className={LINK_CHIP} onClick={(e) => e.stopPropagation()}>
                                            <Mail className="size-3" absoluteStrokeWidth aria-hidden />{meeting.contact.email}
                                        </a>
                                    )}
                                    {meeting.contact.phone && (
                                        <a href={`tel:${meeting.contact.phone}`} className={cn(LINK_CHIP, "tabular-nums")} onClick={(e) => e.stopPropagation()}>
                                            <Phone className="size-3" absoluteStrokeWidth aria-hidden />{meeting.contact.phone}
                                        </a>
                                    )}
                                    {meeting.contact.linkedin && (
                                        <a href={meeting.contact.linkedin} target="_blank" rel="noopener noreferrer" className={LINK_CHIP} onClick={(e) => e.stopPropagation()}>
                                            <Linkedin className="size-3" absoluteStrokeWidth aria-hidden />LinkedIn
                                        </a>
                                    )}
                                </div>
                            </div>
                        </div>
                        <div className="flex flex-col gap-0.5 sm:border-l sm:border-line sm:pl-4">
                            <div className="text-[13px] font-medium text-ink">{meeting.contact.company.name}</div>
                            <div className="flex flex-wrap gap-x-2 gap-y-0 text-[12px] text-ink-3">
                                {[meeting.contact.company.industry, meeting.contact.company.country, meeting.contact.company.size].filter(Boolean).join(", ")}
                                {meeting.contact.company.website && (
                                    <a
                                        href={meeting.contact.company.website}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={cn("rounded-control text-primary-700 hover:underline", FOCUS_RING)}
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        {meeting.contact.company.website.replace(/^https?:\/\//, "")}
                                    </a>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                        {meeting.meetingType === "VISIO" && meeting.meetingJoinUrl && (
                            <a href={meeting.meetingJoinUrl} target="_blank" rel="noopener noreferrer" className={cn(LINK_CHIP, "text-[13px] font-medium")} onClick={(e) => e.stopPropagation()}>
                                <Video className="size-3.5" absoluteStrokeWidth aria-hidden /> Rejoindre
                            </a>
                        )}
                        {meeting.meetingType === "PHYSIQUE" && meeting.meetingAddress && (
                            <a href={`https://maps.google.com/?q=${encodeURIComponent(meeting.meetingAddress)}`} target="_blank" rel="noopener noreferrer" className={cn(LINK_CHIP, "text-[13px] font-medium")} onClick={(e) => e.stopPropagation()}>
                                <MapPin className="size-3.5" absoluteStrokeWidth aria-hidden /> Itinéraire
                            </a>
                        )}
                        {meeting.meetingType === "TELEPHONIQUE" && (meeting.meetingPhone || meeting.contact.phone) && (
                            <a href={`tel:${meeting.meetingPhone || meeting.contact.phone}`} className={cn(LINK_CHIP, "text-[13px] font-medium tabular-nums")} onClick={(e) => e.stopPropagation()}>
                                <Phone className="size-3.5" absoluteStrokeWidth aria-hidden /> Appeler
                            </a>
                        )}
                    </div>

                    {/* Why the RDV got that verdict */}
                    {feedback?.clientNote && (
                        <div
                            className={cn(
                                "rounded-r-control border-l-2 py-1.5 pl-2.5 text-[12px]",
                                feedback.outcome === "POSITIVE"
                                    ? "border-success-line bg-success-soft/60"
                                    : feedback.outcome === "NEGATIVE"
                                        ? "border-warning-line bg-warning-soft/60"
                                        : feedback.outcome === "NO_SHOW"
                                            ? "border-danger-line bg-danger-soft/60"
                                            : "border-line bg-surface-2",
                            )}
                        >
                            <div className="mb-0.5 flex items-center gap-1 text-[12px] font-semibold text-ink-2">
                                <MessageSquareQuote className="size-3" absoluteStrokeWidth aria-hidden />
                                <span>Retour du client</span>
                                {feedback.recontactRequested === "YES" && <span>(à recontacter)</span>}
                                {feedback.recontactRequested === "NO" && <span>(ne pas recontacter)</span>}
                            </div>
                            <p className="whitespace-pre-wrap break-words italic leading-relaxed text-ink-2">&ldquo;{feedback.clientNote}&rdquo;</p>
                        </div>
                    )}

                    {displayNote && (
                        <div className="rounded-r-control border-l-2 border-line bg-surface-2 py-1 pl-2.5 text-[12px] italic text-ink-2 whitespace-pre-wrap break-words">
                            &ldquo;{displayNote}&rdquo;
                        </div>
                    )}
                </div>

                {(onOpen || onReschedule || onCancel) && (
                    <div className="flex shrink-0 flex-col justify-center gap-1.5 border-t border-line-subtle bg-surface-2/60 p-3 sm:w-40 sm:border-l sm:border-t-0">
                        {onOpen && (
                            <button
                                type="button"
                                className={cn(ACTION_BUTTON, "bg-surface text-ink-2 hover:bg-surface-3 hover:text-ink")}
                                onClick={(e) => { e.stopPropagation(); onOpen(meeting); }}
                                aria-label={`Ouvrir le RDV ${name || meeting.contact.company.name}`}
                            >
                                <Eye className="size-3.5" absoluteStrokeWidth aria-hidden />
                                Détail
                            </button>
                        )}
                        {!cancelled && onReschedule && onCancel && (
                            <>
                                <button
                                    type="button"
                                    className={cn(ACTION_BUTTON, "bg-surface text-primary-700 hover:bg-primary-50")}
                                    onClick={(e) => { e.stopPropagation(); onReschedule(meeting); }}
                                >
                                    <CalendarClock className="size-3.5" absoluteStrokeWidth aria-hidden />
                                    Reprogrammer
                                </button>
                                <button
                                    type="button"
                                    className={cn(ACTION_BUTTON, "bg-transparent text-danger-ink shadow-none hover:bg-danger-soft")}
                                    onClick={(e) => { e.stopPropagation(); onCancel(meeting); }}
                                >
                                    <XCircle className="size-3.5" absoluteStrokeWidth aria-hidden />
                                    Annuler le RDV
                                </button>
                            </>
                        )}
                    </div>
                )}
            </div>
        </article>
    );
}
