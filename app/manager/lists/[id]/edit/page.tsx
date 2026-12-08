"use client";

import { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, useToast } from "@/components/ui";
import { api } from "@/components/lists/import/api";
import { ListForm, ListFormPage, type ListFormValues } from "@/components/lists/ListForm";
import { EmptyBlock, PRIMARY_CONTROL } from "@/components/workspace/Workspace";

// /manager/lists/[id]/edit — name, mission, origin, and whether the SDRs see it.

interface EditableList extends Omit<ListFormValues, "source"> {
    source: string | null;
    isActive: boolean;
    queueCooldownEnabled: boolean;
    mission: { id: string; name: string };
}

export default function EditListPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const router = useRouter();
    const queries = useQueryClient();
    const { success } = useToast();
    const { data: list, isError, error, refetch } = useQuery({
        queryKey: ["list", id, "edit"],
        queryFn: () => api<EditableList>(`/api/lists/${id}`),
        // Never under the manager's hands: a refresh would not reach the open form anyway.
        staleTime: Infinity,
        gcTime: 0,
        refetchOnWindowFocus: false,
    });
    const back = { href: `/manager/lists/${id}`, label: "Retour à la liste" };

    const save = async (values: ListFormValues) => {
        // Only what changed: the other settings may have moved elsewhere meanwhile.
        const before: ListFormValues = { ...list!, source: list!.source ?? "" };
        const patch: Record<string, unknown> = {};
        for (const key of ["name", "missionId", "type", "source", "isActive", "queueCooldownEnabled"] as const) {
            if (values[key] !== before[key]) patch[key] = key === "source" ? values.source || null : values[key];
        }
        if (Object.keys(patch).length > 0) {
            await api(`/api/lists/${id}`, { method: "PATCH", json: patch });
            void queries.invalidateQueries({ queryKey: ["list", id] });
            void queries.invalidateQueries({ queryKey: ["manager", "lists"] });
            success("Liste enregistrée", values.name);
        }
        router.push(back.href);
    };

    return (
        <ListFormPage title="Modifier la liste" subtitle={list?.name} back={back}>
            {list ? (
                <ListForm
                    initial={{
                        name: list.name,
                        missionId: list.missionId,
                        type: list.type,
                        source: list.source ?? "",
                        isActive: list.isActive,
                        queueCooldownEnabled: list.queueCooldownEnabled,
                    }}
                    mission={list.mission}
                    submitLabel="Enregistrer"
                    cancelHref={back.href}
                    onSubmit={save}
                />
            ) : isError ? (
                <EmptyBlock
                    title="Cette liste n'a pas pu être ouverte"
                    body={error.message}
                    action={
                        <>
                            <Button size="sm" variant="secondary" onClick={() => refetch()}>
                                Réessayer
                            </Button>
                            <Link href="/manager/lists" className={PRIMARY_CONTROL}>
                                Voir toutes les listes
                            </Link>
                        </>
                    }
                />
            ) : (
                <div className="mx-auto w-full max-w-[680px] px-4 py-5 sm:px-6 sm:py-8" role="status" aria-label="Chargement de la liste">
                    <div className="h-[420px] animate-pulse rounded-2xl bg-surface motion-reduce:animate-none" />
                </div>
            )}
        </ListFormPage>
    );
}
