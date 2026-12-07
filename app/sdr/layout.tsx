"use client";

import { CallingAppShell } from "@/components/layout/CallingAppShell";
import { SDR_NAV } from "@/lib/navigation/config";
import { SdrSuggestionLauncher } from "@/components/sdr/SdrSuggestionLauncher";
import { SdrPaceProvider } from "@/components/sdr/SdrPaceProvider";
import { SdrAssistantLauncher } from "@/components/sdr/assistant/SdrAssistantLauncher";

export default function SDRLayout({ children }: { children: React.ReactNode }) {
    return (
        // The pace wraps the whole shell: the rail shows today's progress around its logo
        // from the same poller the pages read (one request a minute, not two).
        <SdrPaceProvider>
            <CallingAppShell
                allowedRoles={["SDR", "BUSINESS_DEVELOPER", "BOOKER"]}
                customNavigation={SDR_NAV}
            >
                {children}
                <SdrSuggestionLauncher />
                <SdrAssistantLauncher />
            </CallingAppShell>
        </SdrPaceProvider>
    );
}
