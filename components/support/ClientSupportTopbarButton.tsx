"use client";

import { MessageSquare } from "@/components/icons";
import { TopbarButton } from "@/components/layout/Topbar";
import { openClientSupport, useClientSupportUnread } from "@/lib/support/events";

export function ClientSupportTopbarButton() {
    const unread = useClientSupportUnread();
    return (
        <TopbarButton label="Contacter l'équipe" count={unread} aria-haspopup="dialog" onClick={openClientSupport} className="lg:hidden">
            <MessageSquare aria-hidden />
        </TopbarButton>
    );
}
