import { useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp, RotateCcw, XCircle } from "@/components/icons";
import { LoadError } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import type { AbsentToTreat } from "@/components/sdr/AbsentsToTreat";
import { cn } from "@/lib/utils";

interface AbsentRdvBannerProps {
    /**
     * Absences to call back, from GET /api/sdr/absent-rdvs (the rule of
     * app/sdr/meetings/_lib/absence.ts): every month, not only the one shown.
     * Already ordered: client wants a call back first, then oldest.
     */
    items: AbsentToTreat[];
    isError?: boolean;
    onRetry?: () => void;
    retrying?: boolean;
    /** Absences a manager set aside: not the SDR's to call, only counted here. */
    setAsideCount?: number;
    onOpen: (item: AbsentToTreat) => void;
    /** Opens the « Absents » filter: every absence, with its state. */
    onShowAll?: () => void;
    onShowSetAside?: () => void;
}

const COLLAPSED_COUNT = 3;

function ageLabel(iso: string | null): string | null {
    if (!iso) return null;
    const days = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
    if (days === 0) return "aujourd'hui";
    if (days === 1) return "hier";
    return `il y a ${days} j`;
}

function countLabel(n: number): string {
    return n === 1 ? "1 absent à rappeler" : `${n} absents à rappeler`;
}

function setAsideLabel(n: number): string {
    return n === 1
        ? "1 absence mise de côté par un manager (hors de votre file)"
        : `${n} absences mises de côté par un manager (hors de votre file)`;
}

export function AbsentRdvBanner({ items, isError, onRetry, retrying, setAsideCount = 0, onOpen, onShowAll, onShowSetAside }: AbsentRdvBannerProps) {
    const [expanded, setExpanded] = useState(false);

    if (isError) {
        return <LoadError what="les absents à rappeler" onRetry={onRetry} retrying={retrying} />;
    }
    if (items.length === 0) {
        return setAsideCount > 0 && onShowSetAside ? (
            <button type="button" onClick={onShowSetAside} className={cn("rounded-control text-[13px] text-ink-3 hover:text-ink hover:underline", FOCUS_RING)}>
                {setAsideLabel(setAsideCount)}
            </button>
        ) : null;
    }

    const total = items.length;
    const visible = expanded ? items : items.slice(0, COLLAPSED_COUNT);
    const hidden = total - COLLAPSED_COUNT;

    return (
        <section aria-labelledby="absent-banner-title" className="rounded-card border border-transparent bg-danger-soft p-4 shadow-edge sm:p-5">
            <div className="flex items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-control bg-surface text-danger-ink shadow-edge" aria-hidden>
                    <XCircle className="size-4.5" absoluteStrokeWidth />
                </div>
                <div className="min-w-0 flex-1">
                    <h2 id="absent-banner-title" className="text-[14px] font-semibold text-danger-ink tabular-nums">
                        {countLabel(total)}
                    </h2>
                    <p className="text-[12px] text-ink-2">
                        Toutes périodes confondues. Les plus urgents d&apos;abord : ceux que le client veut revoir, puis les plus anciens.
                    </p>
                </div>
                {onShowAll && (
                    <button
                        type="button"
                        onClick={onShowAll}
                        className={cn(
                            "hidden shrink-0 rounded-control border border-transparent bg-surface px-3 py-1.5 text-[13px] font-semibold text-danger-ink shadow-edge transition-colors duration-150 hover:bg-surface-2 active:scale-[0.96] motion-reduce:active:scale-100 sm:inline-flex",
                            FOCUS_RING,
                        )}
                    >
                        Toutes les absences
                    </button>
                )}
            </div>

            <ul className="mt-3 flex flex-col gap-2">
                {visible.map((item) => {
                    const contactName = [item.contact?.firstName, item.contact?.lastName].filter(Boolean).join(" ") || item.company.name;
                    const age = ageLabel(item.rdvDate);
                    return (
                        <li key={item.actionId}>
                            <button
                                type="button"
                                onClick={() => onOpen(item)}
                                className={cn(
                                    "flex w-full flex-col gap-1.5 rounded-panel border border-transparent bg-surface px-3 py-2.5 text-left shadow-edge transition-colors duration-150 hover:bg-surface-2",
                                    FOCUS_RING,
                                )}
                            >
                                <span className="flex items-center gap-3">
                                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-danger-soft text-[12px] font-semibold text-danger-ink" aria-hidden>
                                        {item.contact?.firstName?.[0] ?? item.company.name[0] ?? "?"}{item.contact?.lastName?.[0] ?? ""}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate" title={`${contactName}, ${item.company.name}`}>
                                        <span className="text-[14px] font-semibold text-ink">{contactName}</span>
                                        <span className="ml-2 text-[12px] text-ink-3">{item.company.name}</span>
                                    </span>
                                    {age && <span className="hidden shrink-0 text-[12px] text-ink-3 sm:inline">manqué {age}</span>}
                                    {item.recontact === "YES" ? (
                                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-warning-line bg-warning-soft px-2 py-0.5 text-[12px] font-semibold text-warning-ink">
                                            <RotateCcw className="size-3" absoluteStrokeWidth aria-hidden /> À recontacter
                                        </span>
                                    ) : (
                                        <span className="inline-flex shrink-0 items-center rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[12px] font-semibold text-ink-2">
                                            Recontact possible
                                        </span>
                                    )}
                                    <ArrowRight className="size-3.5 shrink-0 text-ink-3" absoluteStrokeWidth aria-hidden />
                                </span>
                                {/* The comment is the reason the RDV is here: its own full-width line, in full. */}
                                {item.clientNote && (
                                    <span className="ml-10 block whitespace-pre-wrap break-words border-l-2 border-danger-line pl-2.5 text-[12px] italic leading-relaxed text-ink-2">
                                        &ldquo;{item.clientNote}&rdquo;
                                    </span>
                                )}
                            </button>
                        </li>
                    );
                })}
            </ul>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                {hidden > 0 ? (
                    <button
                        type="button"
                        onClick={() => setExpanded((v) => !v)}
                        aria-expanded={expanded}
                        className={cn("inline-flex items-center gap-1 rounded-control text-[13px] font-semibold text-danger-ink hover:underline", FOCUS_RING)}
                    >
                        {expanded ? <ChevronUp className="size-3.5" absoluteStrokeWidth aria-hidden /> : <ChevronDown className="size-3.5" absoluteStrokeWidth aria-hidden />}
                        {expanded ? "Réduire" : hidden === 1 ? "Voir l'autre absent" : `Voir les ${hidden} autres absents`}
                    </button>
                ) : <span />}
                {setAsideCount > 0 && onShowSetAside && (
                    <button type="button" onClick={onShowSetAside} className={cn("rounded-control text-[12px] text-ink-3 hover:text-ink hover:underline", FOCUS_RING)}>
                        {setAsideLabel(setAsideCount)}
                    </button>
                )}
            </div>
        </section>
    );
}
