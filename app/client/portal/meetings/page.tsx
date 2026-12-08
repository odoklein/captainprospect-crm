"use client";

// Client portal, « Rendez-vous »: the next meeting, one row of filters, a list,
// and one side panel (components/client/meetings/MeetingPanel) for the rest.

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarDays, Download, Search } from "@/components/icons";
import { Button, EmptyState, Input, PageHeader, SegmentedControl, Select, Skeleton, useToast, type SegmentedOption } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { MeetingList, NextMeeting, type OpenMeeting } from "@/components/client/meetings/MeetingList";
import { MeetingPanel, type Outcome, type PanelMode } from "@/components/client/meetings/MeetingPanel";
import { commercialLabel, downloadCsv, isFeedbackOwed, matchesSearch, meetingStatus, type ClientMeeting } from "@/lib/client-portal/meetings";
import { useClientMeetings, usePatchMeeting } from "@/lib/client-portal/use-meetings";
import { cn } from "@/lib/utils";

type View = "upcoming" | "owed" | "past" | "absent" | "cancelled" | "all";

const inView = (m: ClientMeeting, view: View) => (view === "all" ? true : view === "owed" ? isFeedbackOwed(m) : meetingStatus(m) === view);
const EVERYONE = "all";
const UNASSIGNED = "unassigned";

const EMPTY: Record<View, { title: string; description: string }> = {
    upcoming: { title: "Aucun rendez-vous à venir", description: "Ils apparaissent ici dès que votre manager de mission les a confirmés." },
    owed: { title: "Tous vos avis sont donnés", description: "Merci, ils aident l'équipe à mieux cibler." },
    past: { title: "Aucun rendez-vous passé", description: "Vos rendez-vous terminés s'afficheront ici." },
    absent: { title: "Aucune absence", description: "Les rendez-vous où le contact n'est pas venu s'afficheront ici." },
    cancelled: { title: "Aucun rendez-vous annulé", description: "Rien à signaler." },
    all: { title: "Aucun rendez-vous pour l'instant", description: "Ils apparaissent ici dès que votre manager de mission les a confirmés." },
};

