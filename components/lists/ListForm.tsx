"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "@/components/icons";
import { Button, Input, Switch } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { ICON_CONTROL, WorkspaceFrame, WorkspaceHeader, WorkspaceMain } from "@/components/workspace/Workspace";
import { useBrand } from "@/lib/brand/client";
import { cn } from "@/lib/utils";
import { ChoiceRow } from "./import/parts";
import { MissionChoice, useMissionOptions } from "./MissionChoice";

export interface ListFormValues {
    name: string;
    missionId: string;
    type: "SUZALI" | "CLIENT" | "MIXED";
    source: string;
    /** Existing lists only. */
    isActive?: boolean;
    queueCooldownEnabled?: boolean;
}

/** The frame of the two list forms: named way back, one column, the actions always in view. */
export function ListFormPage({ title, subtitle, back, children }: { title: string; subtitle?: string; back: { href: string; label: string }; children: ReactNode }) {
    return (
        <WorkspaceFrame>
            <WorkspaceMain>
                <WorkspaceHeader
                    leading={
                        <Link href={back.href} className={ICON_CONTROL} aria-label={back.label} title={back.label}>
                            <ArrowLeft className="size-4" aria-hidden />
                        </Link>
                    }
                    title={title}
                    subtitle={subtitle}
                />
                {children}
            </WorkspaceMain>
        </WorkspaceFrame>
    );
}

/** Create or edit a list. Answers on submit: the first field to fix takes the focus. */
export function ListForm({
    initial,
    mission,
    submitLabel,
    cancelHref,
    onSubmit,
    aside,
}: {
    initial: ListFormValues;
    /** The mission an existing list belongs to. */
    mission?: { id: string; name: string };
    submitLabel: string;
    cancelHref: string;
    /** Throws with a message to show when the server refuses. */
    onSubmit: (values: ListFormValues) => Promise<void>;
    aside?: ReactNode;
}) {
    const brand = useBrand();
    const missions = useMissionOptions();
    const [values, setValues] = useState(initial);
    const [tried, setTried] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const nameRef = useRef<HTMLInputElement>(null);
    const missionRef = useRef<HTMLSelectElement>(null);
    const typeName = useId();
    const set = (patch: Partial<ListFormValues>) => setValues((v) => ({ ...v, ...patch }));

    const changed = (Object.keys(initial) as (keyof ListFormValues)[]).some((k) => values[k] !== initial[k]);
    const editing = Boolean(mission);
    useEffect(() => {
        if (!changed || saving) return;
        const warn = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [changed, saving]);

    const errors = {
        name: values.name.trim() ? undefined : "Donnez un nom à la liste.",
        mission: values.missionId ? undefined : "Choisissez la mission de cette liste.",
    };

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setTried(true);
        if (errors.name) return nameRef.current?.focus();
        if (errors.mission) return missionRef.current?.focus();
        setSaving(true);
        setError(null);
        try {
            await onSubmit({ ...values, name: values.name.trim(), source: values.source.trim() });
        } catch (err) {
            setError(err instanceof Error ? err.message : "L'enregistrement n'a pas abouti. Réessayez.");
            setSaving(false);
        }
    };

    return (
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto w-full max-w-[680px] space-y-4 px-4 py-5 sm:px-6 sm:py-8">
                    {aside}
                    <section className={cn(BOARD_CARD, "space-y-5 p-4 sm:p-6")} aria-label="La liste">
                        <Input
                            ref={nameRef}
                            label="Nom de la liste"
                            value={values.name}
                            maxLength={120}
                            autoComplete="off"
                            autoFocus={!editing}
                            error={tried ? errors.name : undefined}
                            onChange={(e) => set({ name: e.target.value })}
                            className="h-10 text-base sm:h-9 sm:text-[13px]"
                        />
                        <MissionChoice
                            ref={missionRef}
                            missions={missions.data}
                            failed={missions.isError}
                            value={values.missionId}
                            current={mission}
                            onChange={(missionId) => set({ missionId })}
                            error={tried ? errors.mission : undefined}
                            hint={mission && values.missionId && values.missionId !== mission.id ? `Les SDR de ${mission.name} ne verront plus cette liste. Ceux de la nouvelle mission prennent le relais.` : undefined}
                        />
                        <fieldset>
                            <legend className="mb-1.5 text-[13px] font-medium text-ink-2">D&apos;où viennent les prospects</legend>
                            <div className="grid gap-1 rounded-[14px] bg-surface-2 p-1">
                                <ChoiceRow name={typeName} checked={values.type === "CLIENT"} onSelect={() => set({ type: "CLIENT" })} title="Du client" body="Un fichier qu'il nous a donné." />
                                <ChoiceRow name={typeName} checked={values.type === "SUZALI"} onSelect={() => set({ type: "SUZALI" })} title={`De ${brand.companyShortName}`} body="Des sociétés trouvées et complétées par nos soins." />
                                <ChoiceRow name={typeName} checked={values.type === "MIXED"} onSelect={() => set({ type: "MIXED" })} title="Des deux" body="Le fichier du client, complété par nos recherches." />
                            </div>
                        </fieldset>
                        <Input
                            label="Outil ou fichier d'origine (facultatif)"
                            hint="Par exemple Apollo, Google Maps ou un salon."
                            value={values.source}
                            maxLength={120}
                            autoComplete="off"
                            onChange={(e) => set({ source: e.target.value })}
                            className="h-10 text-base sm:h-9 sm:text-[13px]"
                        />
                    </section>

                    {values.isActive !== undefined && (
                        <section className={cn(BOARD_CARD, "divide-y divide-line-subtle px-4 sm:px-6")} aria-label="Les appels">
                            <Switch
                                className="py-4"
                                checked={values.isActive}
                                onChange={(isActive) => set({ isActive })}
                                label={<span className="text-[13px]">Visible par les SDR</span>}
                                description="Désactivée, la liste sort de leur file d'appels. Rien n'est supprimé."
                            />
                            {values.queueCooldownEnabled !== undefined && (
                                <Switch
                                    className="py-4"
                                    checked={values.queueCooldownEnabled}
                                    onChange={(queueCooldownEnabled) => set({ queueCooldownEnabled })}
                                    label={<span className="text-[13px]">Attendre 24 h entre deux appels</span>}
                                    description="Un prospect déjà appelé revient dans la file le lendemain, pas avant."
                                />
                            )}
                        </section>
                    )}
                </div>
            </div>

            <div className="shrink-0 border-t border-line bg-surface py-3">
                <div className="mx-auto w-full max-w-[680px] px-4 sm:px-6">
                    <div role="alert">{error && <p className="mb-2 text-right text-[13px] font-medium text-danger-ink">{error}</p>}</div>
                    <div className="flex items-center justify-end gap-2">
                        {editing && !changed && <p className="mr-2 hidden text-[13px] text-ink-3 sm:block">Aucun changement</p>}
                        <Link
                            href={cancelHref}
                            className="inline-flex h-10 items-center rounded-control px-4 text-sm font-semibold text-ink-2 transition-colors duration-150 hover:bg-surface-3 hover:text-ink"
                        >
                            Annuler
                        </Link>
                        <Button type="submit" isLoading={saving}>
                            {submitLabel}
                        </Button>
                    </div>
                </div>
            </div>
        </form>
    );
}
