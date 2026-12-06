"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpenText, Eye, Loader2, PenLine } from "@/components/icons";
import { Button, useToast } from "@/components/ui";
import { cn } from "@/lib/utils";
import { BriefText, briefUpdatedLabel, missionBriefKey, type MissionBriefPayload } from "./BriefText";

// ============================================
// Manager side of the mission brief: one large card at the top of the mission
// page. Read mode shows the brief as SDRs see it; « Modifier » turns it into a
// plain text area (Ctrl+Entrée saves, Échap cancels).
// ============================================

const STARTER = `# L'offre en une phrase
Ce que le client vend, pour qui, et pourquoi maintenant.

# Qui appeler
- Fonctions visées :
- Taille / secteur :
- À éviter :

# Le pitch
1. Accroche :
2. Question de découverte :
3. Proposition de RDV :

# Objections fréquentes
- « Pas le temps » →
- « Déjà un prestataire » →

# Prendre le RDV
Avec qui, quelle durée, ce qu'il faut noter avant de valider.`;

export function MissionBriefEditor({ missionId, className }: { missionId: string; className?: string }) {
    const queryClient = useQueryClient();
    const { success, error: showError } = useToast();
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState("");
    const [preview, setPreview] = useState(false);
    const areaRef = useRef<HTMLTextAreaElement>(null);

    const { data, isLoading } = useQuery<MissionBriefPayload>({
        queryKey: missionBriefKey(missionId),
        queryFn: async () => {
            const res = await fetch(`/api/missions/${missionId}/brief`);
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Brief indisponible");
            return json.data as MissionBriefPayload;
        },
    });

    const save = useMutation({
        mutationFn: async (brief: string) => {
            const res = await fetch(`/api/missions/${missionId}/brief`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ brief }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Enregistrement impossible");
            return json.data as MissionBriefPayload;
        },
        onSuccess: (payload) => {
            queryClient.setQueryData(missionBriefKey(missionId), payload);
            setEditing(false);
            setPreview(false);
            success("Brief enregistré", payload.brief ? "Les SDR de la mission le voient dès maintenant." : "Le brief a été vidé.");
        },
        onError: (err: Error) => showError("Brief non enregistré", err.message),
    });

    const brief = data?.brief ?? "";
    const updated = briefUpdatedLabel(data?.updatedAt ?? null, data?.updatedBy ?? null);
    const dirty = draft.trim() !== brief.trim();

    const startEditing = (seed?: string) => {
        setDraft(seed ?? brief);
        setPreview(false);
        setEditing(true);
    };

    // Focus the text and grow it to its content when editing starts.
    useEffect(() => {
        if (!editing || preview) return;
        const el = areaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
    }, [editing, preview]);
    useEffect(() => {
        const el = areaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(Math.max(el.scrollHeight, 280), 720)}px`;
    }, [draft, editing, preview]);

    const cancel = () => {
        if (dirty && !confirm("Abandonner les modifications du brief ?")) return;
        setEditing(false);
        setPreview(false);
    };

    return (
        <section className={cn("rounded-card border border-transparent bg-surface shadow-edge", className)} aria-labelledby="mission-brief-title">
            <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line-subtle px-6 py-5">
                <div className="min-w-0 flex-1">
                    <h3 id="mission-brief-title" className="text-[16px] font-semibold tracking-[-0.01em] text-ink">
                        Brief SDR
                    </h3>
                    <p className="mt-0.5 text-[13px] text-ink-3 text-pretty">
                        {updated ?? "Ce que les SDR lisent avant d'appeler. Ils le retrouvent sur leur page d'appel."}
                    </p>
                </div>
                {editing ? (
                    <div className="flex items-center gap-2">
                        <Button variant="ghost" size="sm" onClick={() => setPreview((v) => !v)} className="gap-1.5">
                            {preview ? <PenLine size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden /> : <Eye size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />}
                            {preview ? "Écrire" : "Aperçu"}
                        </Button>
                        <Button variant="secondary" size="sm" onClick={cancel} disabled={save.isPending}>
                            Annuler
                        </Button>
                        <Button variant="primary" size="sm" onClick={() => save.mutate(draft)} disabled={!dirty || save.isPending} className="gap-1.5">
                            {save.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                            Enregistrer
                        </Button>
                    </div>
                ) : (
                    brief && (
                        <Button variant="secondary" size="sm" onClick={() => startEditing()} className="gap-1.5">
                            <PenLine size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                            Modifier
                        </Button>
                    )
                )}
            </header>

            <div className="px-6 py-6">
                {isLoading ? (
                    <div className="space-y-2" aria-label="Chargement du brief">
                        <div className="h-3 w-2/3 animate-pulse rounded bg-surface-3" />
                        <div className="h-3 w-1/2 animate-pulse rounded bg-surface-3" />
                        <div className="h-3 w-3/5 animate-pulse rounded bg-surface-3" />
                    </div>
                ) : editing ? (
                    preview ? (
                        draft.trim() ? <BriefText text={draft} /> : <p className="text-[14px] text-ink-3">Rien à afficher pour l&apos;instant.</p>
                    ) : (
                        <div className="space-y-2">
                            <textarea
                                ref={areaRef}
                                value={draft}
                                onChange={(e) => setDraft(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && dirty) {
                                        e.preventDefault();
                                        save.mutate(draft);
                                    }
                                    if (e.key === "Escape") {
                                        e.preventDefault();
                                        cancel();
                                    }
                                }}
                                aria-label="Texte du brief"
                                placeholder="L'offre, la cible, le pitch, les objections, comment prendre le RDV…"
                                className="w-full resize-none rounded-panel border border-line bg-surface-2/40 px-4 py-3 font-[inherit] text-[14px] leading-relaxed text-ink placeholder:text-ink-4 focus:border-primary-400 focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary-500/12"
                            />
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-ink-3">
                                {[
                                    ["# Titre", "un titre"],
                                    ["- point", "une liste"],
                                    ["1. étape", "des étapes"],
                                    ["**mot**", "du gras"],
                                ].map(([code, what]) => (
                                    <span key={code} className="inline-flex items-center gap-1.5">
                                        <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-ink-2">{code}</code>
                                        {what}
                                    </span>
                                ))}
                                <span className="ml-auto">
                                    <kbd className="font-sans font-semibold text-ink-2">Ctrl+Entrée</kbd> pour enregistrer
                                </span>
                            </div>
                        </div>
                    )
                ) : brief ? (
                    <BriefText text={brief} className="max-w-3xl" />
                ) : (
                    <div className="flex flex-col items-start gap-4 rounded-panel border border-dashed border-line px-6 py-7">
                        <BookOpenText size={24} strokeWidth={1.5} absoluteStrokeWidth className="text-ink-4" aria-hidden />
                        <div>
                            <p className="text-[15px] font-semibold text-ink">Pas encore de brief pour cette mission</p>
                            <p className="mt-1 max-w-[52ch] text-[14px] text-ink-3 text-pretty">
                                Écrivez ici tout ce qu&apos;un SDR doit savoir avant son premier appel.
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button variant="primary" size="sm" onClick={() => startEditing("")} className="gap-1.5">
                                <PenLine size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                                Écrire le brief
                            </Button>
                            <Button variant="secondary" size="sm" onClick={() => startEditing(STARTER)}>
                                Partir d&apos;un modèle
                            </Button>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
}
