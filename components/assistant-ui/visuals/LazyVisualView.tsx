"use client";

// VisualView, downloaded with the first visual shown: most conversations have none.

import dynamic from "next/dynamic";

export const VisualView = dynamic(() => import("./VisualView").then((m) => ({ default: m.VisualView })), {
    ssr: false,
    loading: () => <div className="h-[220px]" aria-hidden />,
});
