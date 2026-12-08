"use client";

/**
 * Captain AI workspace: rail + one space (Vue agence, a client, a folder or
 * Automatisations) + command palette.
 *
 * URL state (nuqs): `?view=<clients|automatisations>&folder=<folderId|agency>&c=<conversationId>&tab=<…>`.
 * The Discussion tab of a space is the open thread, or the draft of a new one
 * when there is no `c`. Starting a conversation = POST conversations, then the
 * first message streams into the seeded thread — no refetch of the rail.
 *
 * The streaming hook lives here, above the threads, so moving around does
 * not cut an answer being written. The rail is a docked column from md up
 * (folds to a strip of icons, remembered) and a left drawer below. The client
 * list sits beside the open client when the workspace is wide enough.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { PanelLeftOpen, Users } from "@/components/icons";
import type { FolderCard } from "@/lib/assistant/api-contract";
import { useFolderDetail } from "@/lib/assistant/client/folder-hooks";
import { ALL_MISSIONS, missionIdFromSelect } from "@/lib/assistant/client/folder-logic";
import { useFolders, useThreadActions } from "@/lib/assistant/client/thread-hooks";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/shadcn/button";
import { Drawer } from "@/components/ui/Drawer";
import { TooltipProvider } from "@/components/ui/shadcn/tooltip";
import { AutomationsView } from "./AutomationsView";
import { ClientsPane } from "./ClientsPane";
import { FolderHome } from "./folder/FolderHome";
import { EmptyState } from "./folder/parts";
import { CommandPalette } from "./CommandPalette";
import { useIsMac, type ComposerHandle } from "./Composer";
import { Rail, RailStrip, useLocalStorageState, type RailSpace } from "./Rail";
import { AgencyStart, FolderStart } from "./StartScreens";
import { Thread, type DraftScope, type StartRequest } from "./thread/Thread";
import { useChatStream } from "./useChatStream";

export const WORKSPACE_TABS = ["conversations", "memoire", "historique", "fichiers", "tableau", "agent"] as const;
export type WorkspaceTab = (typeof WORKSPACE_TABS)[number];
const WORKSPACE_VIEWS = ["clients", "automatisations"] as const;

/** Old links: `c=new` was a draft; no `c` at all means the same now. */
const NEW = "new";
const AGENCY = "agency";

export function AssistantWorkspace() {
    return (
        <NuqsAdapter>
            <TooltipProvider>
                <WorkspaceShell />
            </TooltipProvider>
        </NuqsAdapter>
    );
}

