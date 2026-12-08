"use client";

// Client portal, Prospects > « Emails » (/client/portal/emailing?tab=sent|campaigns):
// the emails the team sent one by one, and the campaigns linked to the client.

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PageHeader, SegmentedControl } from "@/components/ui";
import { ReachInboxWorkspace } from "./ReachInboxWorkspace";
import { ClientSentEmails } from "./ClientSentEmails";

type Tab = "sent" | "campaigns";

export function ClientEmailingPage() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const tab: Tab = searchParams.get("tab") === "campaigns" ? "campaigns" : "sent";

    const setTab = (next: Tab) => {
        const params = new URLSearchParams(searchParams.toString());
        if (next === "sent") params.delete("tab");
        else params.set("tab", next);
        const qs = params.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    };

    return (
        <div className="mx-auto w-full max-w-[1200px] space-y-4 pb-10">
            <PageHeader title="Emails" subtitle="Les emails envoyés pour vous, avec leurs ouvertures et leurs réponses." className="mb-0" />
            <SegmentedControl<Tab> sliding ariaLabel="Type d'emails" value={tab} onChange={setTab} options={[{ value: "sent", label: "Emails envoyés" }, { value: "campaigns", label: "Campagnes" }]} />
            {tab === "campaigns" ? <ReachInboxWorkspace variant="client" /> : <ClientSentEmails />}
        </div>
    );
}

export default ClientEmailingPage;
