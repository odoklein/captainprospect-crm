import { redirect } from "next/navigation";

/**
 * The separate client page is gone: a client is managed in the drawer on
 * /manager/clients. This route stays so older links (file notifications, weekly
 * bilan e-mails, bookmarks) land on the same client in the drawer, on the tab
 * that replaced the one they pointed to.
 */
const TAB_TO_ESPACE: Record<string, string> = {
    overview: "fiche",
    missions: "missions",
    sessions: "suivi.sessions",
    analytics: "suivi.performance",
};

export default async function ClientDetailRedirect({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ tab?: string; bilan?: string }>;
}) {
    const { id } = await params;
    const { tab, bilan } = await searchParams;

    const next = new URLSearchParams({ client: id });
    const espace = tab ? TAB_TO_ESPACE[tab] : undefined;
    if (espace) next.set("espace", espace);
    if (bilan && /^\d{4}-\d{2}-\d{2}$/.test(bilan)) next.set("bilan", bilan);

    redirect(`/manager/clients?${next.toString()}`);
}