function WorkspaceShell() {
    const toast = useToast();
    const actions = useThreadActions();
    const stream = useChatStream();
    const isMac = useIsMac();
    const { data: folders } = useFolders();
    const composerRef = useRef<ComposerHandle>(null);

    const [query, setQuery] = useQueryStates(
        {
            view: parseAsStringLiteral(WORKSPACE_VIEWS),
            folder: parseAsString,
            c: parseAsString,
            tab: parseAsStringLiteral(WORKSPACE_TABS).withDefault("conversations"),
        },
        { history: "push" },
    );
    const folderParam = query.folder && query.folder !== AGENCY ? query.folder : null;
    const conversationId = query.c && query.c !== NEW ? query.c : null;

    const [railCollapsed, setRailCollapsed] = useLocalStorageState<boolean>("captain-ai:rail:collapsed", false);
    const [mobileRail, setMobileRail] = useState(false);
    const [paletteOpen, setPaletteOpen] = useState(false);
    /** Mission picked for the next conversation, per client folder. */
    const [draftMissions, setDraftMissions] = useState<Record<string, string>>({});

    // ---- Folder lookups -------------------------------------------------------------

    const { data: detail } = useFolderDetail(folderParam);
    const folderById = useMemo(() => {
        const map = new Map<string, FolderCard>();
        for (const f of folders?.general ?? []) map.set(f.id, f);
        for (const c of folders?.clients ?? []) if (c.folder) map.set(c.folder.id, c.folder);
        return map;
    }, [folders]);
    const generalFolders = folders?.general ?? [];

    const card = folderParam ? folderById.get(folderParam) : undefined;
    const folderName = detail?.name ?? card?.name ?? "Dossier";
    const folderKind = detail?.kind ?? card?.kind ?? (query.view === "clients" ? "CLIENT" : "GENERAL");
    const clientId = detail?.clientId ?? card?.clientId ?? null;
    const draftMission = (folderParam && draftMissions[folderParam]) || ALL_MISSIONS;

    const draftScope: DraftScope = useMemo(
        () =>
            folderParam
                ? { folderId: folderParam, folderName, folderKind, clientId, missionId: missionIdFromSelect(draftMission) }
                : { folderId: null, folderName: "Vue agence", folderKind: "AGENCY", clientId: null, missionId: null },
        [folderParam, folderName, folderKind, clientId, draftMission],
    );

    const space: RailSpace =
        query.view === "automatisations"
            ? "automatisations"
            : folderParam
              ? folderKind === "CLIENT"
                  ? "clients"
                  : `folder:${folderParam}`
              : query.view === "clients" && !conversationId
                ? "clients"
                : "agency";
    const inDiscussion = space !== "automatisations" && query.tab === "conversations" && !(space === "clients" && !folderParam);

    // ---- Navigation --------------------------------------------------------------------

    const closeMobile = useCallback(() => setMobileRail(false), []);

    const openFolder = useCallback(
        (folderId: string | null) => {
            void setQuery({ view: null, folder: folderId, c: null, tab: null });
            closeMobile();
        },
        [setQuery, closeMobile],
    );

    const openClientFolder = useCallback((folderId: string) => void setQuery({ view: "clients", folder: folderId, c: null, tab: null }), [setQuery]);

    const openView = useCallback(
        (view: (typeof WORKSPACE_VIEWS)[number]) => {
            void setQuery({ view, folder: null, c: null, tab: null });
            closeMobile();
        },
        [setQuery, closeMobile],
    );
    const openClients = useCallback(() => openView("clients"), [openView]);
    const openAutomations = useCallback(() => openView("automatisations"), [openView]);

    const openConversation = useCallback(
        (id: string) => {
            const known = actions.getThread(id)?.conversation.folderId;
            const pinnedCard = folders?.pinnedConversations.find((c) => c.id === id);
            const folderId = known !== undefined ? known : (pinnedCard?.folderId ?? undefined);
            void setQuery({ view: null, c: id, tab: null, ...(folderId !== undefined ? { folder: folderId } : {}) });
            closeMobile();
        },
        [actions, folders, setQuery, closeMobile],
    );

    // A new conversation starts in the space on screen.
    const newConversation = useCallback(() => {
        closeMobile();
        if (inDiscussion && !conversationId) composerRef.current?.focus();
        else void setQuery({ view: null, c: null, tab: null });
    }, [inDiscussion, conversationId, setQuery, closeMobile]);

    const onTabChange = useCallback(
        (tab: string) => void setQuery({ tab: (WORKSPACE_TABS as readonly string[]).includes(tab) ? (tab as WorkspaceTab) : null }, { history: "replace" }),
        [setQuery],
    );

    const onDraftStart = useCallback(
        async (request: StartRequest) => {
            if (stream.sendingFor) {
                toast.warning("Une réponse est déjà en cours", "Attends la fin de la réponse ou arrête-la.");
                return;
            }
            try {
                const created = await actions.createConversation({
                    folderId: draftScope.folderId,
                    clientId: null,
                    missionId: draftScope.missionId ?? null,
                });
                // Send first: the optimistic question is in the seeded thread and the
                // stream is marked live before the thread mounts, so its open-time
                // refresh cannot race the first message.
                if (request.text.trim()) {
                    void stream.send({ conversationId: created.id, text: request.text, deep: request.deep, attachments: request.attachments });
                }
                // The folder the manager started from wins: the thread was created in it.
                await setQuery({ c: created.id, folder: created.folderId ?? draftScope.folderId, tab: null });
            } catch (e) {
                toast.error("Conversation non créée", e instanceof Error ? e.message : undefined);
            }
        },
        [actions, draftScope, setQuery, stream, toast],
    );

    // Opened thread: keep the space in step with where the thread lives.
    const onResolveFolder = useCallback(
        (folderId: string | null) => {
            if (folderParam !== folderId) void setQuery({ folder: folderId }, { history: "replace" });
        },
        [folderParam, setQuery],
    );

    // ---- Global shortcuts ----------------------------------------------------------------

    // Capture phase: here ⌘K searches Captain AI, not the CRM (SidebarProvider listens on document).
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!e.metaKey && !e.ctrlKey) return;
            const key = e.key.toLowerCase();
            if (key === "k" && !e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                setPaletteOpen((v) => !v);
            } else if (key === "o" && e.shiftKey) {
                e.preventDefault();
                newConversation();
            }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [newConversation]);

    // ---- Layout ---------------------------------------------------------------------------

    // Below md the rail is a drawer; from md up the folded rail keeps its own expand button.
    const railToggle = (
        <Button type="button" variant="ghost" size="icon" onClick={() => setMobileRail(true)} aria-label="Afficher le panneau Captain AI" className="-ml-2 md:hidden">
            <PanelLeftOpen aria-hidden />
        </Button>
    );

    const openSearch = useCallback(() => {
        setPaletteOpen(true);
        closeMobile();
    }, [closeMobile]);

    const onConversationDeleted = useCallback(
        (id: string, folderId: string | null) => {
            if (id === conversationId) openFolder(folderId);
        },
        [conversationId, openFolder],
    );

    const navProps = {
        space,
        isMac,
        onNewChat: newConversation,
        onOpenSearch: openSearch,
        onOpenFolder: openFolder,
        onOpenClients: openClients,
        onOpenAutomations: openAutomations,
    };
    const railProps = {
        ...navProps,
        conversationId: inDiscussion ? conversationId : null,
        onOpenConversation: openConversation,
        onConversationDeleted,
    };

    const thread = (
        <Thread
            key={conversationId ?? `${NEW}:${folderParam ?? AGENCY}`}
            conversationId={conversationId}
            stream={stream}
            draft={conversationId ? null : draftScope}
            onStart={onDraftStart}
            onOpenConversation={openConversation}
            onOpenFolder={openFolder}
            onDeleted={openFolder}
            onResolveFolder={onResolveFolder}
            generalFolders={generalFolders}
            isMac={isMac}
            embedded
            composerHandle={composerRef}
            placeholder={folderParam ? `Pose une question sur ${folderName}…` : "Pose une question sur l’ensemble de l’agence…"}
            renderEmpty={(ask) =>
                folderParam ? (
                    <FolderStart
                        detail={detail ?? null}
                        name={folderName}
                        mission={draftMission}
                        onMissionChange={(id) => setDraftMissions((prev) => ({ ...prev, [folderParam]: id }))}
                        onAsk={ask}
                    />
                ) : (
                    <AgencyStart onAsk={ask} />
                )
            }
        />
    );

    return (
        <div className="relative flex h-full min-h-0 w-full overflow-hidden bg-canvas">
            {/* Docked rail (md+): full, or folded to a strip of icons */}
            <aside
                aria-label="Navigation Captain AI"
                className={cn(
                    "hidden h-full shrink-0 overflow-hidden border-r border-line bg-surface-2 md:block",
                    "motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-snappy",
                    railCollapsed ? "w-14" : "w-64",
                )}
            >
                {railCollapsed ? (
                    <RailStrip {...navProps} onExpand={() => setRailCollapsed(false)} />
                ) : (
                    <div className="h-full w-64">
                        <Rail {...railProps} onCollapse={() => setRailCollapsed(true)} />
                    </div>
                )}
            </aside>

            {/* Rail as a left drawer (< md) */}
            <Drawer
                isOpen={mobileRail}
                onClose={closeMobile}
                side="left"
                size="sm"
                ariaLabel="Navigation Captain AI"
                showCloseButton={false}
                className="w-[86vw] bg-surface-2 md:hidden"
                bodyClassName="p-0"
                portal
            >
                <Rail {...railProps} mobile onCollapse={closeMobile} />
            </Drawer>

            <main className="@container/workspace min-w-0 flex-1 bg-surface">
                <div className="flex h-full min-h-0">
                    {space === "automatisations" ? (
                        <AutomationsView leading={railToggle} />
                    ) : (
                        <>
                            {space === "clients" && (
                                <ClientsPane
                                    activeFolderId={folderParam}
                                    onOpenFolder={openClientFolder}
                                    leading={railToggle}
                                    className={cn(
                                        "@[900px]/workspace:w-72 @[900px]/workspace:shrink-0 @[900px]/workspace:border-r @[900px]/workspace:border-line",
                                        folderParam ? "hidden @[900px]/workspace:flex" : "w-full",
                                    )}
                                />
                            )}
                            {space === "clients" && !folderParam ? (
                                <div className="hidden min-w-0 flex-1 items-center justify-center p-6 @[900px]/workspace:flex">
                                    {/* Without clients (or while they load), the list says what to do. */}
                                    {!!folders?.clients.length && (
                                        <EmptyState
                                            className="max-w-md"
                                            icon={Users}
                                            title="Choisis un client"
                                            hint="Sa discussion, sa mémoire, ses documents et ses tableaux s’ouvrent ici."
                                        />
                                    )}
                                </div>
                            ) : (
                                <div className="h-full min-w-0 flex-1">
                                    <FolderHome
                                        folderId={folderParam}
                                        tab={query.tab}
                                        onTabChange={onTabChange}
                                        onOpenConversation={openConversation}
                                        onNewConversation={newConversation}
                                        discussion={thread}
                                        leading={railToggle}
                                        onBack={space === "clients" ? openClients : undefined}
                                    />
                                </div>
                            )}
                        </>
                    )}
                </div>
            </main>

            <CommandPalette
                open={paletteOpen}
                onOpenChange={setPaletteOpen}
                onOpenConversation={openConversation}
                onOpenFolder={openFolder}
                onNewConversation={newConversation}
                onOpenClients={openClients}
                onOpenAutomations={openAutomations}
            />
        </div>
    );
}
