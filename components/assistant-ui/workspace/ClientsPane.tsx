"use client";

/**
 * The client list of Captain AI: search, favourites (kept in this browser), then
 * every client. It sits beside the open client when there is room and is a page
 * of its own when there is not. ↓ from the search field enters the list, ↑ and ↓
 * move in it.
 */

import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowDownAZ, Clock3, Plus, Search, Star, X } from "@/components/icons";
import type { VirtualClientFolder } from "@/lib/assistant/api-contract";
import { filterClients, missionStatus } from "@/lib/assistant/client/folder-logic";
import { useFolders, useThreadActions } from "@/lib/assistant/client/thread-hooks";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/components/ui/recipes";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/shadcn/button";
import { Input } from "@/components/ui/shadcn/input";
import { Skeleton } from "@/components/ui/shadcn/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/shadcn/tooltip";
import { FolderGlyph, PulseDot } from "./folder/FolderHeader";
import { EmptyState, ErrorState, Spinner } from "./folder/parts";
import { useLocalStorageState } from "./Rail";
import { sortClients, type ClientSort } from "./thread/model";

const FAVORITES_KEY = "captain-ai:clients:favorites";
const SORT_KEY = "captain-ai:rail:client-sort";
const NO_FAVORITES: string[] = [];
const TITLE = "min-w-0 flex-1 text-base font-semibold tracking-tight text-ink";

