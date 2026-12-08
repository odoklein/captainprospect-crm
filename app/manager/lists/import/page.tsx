"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "@/components/icons";
import { Button } from "@/components/ui";
import { api } from "@/components/lists/import/api";
import { FileStep } from "@/components/lists/import/FileStep";
import { ImportSteps } from "@/components/lists/import/ImportSteps";
import { ReviewStep, type ReviewResult } from "@/components/lists/import/ReviewStep";
import { RunStep } from "@/components/lists/import/RunStep";
import type { ImportSource } from "@/components/lists/import/source";
import { useImportRun } from "@/components/lists/import/useImportRun";
import { ICON_CONTROL, WorkspaceFrame, WorkspaceHeader, WorkspaceMain } from "@/components/workspace/Workspace";

// ============================================
// /manager/lists/import — a file of prospects to a list the SDRs can call, in
// three steps: the file, one screen to check, the result. Nothing is asked that
// the file or the CRM already answers.
//   ?missionId=   the mission is chosen already
//   ?listId=      add to that list
// ============================================

export default function ImportPage() {
    return (
        <Suspense>
            <ImportFlow />
        </Suspense>
    );
}

function ImportFlow() {
    const params = useSearchParams();
    const listId = params.get("listId") ?? "";
    const list = useQuery({
        queryKey: ["import-target", listId],
        queryFn: () => api<{ name: string; missionId: string }>(`/api/lists/${listId}`),
        enabled: Boolean(listId),
        staleTime: 60_000,
        retry: false,
    });

    const [source, setSource] = useState<ImportSource | null>(null);
    const [result, setResult] = useState<ReviewResult | null>(null);
    const { state, start, resume, reset } = useImportRun();
    const queries = useQueryClient();

    const step = state.phase !== "idle" ? 2 : source ? 1 : 0;
    const done = state.phase === "done";

    // Each step begins at its heading, for the eye and for the screen reader.
    const heading = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        if (step > 0) heading.current?.focus({ preventScroll: true });
    }, [step, done]);
    useEffect(() => {
        if (done) void queries.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).includes("list") });
    }, [done, queries]);

    const restart = () => {
        reset();
        setResult(null);
        setSource(null);
    };
    const back = listId ? { href: `/manager/lists/${listId}`, label: list.data ? `Retour à ${list.data.name}` : "Retour à la liste" } : { href: "/manager/lists", label: "Retour aux listes" };

    return (
        <WorkspaceFrame>
            <WorkspaceMain>
                <WorkspaceHeader
                    leading={
                        // While the file is being written, leaving would cut it.
                        state.phase !== "running" && (
                            <Link href={back.href} className={ICON_CONTROL} aria-label={back.label} title={back.label}>
                                <ArrowLeft className="size-4" aria-hidden />
                            </Link>
                        )
                    }
                    title="Importer des prospects"
                    subtitle={source ? source.name : listId && list.data ? `Dans la liste ${list.data.name}` : undefined}
                    actions={
                        <>
                            {step === 1 && (
                                <Button variant="ghost" size="sm" onClick={restart}>
                                    Changer de fichier
                                </Button>
                            )}
                            <ImportSteps current={step} />
                        </>
                    }
                />
                {!source && (
                    <div className="relative min-h-0 flex-1 overflow-y-auto">
                        <FileStep onSource={setSource} destination={list.data ? `« ${list.data.name} »` : undefined} />
                    </div>
                )}
                {/* Kept mounted while sending: a refused file comes back with every choice in place. */}
                {source && (!listId || !list.isLoading) && (
                    <div className={step === 1 ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                        <ReviewStep
                            source={source}
                            initialMissionId={list.data?.missionId ?? params.get("missionId") ?? ""}
                            initialListId={list.data ? listId : ""}
                            headingRef={step === 1 ? heading : undefined}
                            error={state.phase === "idle" ? state.error : undefined}
                            onStart={(r) => {
                                setResult(r);
                                start(r.request);
                            }}
                        />
                    </div>
                )}
                {source && result && state.phase !== "idle" && (
                    <RunStep
                        state={state}
                        result={result}
                        fileName={source.name}
                        isNewList={!result.request.target.listId || result.request.target.replaceList === "true"}
                        headingRef={heading}
                        onResume={resume}
                        onRestart={restart}
                    />
                )}
            </WorkspaceMain>
        </WorkspaceFrame>
    );
}
