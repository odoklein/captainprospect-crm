"use client";

import { useQuery } from "@tanstack/react-query";
import { CalendarX, RotateCcw } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * Red banner at the top of the action drawer when the client reported this
 * prospect absent: the SDR reads it before calling, whatever page they came
 * from. It disappears on its own once the RDV is booked again (the absence is
 * archived and the RDV is back under "À venir").
 */

export const ABSENT_RDV_ALERT_QUERY_KEY = ["absent-rdv-target"] as const;

interface AbsentTarget {
    actionId: string;
    rdvDate: string | null;
    reportedAt: string;
    recontactRequested: "YES" | "NO" | "MAYBE";
    clientNote: string | null;
    source: "PORTAL_CLIENT" | "PORTAL_COMMERCIAL" | "MANAGER" | "MANAGER_MANUAL" | null;
    missionName: string | null;
    bookedBy: string | null;
}

const RECONTACT: Record<AbsentTarget["recontactRequested"], { label: string; className: string }> = {
    YES: { label: "À recontacter", className: "bg-danger text-white" },
    MAYBE: { label: "Recontact possible", className: "bg-surface text-danger-ink ring-1 ring-inset ring-danger-line" },
    NO: { label: "Ne pas recontacter", className: "bg-ink text-surface" },
};

const SOURCE: Record<NonNullable<AbsentTarget["source"]>, string> = {
    PORTAL_CLIENT: "le client",
    PORTAL_COMMERCIAL: "le commercial",
    MANAGER: "un manager",
    MANAGER_MANUAL: "un manager",
};

const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function AbsentRdvAlert({ contactId, companyId }: { contactId?: string | null; companyId?: string | null }) {
    const { data } = useQuery({
        queryKey: [...ABSENT_RDV_ALERT_QUERY_KEY, contactId ?? null, contactId ? null : companyId ?? null],
        enabled: Boolean(contactId || companyId),
        staleTime: 30_000,
        queryFn: async (): Promise<AbsentTarget | null> => {
            const qs = contactId ? `contactId=${encodeURIComponent(contactId)}` : `companyId=${encodeURIComponent(companyId!)}`;
            const res = await fetch(`/api/sdr/absent-rdvs/target?${qs}`);
            const json = await res.json().catch(() => null);
            return json?.success ? (json.data as AbsentTarget | null) : null;
        },
    });

    if (!data) return null;
    const recontact = RECONTACT[data.recontactRequested];
    const reporter = data.source ? SOURCE[data.source] : null;

    return (
        <section
            role="alert"
            aria-label="RDV absent"
            className="overflow-hidden rounded-panel border border-transparent bg-danger-soft shadow-edge"
        >
            <div className="flex items-start gap-3 px-4 py-3.5">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-control bg-danger text-white" aria-hidden>
                    <CalendarX className="size-4.5" absoluteStrokeWidth />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[14px] font-semibold text-danger-ink">RDV absent</h3>
                        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold", recontact.className)}>
                            {data.recontactRequested === "YES" && <RotateCcw className="size-3" absoluteStrokeWidth aria-hidden />}
                            {recontact.label}
                        </span>
                    </div>
                    <p className="text-[12px] leading-relaxed text-danger-ink">
                        {data.rdvDate ? <>Absent au RDV du <span className="font-semibold">{fmt(data.rdvDate)}</span></> : "Absent au RDV"}
                        {reporter && <>, signalé par {reporter} le {fmt(data.reportedAt)}</>}
                    </p>
                    {(data.missionName || data.bookedBy) && (
                        <p className="text-[12px] text-ink-2">
                            {[data.missionName, data.bookedBy && `RDV pris par ${data.bookedBy}`].filter(Boolean).join(", ")}
                        </p>
                    )}
                </div>
            </div>

            {data.clientNote && (
                <p className="mx-4 mb-3 whitespace-pre-wrap break-words rounded-control bg-surface px-3 py-2 text-[12px] italic leading-relaxed text-ink-2 shadow-edge">
                    « {data.clientNote} »
                </p>
            )}

            {data.recontactRequested !== "NO" && (
                <p className="bg-surface/60 px-4 py-2 text-[12px] text-ink-2">
                    Reprenez un RDV via « RDV planifié » : le même RDV est replanifié et repasse « À venir », sans passer par le SAS.
                </p>
            )}
        </section>
    );
}
