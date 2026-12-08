"use client";

import { useRouter } from "next/navigation";
import { ChevronDown, ListPlus, Plus, ScanSearch, Upload } from "@/components/icons";
import { ContextMenu, useContextMenu } from "@/components/ui";
import { PRIMARY_CONTROL } from "@/components/workspace/Workspace";

/** The one way in: a file, a search, or an empty list. */
export function AddProspectsButton() {
    const router = useRouter();
    const menu = useContextMenu();
    return (
        <>
            <button type="button" aria-haspopup="menu" aria-expanded={Boolean(menu.position)} onClick={(e) => menu.handleContextMenu(e)} className={PRIMARY_CONTROL}>
                <Plus className="size-3.5" aria-hidden /> Ajouter des prospects <ChevronDown className="-mr-1 size-3.5 opacity-70" aria-hidden />
            </button>
            <ContextMenu
                label="Ajouter des prospects"
                position={menu.position}
                onClose={menu.close}
                items={[
                    {
                        label: "Importer un fichier",
                        description: "Excel ou CSV, dans une nouvelle liste ou une liste existante.",
                        icon: <Upload className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />,
                        onClick: () => router.push("/manager/lists/import"),
                    },
                    {
                        label: "Trouver des sociétés",
                        description: "Sur Google Maps, le registre officiel ou Apollo.",
                        icon: <ScanSearch className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />,
                        onClick: () => router.push("/manager/lists/sourcing"),
                    },
                    {
                        label: "Créer une liste vide",
                        description: "Pour y ajouter des sociétés une par une.",
                        icon: <ListPlus className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />,
                        onClick: () => router.push("/manager/lists/new"),
                    },
                ]}
            />
        </>
    );
}
