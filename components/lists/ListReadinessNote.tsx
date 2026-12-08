"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Headphones } from "@/components/icons";
import { useToast } from "@/components/ui";
import type { ListReadiness } from "@/lib/lists/readiness";
import { cn } from "@/lib/utils";
import { api } from "./import/api";
import { TEXT_ACTION } from "./import/parts";

interface Blocker {
    text: string;
    action: string;
    href: string;
}

/** What keeps the list out of the SDR queue, each with the page that fixes it. */
function blockersOf(r: ListReadiness): Blocker[] {
    const mission = (tab: string) => `/manager/missions/${r.missionId}?tab=${tab}`;
    const out: Blocker[] = [];
    if (!r.missionActive) out.push({ text: `La mission ${r.missionName} n'est pas active.`, action: "Ouvrir la mission", href: mission("general") });
    if (!r.hasCampaign) out.push({ text: "Aucune stratégie active ne couvre cette liste.", action: "Voir les stratégies", href: mission("strategy") });
    if (r.sdrs.length === 0) out.push({ text: "Aucun SDR n'est affecté à la mission.", action: "Affecter un SDR", href: mission("equipe") });
    return out;
}

function seenBy(names: string[]): string {
    const shown = names.slice(0, 3);
    const more = names.length - shown.length;
    const list = more > 0 ? `${shown.join(", ")} et ${more} ${more > 1 ? "autres" : "autre"}` : new Intl.ListFormat("fr").format(shown);
    return `${list} ${names.length > 1 ? "voient" : "voit"} cette liste dans la file d'appels.`;
}

export const isCallable = (r: ListReadiness) => r.listActive && blockersOf(r).length === 0;

/** Who can call this list, or what to fix so that somebody can. */
export function ListReadinessNote({
    listId,
    readiness,
    onActivated,
    className,
}: {
    listId: string;
    readiness: ListReadiness;
    onActivated: () => void;
    className?: string;
}) {
    const [busy, setBusy] = useState(false);
    const { error } = useToast();
    const link = cn(TEXT_ACTION, "text-warning-ink underline");

    const activate = async () => {
        setBusy(true);
        try {
            await api(`/api/lists/${listId}`, { method: "PATCH", json: { isActive: true } });
            onActivated();
        } catch (e) {
            error("La liste n'a pas pu être activée", e instanceof Error ? e.message : undefined);
        } finally {
            setBusy(false);
        }
    };

    if (isCallable(readiness)) {
        return (
            <p className={cn("flex items-start gap-2 text-[13px] leading-relaxed text-ink-2", className)}>
                <Headphones className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
                {seenBy(readiness.sdrs.map((s) => s.name))}
            </p>
        );
    }
    return (
        <div className={cn("flex items-start gap-2 rounded-panel bg-warning-soft px-4 py-3 text-[13px] leading-relaxed text-warning-ink", className)}>
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="min-w-0">
                <p className="font-semibold">Les SDR ne voient pas cette liste.</p>
                <ul className="mt-1 space-y-1">
                    {!readiness.listActive && (
                        <li>
                            La liste est désactivée.{" "}
                            <button type="button" onClick={activate} disabled={busy} className={link}>
                                {busy ? "Activation" : "L'activer"}
                            </button>
                        </li>
                    )}
                    {blockersOf(readiness).map((b) => (
                        <li key={b.text}>
                            {b.text}{" "}
                            <Link href={b.href} className={link}>
                                {b.action}
                            </Link>
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}
