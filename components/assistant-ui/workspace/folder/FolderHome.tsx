"use client";

/**
 * A space of Captain AI: the agency (folderId null), a client or a folder. The
 * header and the tabs stay put; Discussion fills what is left with the thread the
 * workspace passes in, the other tabs scroll.
 *
 * « Automatisations » joins the bar only while it is open or has something to
 * examine: it is reached from « Actions rapides » the rest of the time.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bot, Brain, ChevronDown, ChevronLeft, FileText, FolderX, History, LayoutGrid, MessageSquare, type LucideIcon } from "@/components/icons";
import { useFolderDetail } from "@/lib/assistant/client/folder-hooks";
import { FOLDER_TABS, resolveTab, tabCountLabel, visibleTabs, type FolderTabId } from "@/lib/assistant/client/folder-logic";
import { FOCUS_RING } from "@/components/ui/recipes";
import { Button } from "@/components/ui/shadcn/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/shadcn/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/shadcn/tabs";
import { cn } from "@/lib/utils";
import { AgencyHeader, FolderHeader, FolderHeaderSkeleton, InstructionsPanel, PulseDot } from "./FolderHeader";
import { AgentTab } from "./AgentTab";
import { BoardTab } from "./BoardTab";
import { FilesTab } from "./FilesTab";
import { HistoryTab } from "./HistoryTab";
import { MemoryTab } from "./MemoryTab";
import { MissionMemory, MissionMemoryPanel, type MemoryPanel } from "./MissionMemory";
import { EmptyState } from "./parts";

const TAB_ICON: Record<FolderTabId, LucideIcon> = {
    conversations: MessageSquare,
    memoire: Brain,
    historique: History,
    fichiers: FileText,
    tableau: LayoutGrid,
    agent: Bot,
};

export function FolderHome(props: {
    folderId: string | null /* null = Vue agence */;
    tab: string;
    onTabChange(tab: string): void;
    onOpenConversation(id: string): void;
    onNewConversation(): void;
    /** The open thread, or the draft of a new one. */
    discussion: ReactNode;
    /** Before the name: the button that opens the rail on phones. */
    leading?: ReactNode;
    /** Client spaces, when the list is not on screen beside them. */
    onBack?: () => void;
}) {
    const { folderId, tab, onTabChange, onOpenConversation, onNewConversation, discussion, leading, onBack } = props;
    const isAgency = folderId === null;
    const active = resolveTab(tab ?? "", isAgency);
    const { data: detail, error, isLoading, mutate } = useFolderDetail(folderId);
    // A panel belongs to the folder it was opened on.
    const [opened, setOpened] = useState<{ folderId: string | null; panel: MemoryPanel } | null>(null);
    const panel = opened?.folderId === folderId ? opened.panel : null;
    const setPanel = (next: MemoryPanel | null) => setOpened(next && { folderId, panel: next });
    const listRef = useRef<HTMLDivElement>(null);
    const isClient = detail?.kind === "CLIENT";

    // A hidden or unknown tab in the URL is replaced by the first visible one
    // (an empty tab already means the default, so the URL is left alone).
    useEffect(() => {
        if (tab && active !== tab) onTabChange(active);
    }, [active, tab, onTabChange]);

    // Phones: keep the active tab in view inside the horizontally scrolling bar.
    useEffect(() => {
        const el = listRef.current?.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
        el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }, [active]);

    if (!isAgency && error && !detail) {
        const missing = error.status === 404;
        return (
            <div className="h-full overflow-y-auto px-4 py-4 sm:px-6">
                {leading}
                <EmptyState
                    className="mx-auto mt-6 max-w-xl"
                    icon={FolderX}
                    title={missing ? "Dossier introuvable" : "Dossier non chargé"}
                    hint={missing ? "Il a peut-être été supprimé, ou tu n’y as pas accès." : error.message}
                    action={
                        missing ? (
                            onBack && (
                                <Button type="button" variant="outline" size="sm" onClick={onBack}>
                                    Voir les clients
                                </Button>
                            )
                        ) : (
                            <Button type="button" variant="outline" size="sm" onClick={() => void mutate()}>
                                Réessayer
                            </Button>
                        )
                    }
                />
            </div>
        );
    }

    const counts: Partial<Record<FolderTabId, number>> = detail
        ? { historique: detail.counts.conversations, fichiers: detail.counts.files, tableau: detail.counts.pins }
        : {};
    const agentAlert = !!detail?.hasAgentActivity;
    const tabs = visibleTabs(isAgency).filter((id) => id !== "agent" || agentAlert || active === "agent");

    return (
        <>
            <Tabs value={active} onValueChange={onTabChange} className="h-full min-h-0 gap-0">
                <header className="shrink-0 bg-surface px-4 pt-4 sm:px-6">
                    {onBack && (
                        <button
                            type="button"
                            onClick={onBack}
                            className={cn("-ml-1 mb-2 inline-flex min-h-6 items-center gap-1 rounded-md pr-1 text-[13px] font-medium text-ink-3 transition-colors hover:text-ink @[900px]/workspace:hidden", FOCUS_RING)}
                        >
                            <ChevronLeft className="size-4" aria-hidden />
                            Clients
                        </button>
                    )}
                    <div className="flex items-start gap-1">
                        {leading}
                        <div className="min-w-0 flex-1">
                            {isAgency ? (
                                <AgencyHeader />
                            ) : detail ? (
                                <FolderHeader key={detail.id} detail={detail} onTabChange={onTabChange} onAddChange={() => setPanel({ kind: "add" })} />
                            ) : isLoading ? (
                                <FolderHeaderSkeleton />
                            ) : null}
                        </div>
                    </div>

                    {/* The bar scrolls sideways on phones; pt-1 leaves room for the focus ring. */}
                    <div className="-mx-4 mt-2 overflow-x-auto overflow-y-hidden pt-1 [scrollbar-width:none] sm:-mx-6 [&::-webkit-scrollbar]:hidden">
                        <TabsList ref={listRef} variant="underline" aria-label="Sections" className="w-full min-w-max justify-start px-4 sm:px-6">
                            {FOLDER_TABS.filter((t) => tabs.includes(t.id)).map((t) => {
                                const Icon = TAB_ICON[t.id];
                                const count = tabCountLabel(counts[t.id]);
                                return (
                                    <TabsTrigger key={t.id} value={t.id}>
                                        <Icon className="max-sm:hidden" aria-hidden />
                                        {t.label}
                                        {count && <span className="text-xs font-medium tabular-nums text-ink-3">{count}</span>}
                                        {t.id === "agent" && agentAlert && (
                                            <>
                                                <PulseDot />
                                                <span className="sr-only">À examiner</span>
                                            </>
                                        )}
                                    </TabsTrigger>
                                );
                            })}
                        </TabsList>
                    </div>
                </header>

                {tabs.map((id) =>
                    id === "conversations" ? (
                        // Kept mounted: a message being typed survives a look at the other tabs.
                        <TabsContent key={id} value={id} forceMount className="min-h-0 overflow-hidden data-[state=inactive]:hidden">
                            {discussion}
                        </TabsContent>
                    ) : (
                        <TabsContent
                            key={`${folderId ?? "agency"}:${id}`}
                            value={id}
                            className="min-h-0 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] motion-safe:data-[state=active]:animate-in motion-safe:data-[state=active]:fade-in-0 motion-safe:duration-150"
                        >
                            <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-6">
                                {id === "memoire" &&
                                    (folderId && isClient ? (
                                        <div className="space-y-8">
                                            <MissionMemory folderId={folderId} onPanel={setPanel} />
                                            <div className="space-y-2.5">
                                                <InstructionsPanel key={detail.id} detail={detail} />
                                                <OtherMemories count={detail.counts.memories}>
                                                    <MemoryTab folderId={folderId} folderName={detail.name} onOpenConversation={onOpenConversation} />
                                                </OtherMemories>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-6">
                                            {detail && <InstructionsPanel key={detail.id} detail={detail} />}
                                            {(isAgency || detail) && <MemoryTab folderId={folderId} folderName={detail?.name ?? null} onOpenConversation={onOpenConversation} />}
                                        </div>
                                    ))}
                                {id === "historique" && <HistoryTab folderId={folderId} onOpenConversation={onOpenConversation} onNewConversation={onNewConversation} />}
                                {id === "fichiers" && folderId && <FilesTab folderId={folderId} isClient={isClient} />}
                                {id === "tableau" && folderId && <BoardTab folderId={folderId} onOpenConversation={onOpenConversation} />}
                                {id === "agent" && folderId && <AgentTab folderId={folderId} clientId={detail?.clientId ?? null} />}
                            </div>
                        </TabsContent>
                    ),
                )}
            </Tabs>

            {folderId && isClient && (
                <MissionMemoryPanel folderId={folderId} clientName={detail.name} panel={panel} onPanel={setPanel} onSaved={() => onTabChange("memoire")} />
            )}
        </>
    );
}

/** The facts Captain AI noted by itself, folded under the mission memory. */
function OtherMemories({ count, children }: { count: number; children: ReactNode }) {
    return (
        <Collapsible>
            <CollapsibleTrigger asChild>
                <button
                    type="button"
                    className={cn("group flex min-h-11 w-full items-center gap-3 rounded-2xl px-3.5 text-left text-sm font-semibold text-ink transition-colors duration-150 hover:bg-surface-2", FOCUS_RING)}
                >
                    <Brain className="size-4 shrink-0 text-ink-3" aria-hidden />
                    <span className="min-w-0 flex-1">
                        Souvenirs notés par Captain AI {count > 0 && <span className="font-medium tabular-nums text-ink-3">{count}</span>}
                    </span>
                    <ChevronDown className="size-4 shrink-0 text-ink-4 transition-transform duration-200 ease-snappy group-data-[state=open]:rotate-180" aria-hidden />
                </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-4">{children}</CollapsibleContent>
        </Collapsible>
    );
}
