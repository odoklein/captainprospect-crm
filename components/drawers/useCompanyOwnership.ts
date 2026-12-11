"use client";

// Anti-doublon d'appels (lib/ownership), on the prospect pane: while a company
// is open its technical lock is held (renewed every 30 s and when the tab comes
// back), and freed when the pane closes or moves to another company. The answer
// tells the pane whether it may call and save, or only read: another SDR owns
// the company or is working it, or it is HS. Renewing also catches an HS set by
// a teammate on a fiche that was already open. The server checks again on every
// call and every save: this is only what the screen shows.

import { useCallback, useEffect, useRef, useState } from "react";

export interface PaneOwnership {
    status: string;
    version: number;
    ownerId: string | null;
    ownerName: string | null;
    mine: boolean;
    blocked: boolean;
    lockedByOther: string | null;
    primaryContactId: string | null;
}

const RENEW_MS = 30_000;

export function useCompanyOwnership({ companyId, contactId, enabled }: { companyId: string | null | undefined; contactId: string | null | undefined; enabled: boolean }) {
    const [view, setView] = useState<PaneOwnership | null>(null);
    const [refusal, setRefusal] = useState<string | null>(null);
    const contactRef = useRef(contactId);
    contactRef.current = contactId;

    useEffect(() => {
        setView(null);
        setRefusal(null);
        if (!enabled || !companyId) return;
        let stopped = false;
        const url = `/api/sdr/companies/${encodeURIComponent(companyId)}/claim`;

        const renew = async () => {
            const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ contactId: contactRef.current ?? null }),
            }).catch(() => null);
            if (!res || stopped) return;
            const json = await res.json().catch(() => null);
            if (stopped || !json) return;
            if (json.success) {
                setView(json.data?.ownership ?? null);
                setRefusal(null);
            } else if (res.status === 409 || res.status === 403) {
                setView(json.ownership ?? null);
                setRefusal(json.error ?? "Société indisponible pour vous en ce moment.");
            }
            // 404 and network errors: nothing to show, the server still guards the call.
        };

        void renew();
        const timer = window.setInterval(renew, RENEW_MS);
        const onVisible = () => {
            if (document.visibilityState === "visible") void renew();
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            stopped = true;
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
            // keepalive: still sent when the tab is closing.
            void fetch(url, { method: "DELETE", keepalive: true }).catch(() => undefined);
        };
    }, [companyId, enabled]);

    /** A save answered with the company's new state (or a refusal carrying it). */
    const absorb = useCallback((next: PaneOwnership | null | undefined, error?: string | null) => {
        if (next) setView(next);
        if (error !== undefined) setRefusal(error);
    }, []);

    /** Why calling and saving are off; null when the SDR may work the company. */
    const blockedReason = refusal ?? (view?.blocked ? "Société hors cible : tous ses contacts sont bloqués." : null);

    return { view, blockedReason, absorb };
}
