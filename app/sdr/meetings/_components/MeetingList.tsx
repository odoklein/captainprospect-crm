import type { ReactNode } from "react";
import { Calendar } from "@/components/icons";
import { Button, EmptyState, LoadError, LoadingState } from "@/components/ui";
import { MeetingCard } from "./MeetingCard";
import type { Meeting, StatusFilter } from "../_types";

interface MeetingListProps {
    meetings: Meeting[];
    isLoading: boolean;
    isError?: boolean;
    onRetry?: () => void;
    retrying?: boolean;
    query: string;
    statusFilter: StatusFilter;
    /** The period shown, in words (« décembre 2026 », « tout l'historique »). */
    periodLabel?: string;
    /** Offered when nothing matches: clear the search, show every status, widen the period. */
    onClearQuery?: () => void;
    onShowAllStatuses?: () => void;
    onShowAllPeriods?: () => void;
    onImport?: () => void;
    /** A line above the list (rows shown elsewhere on the page). */
    notice?: ReactNode;
    onOpen?: (meeting: Meeting) => void;
    onReschedule?: (meeting: Meeting) => void;
    onCancel?: (meeting: Meeting) => void;
    onContextMenu?: (event: React.MouseEvent, meeting: Meeting) => void;
}

const EMPTY_DESCRIPTIONS: Record<StatusFilter, string> = {
    all: "Les RDV que vous prenez au téléphone, ou que vous importez, s'affichent ici.",
    upcoming: "Aucun RDV à venir sur cette période.",
    past: "Aucun RDV passé sur cette période.",
    valid: "Aucun RDV éligible aux primes sur cette période : il faut un RDV passé avec un retour client positif ou neutre.",
    absent: "Aucun prospect absent à son RDV sur cette période.",
    negative: "Aucun retour négatif sur vos RDV de cette période.",
    cancelled: "Aucun RDV annulé sur cette période.",
    setAside: "Aucune absence mise de côté par un manager sur cette période.",
};

export function MeetingList({
    meetings,
    isLoading,
    isError,
    onRetry,
    retrying,
    query,
    statusFilter,
    periodLabel,
    onClearQuery,
    onShowAllStatuses,
    onShowAllPeriods,
    onImport,
    notice,
    onOpen,
    onReschedule,
    onCancel,
    onContextMenu,
}: MeetingListProps) {
    if (isLoading) {
        return <LoadingState message="Chargement de vos RDV" />;
    }

    if (isError) {
        return <LoadError what="vos RDV" onRetry={onRetry} retrying={retrying} />;
    }

    if (meetings.length === 0) {
        const action = query && onClearQuery ? (
            <Button variant="secondary" onClick={onClearQuery}>Effacer la recherche</Button>
        ) : statusFilter !== "all" && onShowAllStatuses ? (
            <Button variant="secondary" onClick={onShowAllStatuses}>Voir tous les RDV</Button>
        ) : onShowAllPeriods ? (
            <Button variant="secondary" onClick={onShowAllPeriods}>Voir tout l&apos;historique</Button>
        ) : onImport ? (
            <Button variant="secondary" onClick={onImport}>Importer des RDV</Button>
        ) : undefined;
        return (
            <>
                {notice}
                <EmptyState
                    icon={Calendar}
                    title={query ? `Aucun RDV ne correspond à « ${query.trim()} »` : periodLabel ? `Aucun RDV pour ${periodLabel}` : "Aucun RDV"}
                    description={query ? "La recherche porte sur le contact, la société, la mission et la liste." : EMPTY_DESCRIPTIONS[statusFilter]}
                    action={action}
                />
            </>
        );
    }

    return (
        <div className="flex flex-col gap-3">
            {notice}
            {meetings.map((meeting) => (
                <MeetingCard
                    key={meeting.id}
                    meeting={meeting}
                    onOpen={onOpen}
                    onReschedule={onReschedule}
                    onCancel={onCancel}
                    onContextMenu={onContextMenu}
                />
            ))}
        </div>
    );
}
