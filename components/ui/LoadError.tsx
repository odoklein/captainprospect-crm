"use client";

// ============================================
// LOAD ERROR — what a list or a page shows when its data did not load.
// Never an empty state: « Aucun rendez-vous » after a failed request tells the
// SDR there is nothing to do. Says what failed and offers one way out.
// ============================================

import { RefreshCw } from "@/components/icons";
import { cn } from "@/lib/utils";
import Button from "./Button";

export function LoadError({
    what,
    onRetry,
    retrying = false,
    className,
    variant = "card",
}: {
    /** What did not load, as a noun phrase: « vos rendez-vous », « la liste ». */
    what: string;
    onRetry?: () => void;
    retrying?: boolean;
    className?: string;
    /** card: standalone block; inline: inside an existing card or list. */
    variant?: "card" | "inline";
}) {
    return (
        <div
            role="alert"
            className={cn(
                "px-6 text-center",
                variant === "card" ? "rounded-card border border-transparent bg-surface py-12 shadow-edge" : "py-10",
                className,
            )}
        >
            <p className="text-[14px] font-semibold text-ink text-balance">Impossible de charger {what}</p>
            <p className="mx-auto mt-1 max-w-[44ch] text-[13px] text-ink-3 text-pretty">
                Vérifiez votre connexion, puis réessayez. Si cela continue, prévenez votre manager.
            </p>
            {onRetry && (
                <Button variant="secondary" className="mt-4 gap-2" onClick={onRetry} disabled={retrying}>
                    <RefreshCw className={cn("size-4", retrying && "animate-spin motion-reduce:animate-none")} aria-hidden />
                    Réessayer
                </Button>
            )}
        </div>
    );
}

export default LoadError;
