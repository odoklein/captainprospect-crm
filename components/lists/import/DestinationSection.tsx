"use client";

import type { RefObject } from "react";
import Link from "next/link";
import { Checkbox, Input, SegmentedControl } from "@/components/ui";
import type { Destination, ListOption, MissionOption } from "./api";
import { MissionChoice } from "../MissionChoice";
import { Choice, PanelSection, TEXT_ACTION } from "./parts";
import { plural } from "./source";

/** Where the prospects go: a mission, then a new list or one it already has. */
export function DestinationSection({
    value,
    onChange,
    mode,
    onMode,
    missions,
    missionsFailed,
    lists,
    errors,
    missionRef,
    nameRef,
    listRef,
}: {
    value: Destination;
    onChange: (next: Destination) => void;
    mode: "new" | "existing";
    onMode: (mode: "new" | "existing") => void;
    missions: MissionOption[] | undefined;
    missionsFailed: boolean;
    lists: ListOption[] | undefined;
    errors: { mission?: string; name?: string; list?: string };
    missionRef: RefObject<HTMLSelectElement | null>;
    nameRef: RefObject<HTMLInputElement | null>;
    listRef: RefObject<HTMLSelectElement | null>;
}) {
    const open = (lists ?? []).filter((l) => !l.isArchived || l.id === value.listId);
    const chosen = open.find((l) => l.id === value.listId);
    const typed = value.name.trim().toLowerCase();
    const sameName = mode === "new" && typed ? open.find((l) => l.name.trim().toLowerCase() === typed) : undefined;

    return (
        <PanelSection title="Destination">
            <div className="space-y-3">
                <MissionChoice
                    ref={missionRef}
                    missions={missions}
                    failed={missionsFailed}
                    value={value.missionId}
                    error={errors.mission}
                    onChange={(missionId) => onChange({ ...value, missionId, listId: "", replace: false })}
                />

                {(open.length > 0 || mode === "existing") && (
                    <SegmentedControl
                        fullWidth
                        ariaLabel="Liste de destination"
                        value={mode}
                        onChange={(m) => {
                            onMode(m);
                            if (m === "new") onChange({ ...value, listId: "", replace: false });
                        }}
                        options={[
                            { value: "new", label: "Nouvelle liste" },
                            { value: "existing", label: "Liste existante" },
                        ]}
                    />
                )}

                {mode === "new" ? (
                    <div>
                        <Input
                            ref={nameRef}
                            label="Nom de la liste"
                            value={value.name}
                            maxLength={120}
                            autoComplete="off"
                            error={errors.name}
                            onChange={(e) => onChange({ ...value, name: e.target.value })}
                            className="h-10 text-base sm:h-9 sm:text-[13px]"
                        />
                        {sameName && (
                            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-3">
                                Une liste porte déjà ce nom.{" "}
                                <button
                                    type="button"
                                    className={TEXT_ACTION}
                                    onClick={() => {
                                        onMode("existing");
                                        onChange({ ...value, listId: sameName.id });
                                    }}
                                >
                                    Ajouter dedans
                                </button>
                            </p>
                        )}
                    </div>
                ) : (
                    <>
                        <Choice
                            ref={listRef}
                            label="Liste"
                            value={value.listId}
                            muted={!value.listId}
                            disabled={!lists}
                            error={errors.list}
                            onChange={(e) => onChange({ ...value, listId: e.target.value })}
                            hint={
                                chosen?.stats?.reach && (
                                    <>
                                        {plural(chosen.stats.reach.prospects, "prospect")} dedans aujourd&apos;hui.{" "}
                                        <Link href={`/manager/lists/${chosen.id}`} target="_blank" className={TEXT_ACTION}>
                                            Ouvrir dans un onglet
                                        </Link>
                                    </>
                                )
                            }
                        >
                            <option value="">{lists ? "Choisir une liste" : value.missionId ? "Chargement des listes" : "Choisissez d'abord la mission"}</option>
                            {open.map((l) => (
                                <option key={l.id} value={l.id}>
                                    {l.name}
                                </option>
                            ))}
                        </Choice>
                        {chosen && (
                            <Checkbox
                                checked={value.replace}
                                onChange={(e) => onChange({ ...value, replace: e.target.checked })}
                                label={<span className="text-[13px]">Remplacer son contenu</span>}
                                description="La liste actuelle est archivée avec son historique d'appels. Une nouvelle repart de ce fichier."
                            />
                        )}
                    </>
                )}
            </div>
        </PanelSection>
    );
}
