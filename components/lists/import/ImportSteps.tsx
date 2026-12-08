import { Check } from "@/components/icons";
import { cn } from "@/lib/utils";

export const IMPORT_STEPS = ["Fichier", "Vérifier", "Appeler"] as const;

/** Where we are: three steps, the past ones ticked. On phones, « 2 sur 3 ». */
export function ImportSteps({ current }: { current: 0 | 1 | 2 }) {
    return (
        <>
            <p className="text-[12px] font-medium tabular-nums text-ink-3 sm:hidden">
                Étape {current + 1} sur {IMPORT_STEPS.length}
            </p>
            <ol className="hidden items-center gap-2 sm:flex" aria-label="Étapes de l'import">
                {IMPORT_STEPS.map((label, i) => {
                    const done = i < current;
                    const now = i === current;
                    return (
                        <li key={label} aria-current={now ? "step" : undefined} className="flex items-center gap-2">
                            {i > 0 && <span className={cn("h-px w-5", i <= current ? "bg-primary" : "bg-line-strong")} aria-hidden />}
                            <span
                                className={cn(
                                    "inline-flex size-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
                                    done || now ? "bg-primary text-primary-fg" : "bg-surface-3 text-ink-3",
                                )}
                                aria-hidden
                            >
                                {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
                            </span>
                            <span className={cn("text-[12.5px]", now ? "font-medium text-ink" : "text-ink-3")}>
                                {label}
                                {done && <span className="sr-only"> (fait)</span>}
                            </span>
                        </li>
                    );
                })}
            </ol>
        </>
    );
}