export default function ClientPortalMeetingsPage() {
    const toast = useToast();
    const { data: meetings, isError, isFetching, refetch } = useClientMeetings();
    const patch = usePatchMeeting();
    /** Null until the client picks one: then « À venir », or « Passés » when nothing is coming up. */
    const [picked, setPicked] = useState<View | null>(null);
    const [typed, setTyped] = useState("");
    // The field answers at once; the list follows when it can.
    const query = useDeferredValue(typed);
    const [commercial, setCommercial] = useState(EVERYONE);
    const [panel, setPanel] = useState<{ id: string; mode: PanelMode; outcome?: Outcome } | null>(null);

    // « Mon avis » reminder: ?avis=<actionId>, or its event when already here, opens that form.
    // ?rdv=<actionId> (home page, emails) opens the sheet.
    useEffect(() => {
        if (!meetings) return;
        const open = (id: string, mode: PanelMode) => {
            const m = meetings.find((x) => x.id === id);
            if (!m) return toast.error("Rendez-vous introuvable");
            setPanel({ id, mode: mode === "feedback" && m.meetingFeedback?.outcome === "NO_SHOW" ? "detail" : mode });
        };
        const params = new URLSearchParams(window.location.search);
        const avis = params.get("avis");
        const rdv = params.get("rdv");
        // A list kept from earlier may not hold a brand new meeting yet: wait for the fresh one.
        if ((avis || rdv) && (!isFetching || meetings.some((m) => m.id === (avis ?? rdv)))) {
            params.delete("avis");
            params.delete("rdv");
            const rest = params.toString();
            window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
            if (avis) open(avis, "feedback");
            else if (rdv) open(rdv, "detail");
        }
        const onOpen = (e: Event) => {
            const id = (e as CustomEvent<{ actionId?: string }>).detail?.actionId;
            if (id) open(id, "feedback");
        };
        window.addEventListener("cp:open-meeting-feedback", onOpen);
        return () => window.removeEventListener("cp:open-meeting-feedback", onOpen);
        // toast only exposes setters; re-subscribing on its identity is pointless.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [meetings, isFetching]);

    const commercials = useMemo(() => {
        const byId = new Map<string, string>();
        for (const m of meetings ?? []) if (m.interlocuteur) byId.set(m.interlocuteur.id, commercialLabel(m) as string);
        return [...byId].sort((a, b) => a[1].localeCompare(b[1], "fr"));
    }, [meetings]);

    const matching = useMemo(
        () => (meetings ?? []).filter((m) => matchesSearch(m, query) && (commercial === EVERYONE || (commercial === UNASSIGNED ? !m.interlocuteur : m.interlocuteur?.id === commercial))),
        [meetings, query, commercial],
    );

    const totals = useMemo(() => {
        const count = (view: View) => (meetings ?? []).filter((m) => inView(m, view)).length;
        return { upcoming: count("upcoming"), owed: count("owed"), past: count("past"), absent: count("absent"), cancelled: count("cancelled") };
    }, [meetings]);

    const view: View = picked ?? (totals.upcoming === 0 && totals.past > 0 ? "past" : "upcoming");

    const rows = useMemo(() => {
        const at = (m: ClientMeeting) => (m.callbackDate ? Date.parse(m.callbackDate) : 0);
        return matching.filter((m) => inView(m, view)).sort((a, b) => (view === "upcoming" ? at(a) - at(b) : at(b) - at(a)));
    }, [matching, view]);

    const options: SegmentedOption<View>[] = [
        { value: "upcoming", label: "À venir" },
        ...(totals.owed || view === "owed" ? [{ value: "owed" as const, label: "Avis à donner" }] : []),
        { value: "past", label: "Passés" },
        ...(totals.absent || view === "absent" ? [{ value: "absent" as const, label: "Absents" }] : []),
        ...(totals.cancelled || view === "cancelled" ? [{ value: "cancelled" as const, label: "Annulés" }] : []),
        { value: "all" as const, label: "Tous" },
    ].map((o) => ({ ...o, count: matching.filter((m) => inView(m, o.value as View)).length })) as SegmentedOption<View>[];

    const open: OpenMeeting = (id, mode = "detail", outcome) => setPanel({ id, mode, outcome });
    const opened = panel ? meetings?.find((m) => m.id === panel.id) : undefined;
    const searching = query.trim() !== "" || commercial !== EVERYONE;
    // The next meeting has its own card, so it is not repeated in the list.
    const next = view === "upcoming" && !searching ? rows.find((m) => m.callbackDate) : undefined;
    const listed = next ? rows.filter((m) => m !== next) : rows;
    const at = panel ? rows.findIndex((m) => m.id === panel.id) : -1;
    const browse = (m: ClientMeeting | undefined) => (at >= 0 && m ? () => open(m.id) : undefined);

    return (
        <div className="mx-auto w-full max-w-[1200px] space-y-4 pb-10">
            <PageHeader
                title="Rendez-vous"
                subtitle="Préparez vos rendez-vous et donnez votre avis après chacun."
                actions={rows.length > 0 && (
                    <Button variant="secondary" size="sm" leftIcon={<Download className="size-4" aria-hidden />} onClick={() => downloadCsv(rows)} title="Télécharger la liste affichée (CSV)">
                        Exporter
                    </Button>
                )}
                className="mb-0"
            />

            {!meetings ? (
                isError ? (
                    <EmptyState icon={AlertTriangle} title="Vos rendez-vous n'ont pas pu être chargés" description="Réessayez dans un instant." action={<Button onClick={() => void refetch()}>Réessayer</Button>} />
                ) : <ListLoading />
            ) : meetings.length === 0 ? (
                <EmptyState icon={CalendarDays} {...EMPTY.all} />
            ) : (
                <>
                    <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                        <div className="-mx-1 max-w-full overflow-x-auto px-1 py-0.5">
                            <SegmentedControl sliding ariaLabel="Filtrer les rendez-vous" options={options} value={view} onChange={setPicked} />
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                            {commercials.length > 1 && (
                                <Select
                                    className="sm:w-52"
                                    value={commercial}
                                    onChange={setCommercial}
                                    options={[{ value: EVERYONE, label: "Tous les commerciaux" }, ...commercials.map(([value, label]) => ({ value, label })), { value: UNASSIGNED, label: "Sans commercial" }]}
                                />
                            )}
                            <div className="sm:w-64">
                                <Input type="search" size="md" icon={<Search className="size-4" aria-hidden />} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Contact ou entreprise" aria-label="Rechercher un rendez-vous" />
                            </div>
                        </div>
                    </div>

                    {rows.length === 0 ? (
                        <div className={cn(BOARD_CARD, "animate-ds-enter")}>
                            {searching
                                ? <EmptyState variant="inline" icon={Search} title="Aucun rendez-vous trouvé" description="Essayez un autre nom ou un autre filtre." action={<Button variant="secondary" size="sm" onClick={() => { setTyped(""); setCommercial(EVERYONE); }}>Effacer la recherche</Button>} />
                                : <EmptyState variant="inline" icon={CalendarDays} {...EMPTY[view]} />}
                        </div>
                    ) : (
                        // A new key per filter: the list comes in again instead of jumping.
                        <div key={view} className="space-y-5">
                            {next && <NextMeeting meeting={next} onOpen={open} />}
                            <MeetingList meetings={listed} ahead={view === "upcoming"} activeId={panel?.id} onOpen={open} />
                        </div>
                    )}
                </>
            )}

            {panel && opened && (
                <MeetingPanel
                    meeting={opened}
                    mode={panel.mode}
                    outcome={panel.outcome}
                    onMode={(mode) => open(opened.id, mode)}
                    onClose={() => setPanel(null)}
                    onPrevious={browse(rows[at - 1])}
                    onNext={browse(rows[at + 1])}
                    onChange={patch}
                />
            )}
        </div>
    );
}

function ListLoading() {
    return (
        <div aria-busy="true" aria-label="Chargement des rendez-vous" className="space-y-4">
            <Skeleton className="h-9 w-80 max-w-full rounded-[10px]" />
            <div className={cn(BOARD_CARD, "divide-y divide-line-subtle")}>
                {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="flex items-center gap-4 px-4 py-3">
                        <Skeleton className="h-9 w-24" />
                        <Skeleton className="h-9 flex-1" />
                    </div>
                ))}
            </div>
        </div>
    );
}
