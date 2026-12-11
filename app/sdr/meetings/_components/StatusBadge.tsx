import { Circle } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { RdvStatus } from "../_types";

const STATUS_CONFIG: Record<RdvStatus, { label: string; cls: string }> = {
    upcoming: { label: "À venir", cls: "bg-success-soft text-success-ink border-success-line" },
    past: { label: "Passé", cls: "bg-surface-3 text-ink-2 border-line" },
    cancelled: { label: "Annulé", cls: "bg-danger-soft text-danger-ink border-danger-line" },
};

/** Date status of a RDV, always as words (the dot only repeats them). */
export function StatusBadge({ status }: { status: RdvStatus }) {
    const c = STATUS_CONFIG[status] ?? STATUS_CONFIG.past;
    return (
        <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium", c.cls)}>
            <Circle className="size-2 shrink-0 fill-current" absoluteStrokeWidth aria-hidden />
            {c.label}
        </span>
    );
}
