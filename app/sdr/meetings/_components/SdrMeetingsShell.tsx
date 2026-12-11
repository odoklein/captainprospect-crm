"use client";

import { useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { ConfirmModal, ContextMenu, useContextMenu, useToast } from "@/components/ui";
import { Eye, CalendarClock, XCircle, Trash2 } from "@/components/icons";
import { useRdvKeyboardNavigation } from "@/lib/rdv/hooks/useRdvKeyboardNavigation";
import { useAbsentsToTreat, type AbsentToTreat } from "@/components/sdr/AbsentsToTreat";
import { currentMonthPeriod, useSdrMeetingsQuery } from "../_hooks/useSdrMeetingsQuery";
import { SdrMonthPicker } from "./SdrMonthPicker";
import { useSdrMeetingMutations } from "../_hooks/useSdrMeetingMutations";
import { useSdrMeetingFilters, useSdrMeetingsPeriod } from "../_hooks/useSdrMeetingFilters";
import { useSdrDetailDrawer } from "../_hooks/useSdrDetailDrawer";
import { SdrMeetingsHeader } from "./SdrMeetingsHeader";
import { AbsentRdvBanner } from "./AbsentRdvBanner";
import { SdrFilterPills } from "./SdrFilterPills";
import { MeetingList } from "./MeetingList";
import { DetailDrawer } from "./DetailDrawer";
import { CancelMeetingModal } from "./modals/CancelMeetingModal";
import { RescheduleMeetingModal } from "./modals/RescheduleMeetingModal";
import { DeleteMeetingConfirmDialog } from "./modals/DeleteMeetingConfirmDialog";
import { SdrImportRdvModal } from "./ImportRdvModal";
import { RdvSummary } from "./RdvSummary";
import { hasAbsenceHistory, isCancelledRdv, isOpenNoShow, toLocalDatetimeInput } from "../_lib/formatters";
import type { Meeting } from "../_types";

const UnifiedActionDrawer = dynamic(
    () => import("@/components/drawers/UnifiedActionDrawer").then((m) => ({ default: m.UnifiedActionDrawer })),
    { ssr: false }
);

function meetingName(m: Meeting): string {
    return [m.contact.firstName, m.contact.lastName].filter(Boolean).join(" ") || m.contact.company.name;
}

/** « décembre 2026 » for "2026-12". */
function monthLabel(period: string): string {
    const [y, m] = period.split("-").map(Number);
    return new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 1));
}

/**
 * An absence to call back that is not in the month on screen: the action drawer
 * still needs a RDV to summarise, built from what the absences API returns.
 */
function meetingFromAbsent(item: AbsentToTreat): Meeting {
    return {
        id: item.actionId,
        createdAt: item.rdvDate ?? new Date().toISOString(),
        result: "MEETING_BOOKED",
        callbackDate: item.rdvDate,
        meetingFeedback: {
            id: item.actionId,
            outcome: "NO_SHOW",
            recontactRequested: item.recontact === "MAYBE" ? "MAYBE" : "YES",
            clientNote: item.clientNote,
            createdAt: item.rdvDate ?? "",
        },
        absenceState: "toCall",
        contact: {
            id: item.contact?.id ?? null,
            firstName: item.contact?.firstName ?? null,
            lastName: item.contact?.lastName ?? null,
            title: item.contact?.title ?? null,
            email: item.contact?.email ?? null,
            phone: item.contact?.phone ?? item.company.phone,
            linkedin: item.contact?.linkedin ?? null,
            company: {
                id: item.company.id,
                name: item.company.name,
                country: item.company.country,
                industry: item.company.industry,
                website: item.company.website,
            },
        },
        mission: item.missionId ? { id: item.missionId, name: item.missionName, client: { id: "", name: "" } } : null,
    };
}

