"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { ButtonLink, LoadingState } from "@/components/ui";
import { ShieldX } from "@/components/icons";
import { usePermissions } from "@/lib/permissions/PermissionProvider";
import { PlanningBoard } from "@/app/manager/planning/board/PlanningBoard";

export default function SdrPlanningPage() {
    const router = useRouter();
    const { hasPermission, isLoading } = usePermissions();

    useEffect(() => {
        if (isLoading) return;
        if (!hasPermission("pages.planning")) {
            router.push("/unauthorized");
        }
    }, [hasPermission, isLoading, router]);

    // The page sits inside the shell's content area: it takes the room it needs,
    // never a full viewport of its own.
    if (isLoading) {
        return <LoadingState message="Chargement du planning" />;
    }

    if (!hasPermission("pages.planning")) {
        return (
            <div className="flex justify-center py-12">
                <div className="w-full max-w-md rounded-card border border-transparent bg-surface p-8 text-center shadow-edge">
                    <div className="mx-auto mb-6 flex size-16 items-center justify-center rounded-panel bg-danger-soft">
                        <ShieldX className="size-8 text-danger-ink" absoluteStrokeWidth aria-hidden />
                    </div>
                    <h1 className="mb-2 text-[24px] font-semibold text-ink">Accès non autorisé</h1>
                    <p className="mb-6 text-[14px] text-ink-3">
                        Votre compte n&apos;a pas accès au planning. Demandez l&apos;accès à votre manager.
                    </p>
                    <ButtonLink href="/" variant="secondary">
                        Accueil
                    </ButtonLink>
                </div>
            </div>
        );
    }

    return <PlanningBoard />;
}
