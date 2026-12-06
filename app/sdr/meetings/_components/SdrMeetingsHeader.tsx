import type { ReactNode } from "react";
import { Search, Upload, X } from "@/components/icons";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";

interface SdrMeetingsHeaderProps {
    query: string;
    onQueryChange: (value: string) => void;
    onImport: () => void;
    /** The month picker, placed before the import button. */
    period?: ReactNode;
}

/**
 * Toolbar of « Mes RDV ». The page title lives in the SDR section tabs
 * (Agenda › Mes RDV), so this is one row: search, month, import.
 */
export function SdrMeetingsHeader({ query, onQueryChange, onImport, period }: SdrMeetingsHeaderProps) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[240px] flex-1">
                <Search size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" />
                <input
                    type="search"
                    value={query}
                    onChange={(e) => onQueryChange(e.target.value)}
                    placeholder="Contact, entreprise, mission"
                    aria-label="Rechercher un rendez-vous"
                    className={cn(FIELD_BASE, "h-10 pl-9 pr-9 text-[14px] [&::-webkit-search-cancel-button]:hidden")}
                />
                {query && (
                    <button
                        type="button"
                        onClick={() => onQueryChange("")}
                        aria-label="Effacer la recherche"
                        className={cn("absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-ink-4 hover:bg-surface-3 hover:text-ink", FOCUS_RING)}
                    >
                        <X size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                    </button>
                )}
            </div>
            {period}
            <button
                type="button"
                onClick={onImport}
                className={cn(
                    "inline-flex h-10 items-center gap-2 rounded-control border border-transparent bg-surface ps-3 pe-4 text-[14px] font-medium text-ink-2 shadow-edge transition-[background-color,color,transform] duration-150 hover:bg-surface-2 hover:text-ink active:scale-[0.96] motion-reduce:transition-none",
                    FOCUS_RING,
                )}
            >
                <Upload size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                Importer des RDV
            </button>
        </div>
    );
}