export function ClientsPane({
    activeFolderId,
    onOpenFolder,
    leading,
    className,
}: {
    activeFolderId: string | null;
    onOpenFolder(folderId: string): void;
    /** Before the title: the button that opens the rail on phones. */
    leading?: ReactNode;
    className?: string;
}) {
    const toast = useToast();
    const actions = useThreadActions();
    const { data, error, isLoading, mutate } = useFolders();
    const [q, setQ] = useState("");
    const [sort, setSort] = useLocalStorageState<ClientSort>(SORT_KEY, "alpha");
    const [favorites, setFavorites] = useLocalStorageState<string[]>(FAVORITES_KEY, NO_FAVORITES);
    const [opening, setOpening] = useState<string | null>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);

    const clients = useMemo(() => sortClients(data?.clients ?? [], sort), [data?.clients, sort]);
    const matches = useMemo(() => filterClients(clients, q), [clients, q]);
    const starred = matches.filter((c) => favorites.includes(c.clientId));
    const searching = q.trim().length > 0;

    const open = async (client: VirtualClientFolder) => {
        if (client.folder) {
            onOpenFolder(client.folder.id);
            return;
        }
        setOpening(client.clientId);
        try {
            onOpenFolder((await actions.ensureClientFolder(client.clientId)).id);
        } catch (e) {
            toast.error(`Impossible d’ouvrir ${client.name}`, e instanceof Error ? e.message : undefined);
        } finally {
            setOpening(null);
        }
    };

    const toggleFavorite = (id: string) => setFavorites(favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id]);

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const rows = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-client-row]") ?? [])];
        const at = rows.indexOf(document.activeElement as HTMLElement);
        const inSearch = document.activeElement === searchRef.current;
        if (at < 0 && !inSearch) return;
        e.preventDefault();
        if (e.key === "ArrowUp" && at === 0) searchRef.current?.focus();
        else rows[inSearch ? 0 : at + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
    };

    const row = (client: VirtualClientFolder) => {
        const active = !!client.folder && client.folder.id === activeFolderId;
        const favorite = favorites.includes(client.clientId);
        return (
            <li
                key={client.clientId}
                className={cn("group/client relative flex items-center rounded-xl transition-colors duration-150 ease-snappy", active ? "bg-surface-3" : "hover:bg-surface-3/60")}
            >
                <button
                    type="button"
                    data-client-row
                    onClick={() => void open(client)}
                    aria-current={active ? "page" : undefined}
                    title={client.name}
                    className={cn("flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-xl py-1.5 pl-2 pr-9 text-left", FOCUS_RING)}
                >
                    {opening === client.clientId ? (
                        <span className="flex size-8 shrink-0 items-center justify-center text-ink-3">
                            <Spinner />
                        </span>
                    ) : (
                        <FolderGlyph kind="CLIENT" icon={client.folder?.icon ?? null} color={client.folder?.color ?? null} name={client.name} />
                    )}
                    <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-[13.5px] text-ink", active ? "font-semibold" : "font-medium")}>{client.name}</span>
                        <span className="flex items-center gap-1.5 text-xs text-ink-3">
                            <span className="truncate">{missionStatus(client.missions).label}</span>
                            {client.folder?.hasAgentActivity && (
                                <>
                                    <PulseDot />
                                    <span className="sr-only">Automatisations : à examiner</span>
                                </>
                            )}
                        </span>
                    </span>
                </button>
                <button
                    type="button"
                    onClick={() => toggleFavorite(client.clientId)}
                    aria-pressed={favorite}
                    aria-label={favorite ? `Retirer ${client.name} des favoris` : `Ajouter ${client.name} aux favoris`}
                    className={cn(
                        "absolute right-1 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-ink-4 transition-[opacity,color] duration-150 hover:text-ink",
                        favorite ? "text-warning" : "opacity-0 focus-visible:opacity-100 group-hover/client:opacity-100 [@media(hover:none)]:opacity-100",
                        FOCUS_RING,
                    )}
                >
                    <Star className={cn("size-4", favorite && "fill-current")} aria-hidden />
                </button>
            </li>
        );
    };

    return (
        <section aria-label="Clients" className={cn("flex h-full min-h-0 flex-col bg-surface", className)} onKeyDown={onKeyDown}>
            <div className="shrink-0 space-y-3 px-4 pb-3 pt-4">
                <div className="flex items-center gap-2">
                    {leading}
                    {/* The open client holds the page title; without one, the list does. */}
                    {activeFolderId ? <h2 className={TITLE}>Clients</h2> : <h1 className={TITLE}>Clients</h1>}
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button asChild variant="outline" size="icon-sm">
                                <Link href="/manager/clients" aria-label="Ajouter un client dans le CRM">
                                    <Plus aria-hidden />
                                </Link>
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>Ajouter un client dans le CRM</TooltipContent>
                    </Tooltip>
                </div>
                <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-4" aria-hidden />
                    <Input
                        ref={searchRef}
                        type="search"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Escape" && q) {
                                e.preventDefault();
                                e.stopPropagation();
                                setQ("");
                            } else if (e.key === "Enter" && matches[0] && searching) {
                                e.preventDefault();
                                void open(matches[0]);
                            }
                        }}
                        placeholder="Rechercher un client…"
                        aria-label="Rechercher un client"
                        className="pl-9 pr-9 text-base sm:text-[13px] [&::-webkit-search-cancel-button]:hidden"
                    />
                    {q && (
                        <Button type="button" variant="ghost" size="icon-xs" onClick={() => setQ("")} aria-label="Effacer la recherche" className="absolute right-1 top-1/2 -translate-y-1/2">
                            <X aria-hidden />
                        </Button>
                    )}
                </div>
                <p role="status" className="sr-only">
                    {searching ? `${matches.length} résultat${matches.length > 1 ? "s" : ""}` : ""}
                </p>
            </div>

            <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4 [scrollbar-width:thin]">
                {error && !data ? (
                    <ErrorState title="Clients non chargés" message="Vérifie ta connexion, puis réessaie." onRetry={() => void mutate()} />
                ) : isLoading && !data ? (
                    <div className="space-y-1" aria-busy="true" aria-label="Chargement des clients">
                        {Array.from({ length: 8 }, (_, i) => (
                            <div key={i} className="flex h-12 items-center gap-2.5 px-2">
                                <Skeleton className="size-8 rounded-[10px]" />
                                <div className="flex-1 space-y-1.5">
                                    <Skeleton className="h-3.5 rounded-md" style={{ width: `${70 - ((i * 11) % 30)}%` }} />
                                    <Skeleton className="h-3 w-1/3 rounded-md" />
                                </div>
                            </div>
                        ))}
                    </div>
                ) : searching ? (
                    matches.length > 0 ? (
                        <ul className="space-y-0.5">{matches.map(row)}</ul>
                    ) : (
                        <EmptyState
                            compact
                            icon={Search}
                            title={`Aucun client pour « ${q.trim()} »`}
                            action={
                                <Button type="button" variant="outline" size="sm" onClick={() => setQ("")}>
                                    Effacer la recherche
                                </Button>
                            }
                        />
                    )
                ) : clients.length === 0 ? (
                    <EmptyState
                        compact
                        icon={Plus}
                        title="Aucun client pour l’instant"
                        hint="Chaque client créé dans le CRM obtient ici sa discussion, sa mémoire et ses documents."
                        action={
                            <Button asChild variant="outline" size="sm">
                                <Link href="/manager/clients">Ajouter un client</Link>
                            </Button>
                        }
                    />
                ) : (
                    <div className="space-y-4">
                        {starred.length > 0 && (
                            <div>
                                <h3 className="flex h-8 items-center px-2 text-xs font-medium text-ink-3">Favoris</h3>
                                <ul className="space-y-0.5">{starred.map(row)}</ul>
                            </div>
                        )}
                        <div>
                            <div className="flex h-8 items-center justify-between pl-2 pr-1">
                                <h3 className="text-xs font-medium text-ink-3">
                                    Tous les clients <span className="tabular-nums">({clients.length})</span>
                                </h3>
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-xs"
                                            onClick={() => setSort(sort === "alpha" ? "recent" : "alpha")}
                                            aria-label={sort === "alpha" ? "Trier par activité récente" : "Trier par ordre alphabétique"}
                                        >
                                            {sort === "alpha" ? <ArrowDownAZ aria-hidden /> : <Clock3 aria-hidden />}
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>{sort === "alpha" ? "Trier par activité récente" : "Trier par ordre alphabétique"}</TooltipContent>
                                </Tooltip>
                            </div>
                            <ul className="space-y-0.5">{clients.map(row)}</ul>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
}
