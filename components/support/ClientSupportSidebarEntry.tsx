"use client";

import { MessageSquare } from "@/components/icons";
import { openClientSupport, useClientSupportUnread } from "@/lib/support/events";
import { cn } from "@/lib/utils";

/** « Contacter l'équipe », a plain row above the profile: opens the support panel. */
export function ClientSupportSidebarEntry({ isExpanded, onOpen }: { isExpanded: boolean; onOpen?: () => void }) {
    const unread = useClientSupportUnread();
    const label = `Contacter l'équipe${unread > 0 ? `, ${unread} message${unread > 1 ? "s" : ""} non lu${unread > 1 ? "s" : ""}` : ""}`;
    return (
        <button
            type="button"
            onClick={() => {
                onOpen?.();
                openClientSupport();
            }}
            aria-label={label}
            aria-haspopup="dialog"
            title={isExpanded ? undefined : label}
            className={cn("cp-nav-item", isExpanded ? "w-full" : "w-9 justify-center")}
        >
            <span className="cp-nav-icon-wrap relative">
                <MessageSquare size={20} strokeWidth={1.75} absoluteStrokeWidth />
                {!isExpanded && unread > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-danger ring-2 ring-surface-2" />}
            </span>
            {isExpanded && (
                <>
                    <span className="min-w-0 flex-1 truncate text-left">Contacter l&apos;équipe</span>
                    {unread > 0 && (
                        <span className="rounded-full bg-danger px-1.5 text-[10.5px] font-semibold leading-4 text-white tabular-nums">{unread > 9 ? "9+" : unread}</span>
                    )}
                </>
            )}
        </button>
    );
}