export function SdrMeetingsShell() {
    const { success: showSuccess, error: showError, info: showInfo } = useToast();

    // Filters live in the URL (status, month, search). The default month is the
    // current one, plus every RDV still to come, so tomorrow's RDV booked last
    // month stays on screen; « Tout l'historique » is one pick away.
    const [importModalOpen, setImportModalOpen] = useState(false);
    const { period, setPeriod } = useSdrMeetingsPeriod();
    const isCurrentMonth = period === currentMonthPeriod();
    const { data, isLoading, isError, refetch, isFetching } = useSdrMeetingsQuery(period, undefined, { withUpcoming: isCurrentMonth });
    const meetings = useMemo(() => data ?? [], [data]);
    const filters = useSdrMeetingFilters(meetings);
    const absents = useAbsentsToTreat();
    const absentItems = useMemo(() => absents.data ?? [], [absents.data]);

    const mutations = useSdrMeetingMutations();
    const drawer = useSdrDetailDrawer();

    const { position: contextMenuPosition, contextData: contextMenuMeeting, handleContextMenu, close: closeContextMenu } = useContextMenu();
    const contextMeeting = contextMenuMeeting as Meeting | null;

    const [cancelModalMeeting, setCancelModalMeeting] = useState<Meeting | null>(null);
    const [cancelReason, setCancelReason] = useState("");
    const [cancelNote, setCancelNote] = useState("");

    const [rescheduleMeeting, setRescheduleMeeting] = useState<Meeting | null>(null);
    const [rescheduleDateValue, setRescheduleDateValue] = useState("");
    const [rescheduleNote, setRescheduleNote] = useState("");

    const [deleteConfirmMeeting, setDeleteConfirmMeeting] = useState<Meeting | null>(null);
    // An open absence is a prospect to call back, not a booking to edit: it opens in
    // the UnifiedActionDrawer (RDV summary → history → action) instead of the RDV fiche.
    const [actionMeeting, setActionMeeting] = useState<Meeting | null>(null);
    // Closing or leaving the fiche with unsaved edits asks first.
    const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);

    const guardLeave = useCallback(
        (leave: () => void) => {
            if (drawer.isDirty) setPendingLeave(() => leave);
            else leave();
        },
        [drawer.isDirty],
    );

    const openMeeting = useCallback(
        (meeting: Meeting) => {
            if (isOpenNoShow(meeting) || hasAbsenceHistory(meeting)) {
                guardLeave(() => {
                    drawer.setSelectedMeeting(null);
                    setActionMeeting(meeting);
                });
            } else {
                guardLeave(() => drawer.setSelectedMeeting(meeting));
            }
        },
        [drawer, guardLeave],
    );

    const openAbsent = useCallback(
        (item: AbsentToTreat) => {
            const loaded = meetings.find((m) => m.id === item.actionId);
            setActionMeeting(loaded ?? meetingFromAbsent(item));
        },
        [meetings],
    );

    // The banner lists the absences to call back, every month included: in « Tous »
    // they are not repeated in the list below it.
    const bannerIds = useMemo(() => new Set(absentItems.map((a) => a.actionId)), [absentItems]);
    const hideBannerRows = filters.statusFilter === "all" && !filters.query.trim() && bannerIds.size > 0;
    const listedMeetings = useMemo(
        () => (hideBannerRows ? filters.filteredMeetings.filter((m) => !bannerIds.has(m.id)) : filters.filteredMeetings),
        [hideBannerRows, filters.filteredMeetings, bannerIds],
    );
    const hiddenInList = filters.filteredMeetings.length - listedMeetings.length;

    const openCancelModal = (meeting: Meeting) => {
        setCancelModalMeeting(meeting);
        setCancelReason("");
        setCancelNote("");
    };

    const openRescheduleModal = (meeting: Meeting) => {
        setRescheduleMeeting(meeting);
        const base = meeting.callbackDate ? new Date(meeting.callbackDate) : new Date();
        setRescheduleDateValue(toLocalDatetimeInput(base));
        setRescheduleNote("");
    };

    const handleSaveMeeting = async () => {
        if (!drawer.selectedMeeting) return;
        drawer.setSavingError(null);
        const joinUrl = drawer.editMeetingJoinUrl.trim();
        if (joinUrl && !/^https?:\/\//i.test(joinUrl)) {
            drawer.setSavingError("Le lien visio doit commencer par https:// . Corrigez-le, puis enregistrez.");
            return;
        }
        const patch = {
            // An empty note is sent as such: clearing the note and saving clears it.
            note: drawer.editNote,
            meetingType: drawer.editMeetingType || null,
            meetingCategory: drawer.editMeetingCategory || null,
            meetingAddress: drawer.editMeetingAddress.trim() ? drawer.editMeetingAddress.trim() : null,
            meetingJoinUrl: joinUrl || null,
            meetingPhone: drawer.editMeetingPhone.trim() ? drawer.editMeetingPhone.trim() : null,
        };
        try {
            await mutations.patchMeeting({ id: drawer.selectedMeeting.id, ...patch });
            drawer.setSelectedMeeting((prev) => (prev ? { ...prev, ...patch } : prev));
            showSuccess("RDV enregistré");
        } catch (err) {
            drawer.setSavingError(
                err instanceof Error ? err.message : "Le RDV n'a pas été enregistré. Vos modifications sont toujours là : réessayez.",
            );
        }
    };

    const handleConfirmCancel = async () => {
        if (!cancelModalMeeting || !cancelReason.trim()) return;
        try {
            await mutations.cancelMeeting({
                id: cancelModalMeeting.id,
                cancellationReason: cancelReason,
                note: cancelNote.trim() || undefined,
            });
            if (drawer.selectedMeeting?.id === cancelModalMeeting.id) {
                drawer.setSelectedMeeting((prev) =>
                    prev
                        ? { ...prev, result: "MEETING_CANCELLED", note: cancelNote.trim() || prev.note, cancellationReason: cancelReason }
                        : prev
                );
                if (cancelNote.trim()) drawer.setEditNote(cancelNote.trim());
            }
            setCancelModalMeeting(null);
            showSuccess("RDV annulé");
        } catch (err) {
            showError(
                "Le RDV n'a pas été annulé",
                err instanceof Error ? err.message : "Réessayez dans un instant.",
            );
        }
    };

    const handleConfirmReschedule = async () => {
        if (!rescheduleMeeting || !rescheduleDateValue) return;
        try {
            const callbackDate = new Date(rescheduleDateValue).toISOString();
            const note = rescheduleNote.trim() ? rescheduleNote.trim() : rescheduleMeeting.note;
            await mutations.rescheduleMeeting({ id: rescheduleMeeting.id, callbackDate, note });
            if (drawer.selectedMeeting?.id === rescheduleMeeting.id) {
                drawer.setSelectedMeeting((prev) => (prev ? { ...prev, callbackDate, note: rescheduleNote.trim() || prev.note } : prev));
                if (rescheduleNote.trim()) drawer.setEditNote(rescheduleNote.trim());
            }
            setRescheduleMeeting(null);
            showSuccess("RDV reprogrammé");
        } catch (err) {
            showError(
                "Le RDV n'a pas été reprogrammé",
                err instanceof Error ? err.message : "Réessayez dans un instant.",
            );
        }
    };

    const handleDeleteMeeting = async () => {
        if (!deleteConfirmMeeting) return;
        try {
            await mutations.deleteMeeting(deleteConfirmMeeting.id);
            if (drawer.selectedMeeting?.id === deleteConfirmMeeting.id) drawer.setSelectedMeeting(null);
            setDeleteConfirmMeeting(null);
            closeContextMenu();
            showSuccess("RDV supprimé");
        } catch (err) {
            showError(
                "Le RDV n'a pas été supprimé",
                err instanceof Error ? err.message : "Réessayez dans un instant.",
            );
        }
    };

    const openPanel = useCallback((meeting: Meeting) => drawer.setSelectedMeeting(meeting), [drawer]);
    const closePanel = useCallback(() => guardLeave(() => drawer.setSelectedMeeting(null)), [drawer, guardLeave]);
    const canLeave = useCallback(() => !drawer.isDirty, [drawer.isDirty]);
    const onBlockedNavigation = useCallback(
        () => showInfo("Modifications non enregistrées", "Enregistrez ou fermez la fiche avant de passer à un autre RDV."),
        [showInfo],
    );

    useRdvKeyboardNavigation<Meeting>({
        panelOpen: !!drawer.selectedMeeting,
        selectedMeetingId: drawer.selectedMeeting?.id ?? null,
        meetings: listedMeetings,
        closePanel,
        openPanel,
        canLeave,
        onBlocked: onBlockedNavigation,
    });

    const getContextMenuItems = (meeting: Meeting) => [
        {
            label: "Ouvrir",
            icon: <Eye className="size-4" absoluteStrokeWidth aria-hidden />,
            onClick: () => openMeeting(meeting),
        },
        ...(!isCancelledRdv(meeting)
            ? [
                {
                    label: "Reprogrammer le RDV",
                    icon: <CalendarClock className="size-4" absoluteStrokeWidth aria-hidden />,
                    onClick: () => openRescheduleModal(meeting),
                },
                {
                    label: "Annuler le RDV",
                    icon: <XCircle className="size-4" absoluteStrokeWidth aria-hidden />,
                    onClick: () => openCancelModal(meeting),
                },
            ]
            : []),
        {
            label: "Supprimer le RDV",
            icon: <Trash2 className="size-4" absoluteStrokeWidth aria-hidden />,
            onClick: () => setDeleteConfirmMeeting(meeting),
            variant: "danger" as const,
            divider: true,
        },
    ];

    const periodText =
        period === "all"
            ? "Tout l'historique de vos RDV."
            : isCurrentMonth
                ? `RDV pris en ${monthLabel(period)}, plus tous vos RDV à venir.`
                : `RDV pris en ${monthLabel(period)}.`;

    return (
        <div className="pb-16 animate-fade-in motion-reduce:animate-none">
            <div className="mx-auto w-full max-w-[1120px] space-y-5">
                <div className="space-y-1.5">
                    <SdrMeetingsHeader
                        query={filters.query}
                        onQueryChange={filters.setQuery}
                        onImport={() => setImportModalOpen(true)}
                        period={<SdrMonthPicker value={period} onChange={setPeriod} />}
                    />
                    <p className="text-[13px] text-ink-3">{periodText}</p>
                </div>

                <AbsentRdvBanner
                    items={absentItems}
                    isError={absents.isError}
                    onRetry={() => absents.refetch()}
                    retrying={absents.isFetching}
                    setAsideCount={filters.stats.setAside}
                    onOpen={openAbsent}
                    onShowAll={() => filters.setStatusFilter("absent")}
                    onShowSetAside={() => filters.setStatusFilter("setAside")}
                />

                {/* One filter row: each status with its count. It wraps on narrow screens. */}
                <SdrFilterPills
                    statusFilter={filters.statusFilter}
                    onSelect={filters.setStatusFilter}
                    counts={filters.stats}
                    absentAlert={filters.stats.absentToCall > 0}
                />

                <MeetingList
                    meetings={listedMeetings}
                    isLoading={isLoading}
                    isError={isError && !data}
                    onRetry={() => refetch()}
                    retrying={isFetching}
                    query={filters.query}
                    statusFilter={filters.statusFilter}
                    periodLabel={period === "all" ? undefined : monthLabel(period)}
                    onClearQuery={() => filters.setQuery("")}
                    onShowAllStatuses={() => filters.setStatusFilter("all")}
                    onShowAllPeriods={period === "all" ? undefined : () => setPeriod("all")}
                    onImport={() => setImportModalOpen(true)}
                    notice={
                        hiddenInList > 0 ? (
                            <p className="text-[13px] text-ink-3">
                                {hiddenInList === 1
                                    ? "1 absent à rappeler est dans l'encadré ci-dessus, il n'est pas répété ici."
                                    : `${hiddenInList} absents à rappeler sont dans l'encadré ci-dessus, ils ne sont pas répétés ici.`}
                            </p>
                        ) : undefined
                    }
                    onOpen={openMeeting}
                    onReschedule={openRescheduleModal}
                    onCancel={openCancelModal}
                    onContextMenu={handleContextMenu}
                />
            </div>

            {drawer.selectedMeeting && (
                <DetailDrawer
                    meeting={drawer.selectedMeeting}
                    drawer={drawer}
                    isSaving={mutations.isSaving}
                    isCancelling={mutations.isCancelling}
                    onClose={closePanel}
                    onSave={handleSaveMeeting}
                    onOpenReschedule={openRescheduleModal}
                    onOpenCancel={openCancelModal}
                    onOpenDelete={(m) => setDeleteConfirmMeeting(m)}
                />
            )}

            {actionMeeting && actionMeeting.contact.company.id && (
                <UnifiedActionDrawer
                    isOpen
                    onClose={() => setActionMeeting(null)}
                    contactId={actionMeeting.contact.id}
                    companyId={actionMeeting.contact.company.id}
                    missionId={actionMeeting.mission?.id}
                    missionName={actionMeeting.mission?.name}
                    enableGooglePhoneLookup
                    summary={<RdvSummary meeting={actionMeeting} />}
                    onActionRecorded={mutations.invalidate}
                />
            )}

            <CancelMeetingModal
                isOpen={!!cancelModalMeeting}
                reason={cancelReason}
                onReasonChange={setCancelReason}
                note={cancelNote}
                onNoteChange={setCancelNote}
                submitting={mutations.isCancelling}
                onClose={() => { setCancelModalMeeting(null); setCancelReason(""); setCancelNote(""); }}
                onConfirm={handleConfirmCancel}
            />

            <RescheduleMeetingModal
                isOpen={!!rescheduleMeeting}
                description={rescheduleMeeting ? `RDV avec ${meetingName(rescheduleMeeting)}` : undefined}
                dateValue={rescheduleDateValue}
                onDateChange={setRescheduleDateValue}
                note={rescheduleNote}
                onNoteChange={setRescheduleNote}
                showShortcuts
                submitting={mutations.isRescheduling}
                onClose={() => { setRescheduleMeeting(null); setRescheduleDateValue(""); setRescheduleNote(""); }}
                onConfirm={handleConfirmReschedule}
            />

            <DeleteMeetingConfirmDialog
                isOpen={!!deleteConfirmMeeting}
                isLoading={mutations.isDeleting}
                label={deleteConfirmMeeting ? meetingName(deleteConfirmMeeting) : undefined}
                onClose={() => setDeleteConfirmMeeting(null)}
                onConfirm={handleDeleteMeeting}
            />

            <ConfirmModal
                isOpen={!!pendingLeave}
                onClose={() => setPendingLeave(null)}
                onConfirm={() => {
                    const leave = pendingLeave;
                    setPendingLeave(null);
                    leave?.();
                }}
                title="Quitter sans enregistrer ?"
                message="Vos modifications de la fiche du RDV seront perdues. Pour les garder, restez sur la fiche et cliquez sur Enregistrer."
                confirmText="Quitter sans enregistrer"
                cancelText="Rester sur la fiche"
                variant="warning"
            />

            <ContextMenu
                items={contextMeeting ? getContextMenuItems(contextMeeting) : []}
                position={contextMenuPosition}
                onClose={closeContextMenu}
            />

            <SdrImportRdvModal
                isOpen={importModalOpen}
                onClose={() => setImportModalOpen(false)}
                onSuccess={(created) => {
                    mutations.invalidate();
                    showSuccess(created === 1 ? "1 RDV importé" : `${created} RDV importés`);
                }}
            />
        </div>
    );
}
