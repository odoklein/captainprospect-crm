import { useId } from "react";
import { FileText, History, Save } from "@/components/icons";
import { Button, Drawer } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { formatScheduledDate, getAvatarColor, getInitials, getRdvStatus } from "../../_lib/formatters";
import { StatusBadge } from "../StatusBadge";
import { MeetingFeedbackPanel } from "../MeetingFeedbackPanel";
import { SdrSasOutcome } from "@/components/sas/SdrSasOutcome";
import { DetailTab, MEETING_CATEGORY_LABELS, MEETING_TYPE_LABELS } from "./DetailTab";
import { HistoryTab } from "./HistoryTab";
import type { DetailDrawerTab, Meeting } from "../../_types";
import type { SdrDetailDrawerState } from "../../_hooks/useSdrDetailDrawer";

interface DetailDrawerProps {
    meeting: Meeting;
    drawer: SdrDetailDrawerState;
    isSaving: boolean;
    isCancelling: boolean;
    /** Closes the fiche; the shell asks first when edits are not saved. */
    onClose: () => void;
    onSave: () => void;
    onOpenReschedule: (meeting: Meeting) => void;
    onOpenCancel: (meeting: Meeting) => void;
    onOpenDelete: (meeting: Meeting) => void;
}

const TABS: { key: DetailDrawerTab; label: string; Icon: typeof FileText }[] = [
    { key: "detail", label: "Détail", Icon: FileText },
    { key: "history", label: "Historique", Icon: History },
];

export function DetailDrawer({ meeting, drawer, isSaving, isCancelling, onClose, onSave, onOpenReschedule, onOpenCancel, onOpenDelete }: DetailDrawerProps) {
    const { editMeetingType, editMeetingCategory, savingError, detailDrawerTab, setDetailDrawerTab, isDirty } = drawer;
    const tabsId = useId();
    const name = [meeting.contact.firstName, meeting.contact.lastName].filter(Boolean).join(" ") || "Société (sans contact)";

    const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        const next = TABS[(index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
        setDetailDrawerTab(next.key);
        document.getElementById(`${tabsId}-tab-${next.key}`)?.focus();
    };

    return (
        <Drawer
            isOpen
            onClose={onClose}
            title="Fiche du RDV"
            description={formatScheduledDate(meeting)}
            size="xl"
            footer={
                <div className="flex w-full flex-wrap items-center justify-between gap-3">
                    <Button variant="ghost" onClick={onClose}>
                        Fermer
                    </Button>
                    {savingError ? (
                        <p role="alert" className="flex-1 rounded-control bg-danger-soft px-4 py-2 text-[13px] text-danger-ink">
                            {savingError}
                        </p>
                    ) : isDirty ? (
                        <p className="flex-1 text-right text-[13px] text-ink-3" aria-live="polite">
                            Modifications non enregistrées
                        </p>
                    ) : null}
                    <Button onClick={onSave} isLoading={isSaving} disabled={isSaving} className="gap-2">
                        <Save className="size-4" absoluteStrokeWidth aria-hidden />
                        Enregistrer
                    </Button>
                </div>
            }
        >
            <div className="space-y-5">
                <div className="rounded-panel border border-transparent bg-surface p-4 shadow-edge">
                    <div className="flex items-center gap-3">
                        <div
                            className="flex size-11 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold text-white"
                            style={{ backgroundColor: getAvatarColor(meeting) }}
                            aria-hidden
                        >
                            {getInitials(meeting)}
                        </div>
                        <div className="min-w-0">
                            <p className="truncate font-semibold text-ink" title={name}>{name}</p>
                            <p className="truncate text-[12px] text-ink-3">
                                {[meeting.contact.title, meeting.contact.company.name].filter(Boolean).join(", ")}
                            </p>
                        </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                        <StatusBadge status={getRdvStatus(meeting)} />
                        <span className="rounded-full bg-surface-2 px-3 py-0.5 text-[12px] text-ink-2">
                            {editMeetingType ? MEETING_TYPE_LABELS[editMeetingType] : "Type non renseigné"}
                        </span>
                        <span className="rounded-full bg-surface-2 px-3 py-0.5 text-[12px] text-ink-2">
                            {editMeetingCategory ? MEETING_CATEGORY_LABELS[editMeetingCategory] : "Catégorie non renseignée"}
                        </span>
                    </div>
                </div>

                {/* The client's verdict and, above all, its comment: at the top of the
                    fiche, before the tabs, so it is read without hunting for it. */}
                {meeting.meetingFeedback && <MeetingFeedbackPanel feedback={meeting.meetingFeedback} />}

                {/* The sas decision (proof instances): issue, reason, excerpt, advice, second listening. */}
                <SdrSasOutcome actionId={meeting.id} pending={meeting.confirmationStatus === "PENDING" && meeting.result !== "MEETING_CANCELLED"} />

                <div role="tablist" aria-label="Sections de la fiche" className="flex gap-1 border-b border-line">
                    {TABS.map(({ key, label, Icon }, index) => {
                        const active = detailDrawerTab === key;
                        return (
                            <button
                                key={key}
                                id={`${tabsId}-tab-${key}`}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                aria-controls={`${tabsId}-panel-${key}`}
                                tabIndex={active ? 0 : -1}
                                onClick={() => setDetailDrawerTab(key)}
                                onKeyDown={(e) => onTabKeyDown(e, index)}
                                className={cn(
                                    "-mb-px inline-flex items-center gap-1.5 rounded-t-control border-b-2 px-3 py-2 text-[13px] font-medium transition-colors duration-150",
                                    active ? "border-primary text-ink" : "border-transparent text-ink-3 hover:bg-surface-2 hover:text-ink",
                                    FOCUS_RING,
                                )}
                            >
                                <Icon className="size-3.5" absoluteStrokeWidth aria-hidden />
                                {label}
                            </button>
                        );
                    })}
                </div>

                <div role="tabpanel" id={`${tabsId}-panel-${detailDrawerTab}`} aria-labelledby={`${tabsId}-tab-${detailDrawerTab}`}>
                    {detailDrawerTab === "detail" ? (
                        <DetailTab
                            meeting={meeting}
                            drawer={drawer}
                            isCancelling={isCancelling}
                            onOpenReschedule={onOpenReschedule}
                            onOpenCancel={onOpenCancel}
                            onOpenDelete={onOpenDelete}
                        />
                    ) : (
                        <HistoryTab meeting={meeting} />
                    )}
                </div>
            </div>
        </Drawer>
    );
}
