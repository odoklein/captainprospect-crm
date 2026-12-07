"use client";

// The app shell of the portals that make calls (manager, SDR, BD): the shared shell plus the
// phone. The client and commercial portals use AppLayoutShell alone.

import { AppLayoutShell, type AppLayoutShellProps } from "./AppLayoutShell";
import { IncomingCallPanel } from "@/components/incoming-calls/IncomingCallPanel";
import { SmsDockItem } from "@/components/messaging/SmsDockItem";
import { SoftphoneProvider } from "@/components/telephony/SoftphoneProvider";

const PHONE: NonNullable<AppLayoutShellProps["phone"]> = {
    Provider: SoftphoneProvider,
    panels: (
        <>
            <IncomingCallPanel />
            <SmsDockItem />
        </>
    ),
};

export function CallingAppShell(props: Omit<AppLayoutShellProps, "phone">) {
    return <AppLayoutShell {...props} phone={PHONE} />;
}
