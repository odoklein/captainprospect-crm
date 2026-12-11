"use client";

import { useId } from "react";
import { AlertTriangle, Ban, Building2, User } from "@/components/icons";
import { FOCUS_RING } from "@/components/ui/recipes";
import { EXCLUSION_DURATIONS, EXCLUSION_REASON_PRESETS } from "@/lib/exclusions/constants";
import { cn } from "@/lib/utils";

export type PanelTarget = "COMPANY" | "CONTACT";

export interface ExclusionPanelState {
    armed: boolean;
    target: PanelTarget;
    reason: string;
    duration: string;
}

export const EMPTY_EXCLUSION_PANEL: ExclusionPanelState = {
    armed: false,
    target: "CONTACT",
    reason: "",
    duration: "permanent",
};

/**
 * Inline "ne plus contacter" block inside the SDR action drawer.
 *
 * Why inline rather than a modal: the SDR is closing a call, and a second
 * dialog is exactly the friction that made everyone fall back to "put a status
 * on it and hope". Pre-armed when the chosen status is a genuine dead end, and
 * always un-checkable — a mis-click must cost one click, not a support ticket.
 */
export function ExclusionActionPanel({
    state,
    onChange,
    companyName,
    contactName,
    statusLabel,
    disabled = false,
}: {
    state: ExclusionPanelState;
    onChange: (next: ExclusionPanelState) => void;
    companyName: string | null;
    contactName?: string | null;
    statusLabel: string;
    disabled?: boolean;
}) {
    const set = (patch: Partial<ExclusionPanelState>) => onChange({ ...state, ...patch });
    const id = useId();
    const reasonMissing = state.reason.trim().length < 3;
    const chip = "transition-[background-color,color,transform] duration-150 active:scale-[0.96] motion-reduce:transition-none";

    return (
        <div
            className={cn(
                "rounded-xl border transition-[background-color,border-color] duration-150",
                state.armed ? "border-red-200 bg-red-50/70" : "border-slate-200 bg-slate-50/60"
            )}
        >
            <label className="flex items-start gap-2.5 p-3 cursor-pointer">
                <input
                    type="checkbox"
                    checked={state.armed}
                    disabled={disabled}
                    onChange={(e) => set({ armed: e.target.checked })}
                    className="mt-0.5 w-4 h-4 accent-red-600 cursor-pointer"
                />
                <span className="min-w-0">
                    <span className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                        Ne plus appeler
                    </span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                        «&nbsp;{statusLabel}&nbsp;» est un statut définitif : retirer la fiche de la prospection, pour
                        de bon. Sans cette case, elle reviendra au prochain import.
                    </span>
                </span>
            </label>

            {state.armed && (
                <div className="px-3 pb-3 space-y-3 border-t border-red-200/70 pt-3">
                    {/* Level */}
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Qui ne plus appeler">
                        {(
                            [
                                { value: "CONTACT" as const, icon: User, label: contactName || "Ce contact" },
                                {
                                    value: "COMPANY" as const,
                                    icon: Building2,
                                    label: `Toute la société${companyName ? ` ${companyName}` : ""}`,
                                },
                            ] as const
                        ).map((option) => {
                            const Icon = option.icon;
                            const active = state.target === option.value;
                            const unavailable = option.value === "CONTACT" && !contactName;
                            return (
                                <button
                                    key={option.value}
                                    type="button"
                                    disabled={unavailable || disabled}
                                    aria-pressed={active}
                                    onClick={() => set({ target: option.value })}
                                    className={cn(
                                        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium",
                                        chip,
                                        FOCUS_RING,
                                        active
                                            ? "border-red-400 bg-white font-semibold text-red-700"
                                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                                        unavailable && "opacity-40 cursor-not-allowed"
                                    )}
                                >
                                    <Icon className="w-3.5 h-3.5" aria-hidden />
                                    {option.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Reason */}
                    <div>
                        <label htmlFor={`${id}-reason`} className="mb-1.5 block text-xs font-semibold text-slate-700">
                            Motif <span className="font-normal text-slate-500">(obligatoire, 3 caractères minimum)</span>
                        </label>
                        <div className="flex flex-wrap gap-1.5 mb-1.5" role="group" aria-label="Motifs fréquents">
                            {EXCLUSION_REASON_PRESETS.slice(0, 4).map((preset) => (
                                <button
                                    key={preset}
                                    type="button"
                                    aria-pressed={state.reason === preset}
                                    disabled={disabled}
                                    onClick={() => set({ reason: preset })}
                                    className={cn(
                                        "rounded-full border px-2.5 py-1 text-[12px]",
                                        chip,
                                        FOCUS_RING,
                                        state.reason === preset
                                            ? "border-ink bg-ink text-surface"
                                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                    )}
                                >
                                    {preset}
                                </button>
                            ))}
                        </div>
                        <input
                            id={`${id}-reason`}
                            type="text"
                            value={state.reason}
                            disabled={disabled}
                            onChange={(e) => set({ reason: e.target.value.slice(0, 500) })}
                            placeholder="Ex. : ne souhaite plus être contacté"
                            aria-invalid={reasonMissing}
                            aria-describedby={reasonMissing ? `${id}-reason-error` : undefined}
                            className={cn(
                                "w-full rounded-lg border px-3 py-2 text-sm bg-white transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-4",
                                reasonMissing
                                    ? "border-red-300 focus:border-red-400 focus:ring-red-500/15"
                                    : "border-slate-200 focus:border-primary-400 focus:ring-primary-500/12"
                            )}
                        />
                    </div>

                    {/* Duration */}
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Durée">
                        {EXCLUSION_DURATIONS.map((option) => (
                            <button
                                key={option.value}
                                type="button"
                                aria-pressed={state.duration === option.value}
                                disabled={disabled}
                                onClick={() => set({ duration: option.value })}
                                className={cn(
                                    "rounded-lg border px-2.5 py-1 text-xs",
                                    chip,
                                    FOCUS_RING,
                                    state.duration === option.value
                                        ? "border-primary-400 bg-white text-primary-700 font-semibold"
                                        : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                                )}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>

                    {state.target === "COMPANY" && (
                        <p className="flex items-start gap-2 text-[11px] text-amber-800">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />
                            Tous les contacts de cette société sortiront des files d&apos;appel et leurs séquences
                            email seront arrêtées.
                        </p>
                    )}

                    {reasonMissing && (
                        <p id={`${id}-reason-error`} className="flex items-center gap-1.5 text-[12px] font-medium text-danger-ink">
                            <Ban className="w-3.5 h-3.5" aria-hidden />
                            Un motif est requis pour enregistrer l&apos;exclusion.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
