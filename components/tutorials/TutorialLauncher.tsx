"use client";

// « Voir le tutoriel » in the manager top bar, on every page that has a tutorial.
// Only the route registry ships with the shell; the player (and its media) load on demand.
import { Suspense, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { CirclePlay } from "@/components/icons";
import { TopbarButton } from "@/components/layout/Topbar";
import { findTutorial } from "@/lib/tutorials/match";

const loadPlayer = () => import("./TutorialPlayer");
const TutorialPlayer = dynamic(loadPlayer, { ssr: false });

export function TutorialLauncher() {
    // useSearchParams needs a Suspense boundary; the button simply appears once it resolves.
    return (
        <Suspense fallback={null}>
            <Launcher />
        </Suspense>
    );
}

function Launcher() {
    const pathname = usePathname();
    const params = useSearchParams();
    const tutorial = findTutorial(pathname, undefined, params);
    const [openId, setOpenId] = useState<string | null>(null);

    if (!tutorial) return null;
    const open = openId === tutorial.id;

    return (
        <>
            <TopbarButton
                label="Voir le tutoriel"
                hint={`${Math.round(tutorial.durationSec)} s`}
                onClick={() => setOpenId(tutorial.id)}
                // Start fetching the player code as soon as intent is shown.
                onPointerEnter={() => void loadPlayer()}
                onFocus={() => void loadPlayer()}
                aria-haspopup="dialog"
            >
                <CirclePlay aria-hidden />
            </TopbarButton>
            {open && <TutorialPlayer tutorial={tutorial} onClose={() => setOpenId(null)} />}
        </>
    );
}
