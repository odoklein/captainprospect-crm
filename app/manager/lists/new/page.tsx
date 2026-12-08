"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui";
import { api } from "@/components/lists/import/api";
import { TEXT_ACTION } from "@/components/lists/import/parts";
import { ListForm, ListFormPage, type ListFormValues } from "@/components/lists/ListForm";

// /manager/lists/new — an empty list. With a file at hand, the import makes the
// list itself. ?missionId= chooses the mission.

export default function NewListPage() {
    return (
        <Suspense>
            <NewList />
        </Suspense>
    );
}

function NewList() {
    const router = useRouter();
    const queries = useQueryClient();
    const { success } = useToast();
    const missionId = useSearchParams().get("missionId") ?? "";

    const create = async ({ name, type, source, missionId: mission }: ListFormValues) => {
        const list = await api<{ id: string }>("/api/lists", { json: { name, type, missionId: mission, ...(source && { source }) } });
        void queries.invalidateQueries({ queryKey: ["manager", "lists"] });
        success("Liste créée", "Ajoutez-y maintenant des prospects.");
        router.push(`/manager/lists/${list.id}`);
    };

    return (
        <ListFormPage title="Nouvelle liste" back={{ href: "/manager/lists", label: "Retour aux listes" }}>
            <ListForm
                initial={{ name: "", missionId, type: "CLIENT", source: "" }}
                submitLabel="Créer la liste"
                cancelHref="/manager/lists"
                onSubmit={create}
                aside={
                    <p className="text-[13px] leading-relaxed text-ink-2">
                        Vous avez déjà un fichier ?{" "}
                        <Link href={`/manager/lists/import${missionId ? `?missionId=${missionId}` : ""}`} className={TEXT_ACTION}>
                            Importez-le directement
                        </Link>
                        , la liste se crée toute seule.
                    </p>
                }
            />
        </ListFormPage>
    );
}
