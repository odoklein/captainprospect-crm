"use client";

import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { SdrMeetingsShell } from "./_components/SdrMeetingsShell";

// The filters are read from the URL (useSearchParams), hence the Suspense boundary.
export default function SDRMeetingsPage() {
    return (
        <Suspense fallback={<LoadingState message="Chargement de vos RDV" />}>
            <SdrMeetingsShell />
        </Suspense>
    );
}
