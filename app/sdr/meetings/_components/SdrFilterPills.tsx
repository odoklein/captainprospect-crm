import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { StatusFilter } from "../_types";

interface SdrFilterPillsProps {
    statusFilter: StatusFilter;
    onSelect: (filter: StatusFilter) => void;
    counts: Record<StatusFilter, number>;
    /** Some absences still have to be called back: the « Absents » pill says so in red. */
    absentAlert?: boolean;
}

const FILTERS = [
    { key: "all" as const, label: "Tous" },
    { key: "upcoming" as const, label: "À venir" },
    { key: "past" as const, label: "Passés" },
    { key: "valid" as const, label: "Valides" },
    { key: "absent" as const, label: "Absents" },
    { key: "negative" as const, label: "Négatifs" },
    { key: "cancelled" as const, label: "Annulés" },
    { key: "setAside" as const, label: "Mis de côté" },
];

/** One row of status filters with their counts; it wraps on narrow screens instead of hiding pills. */
export function SdrFilterPills({ statusFilter, onSelect, counts, absentAlert = false }: SdrFilterPillsProps) {
    return (
        <SegmentedControl<StatusFilter>
            value={statusFilter}
            onChange={onSelect}
            ariaLabel="Statut des RDV"
            className="flex-wrap"
            options={FILTERS.map(({ key, label }) => ({
                value: key,
                label,
                count: counts[key],
                alert: key === "absent" && absentAlert,
            }))}
        />
    );
}
