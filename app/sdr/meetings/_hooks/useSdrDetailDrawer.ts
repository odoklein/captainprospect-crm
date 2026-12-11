import { useEffect, useRef, useState } from "react";
import type { DetailDrawerTab, Meeting } from "../_types";

type MeetingTypeValue = "" | "VISIO" | "PHYSIQUE" | "TELEPHONIQUE";
type MeetingCategoryValue = "" | "EXPLORATOIRE" | "BESOIN";

/**
 * State of the RDV fiche. The fields edited here are the note and the place of
 * the RDV; the date moves through « Reprogrammer le RDV » and the status
 * through « Annuler le RDV », each in its own dialog.
 */
export function useSdrDetailDrawer() {
    const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
    const [editNote, setEditNote] = useState("");
    const [editMeetingType, setEditMeetingType] = useState<MeetingTypeValue>("");
    const [editMeetingCategory, setEditMeetingCategory] = useState<MeetingCategoryValue>("");
    const [editMeetingAddress, setEditMeetingAddress] = useState("");
    const [editMeetingJoinUrl, setEditMeetingJoinUrl] = useState("");
    const [editMeetingPhone, setEditMeetingPhone] = useState("");
    const [savingError, setSavingError] = useState<string | null>(null);
    const [detailDrawerTab, setDetailDrawerTab] = useState<DetailDrawerTab>("detail");

    // Fields are filled when a RDV opens, and only then: a save, a new date or a
    // cancellation updates the open RDV without wiping what is being typed.
    // Handlers that change a field on the server set it here themselves.
    const openedId = useRef<string | null>(null);
    useEffect(() => {
        const id = selectedMeeting?.id ?? null;
        if (!selectedMeeting || id === openedId.current) {
            openedId.current = id;
            return;
        }
        openedId.current = id;
        setEditNote(selectedMeeting.note ?? "");
        setEditMeetingType(selectedMeeting.meetingType ?? "");
        setEditMeetingCategory(selectedMeeting.meetingCategory ?? "");
        setEditMeetingAddress(selectedMeeting.meetingAddress ?? "");
        setEditMeetingJoinUrl(selectedMeeting.meetingJoinUrl ?? "");
        setEditMeetingPhone(selectedMeeting.meetingPhone ?? "");
        setSavingError(null);
        setDetailDrawerTab("detail");
    }, [selectedMeeting]);

    const isDirty =
        !!selectedMeeting
        && (editNote !== (selectedMeeting.note ?? "")
            || editMeetingType !== (selectedMeeting.meetingType ?? "")
            || editMeetingCategory !== (selectedMeeting.meetingCategory ?? "")
            || editMeetingAddress !== (selectedMeeting.meetingAddress ?? "")
            || editMeetingJoinUrl !== (selectedMeeting.meetingJoinUrl ?? "")
            || editMeetingPhone !== (selectedMeeting.meetingPhone ?? ""));

    return {
        selectedMeeting,
        setSelectedMeeting,
        editNote,
        setEditNote,
        editMeetingType,
        setEditMeetingType,
        editMeetingCategory,
        setEditMeetingCategory,
        editMeetingAddress,
        setEditMeetingAddress,
        editMeetingJoinUrl,
        setEditMeetingJoinUrl,
        editMeetingPhone,
        setEditMeetingPhone,
        savingError,
        setSavingError,
        detailDrawerTab,
        setDetailDrawerTab,
        isDirty,
    };
}

export type SdrDetailDrawerState = ReturnType<typeof useSdrDetailDrawer>;
