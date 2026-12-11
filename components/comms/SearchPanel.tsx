"use client";

// ============================================
// SearchPanel - Full-featured comms search
// ============================================

import { DateInput } from "@/components/ui/DateInput";
import { useState, useCallback, useRef, useEffect } from "react";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Button, Modal } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import {
    Search,
    X,
    Filter,
    Loader2,
    MessageSquare,
    FileText,
    ChevronDown,
    Bookmark,
    Trash2,
} from "@/components/icons";
import type { CommsChannelType, CommsThreadStatus } from "@/lib/comms/types";

// Types matching API response
interface SearchResult {
    id: string;
    type: "message" | "thread";
    threadId: string;
    threadSubject: string;
    channelType: CommsChannelType;
    channelName: string;
    content: string;
    highlightedContent: string;
    author: { id: string; name: string };
    createdAt: string;
}

interface SearchResponse {
    results: SearchResult[];
    total: number;
    page: number;
    pageSize: number;
    hasMore: boolean;
}

interface SavedSearch {
    id: string;
    name: string;
    query: string;
    filters?: {
        channelType?: CommsChannelType;
        authorId?: string;
        fromDate?: string;
        toDate?: string;
        status?: CommsThreadStatus;
    };
    createdAt: string;
}

interface SearchPanelProps {
    isOpen: boolean;
    onClose: () => void;
    onResultClick: (threadId: string, messageId?: string) => void;
    className?: string;
}

const CHANNEL_OPTIONS: { value: CommsChannelType | ""; label: string }[] = [
    { value: "", label: "Tous les canaux" },
    { value: "MISSION", label: "Missions" },
    { value: "CLIENT", label: "Clients" },
    { value: "CAMPAIGN", label: "Campagnes" },
    { value: "GROUP", label: "Groupes" },
    { value: "DIRECT", label: "Directs" },
    { value: "BROADCAST", label: "Annonces" },
];

const STATUS_OPTIONS: { value: CommsThreadStatus | ""; label: string }[] = [
    { value: "", label: "Tous les statuts" },
    { value: "OPEN", label: "Ouvert" },
    { value: "RESOLVED", label: "Résolu" },
    { value: "ARCHIVED", label: "Archivé" },
];

export function SearchPanel({
    isOpen,
    onClose,
    onResultClick,
    className,
}: SearchPanelProps) {
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<SearchResult[]>([]);
    const [total, setTotal] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [page, setPage] = useState(1);
    const [isLoading, setIsLoading] = useState(false);
    const [searchFailed, setSearchFailed] = useState(false);

    // Filters
    const [showFilters, setShowFilters] = useState(false);
    const [channelType, setChannelType] = useState<CommsChannelType | "">("");
    const [status, setStatus] = useState<CommsThreadStatus | "">("");
    const [fromDate, setFromDate] = useState("");
    const [toDate, setToDate] = useState("");

    // Saved searches
    const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
    const [showSaved, setShowSaved] = useState(false);
    const [saveName, setSaveName] = useState("");
    const [showSaveDialog, setShowSaveDialog] = useState(false);

    const inputRef = useRef<HTMLInputElement>(null);
    const searchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Focus input when panel opens
    useEffect(() => {
        if (isOpen && inputRef.current) {
            inputRef.current.focus();
        }
    }, [isOpen]);

    // Load saved searches on mount
    useEffect(() => {
        if (isOpen) {
            fetchSavedSearches();
        }
    }, [isOpen]);

    const fetchSavedSearches = async () => {
        try {
            const res = await fetch("/api/comms/saved-searches");
            if (res.ok) {
                const data = await res.json();
                setSavedSearches(data);
            }
        } catch (error) {
            console.error("Failed to fetch saved searches:", error);
        }
    };

    const performSearch = useCallback(
        async (searchQuery: string, pageNum = 1, append = false) => {
            if (searchQuery.trim().length < 2) {
                if (!append) {
                    setResults([]);
                    setTotal(0);
                }
                return;
            }

            setIsLoading(true);
            setSearchFailed(false);

            try {
                const params = new URLSearchParams({
                    q: searchQuery,
                    page: String(pageNum),
                    pageSize: "20",
                });

                if (channelType) params.set("type", channelType);
                if (status) params.set("status", status);
                if (fromDate) params.set("from", fromDate);
                if (toDate) params.set("to", toDate);

                const res = await fetch(`/api/comms/search?${params}`);

                if (res.ok) {
                    const data: SearchResponse = await res.json();
                    if (append) {
                        setResults((prev) => [...prev, ...data.results]);
                    } else {
                        setResults(data.results);
                    }
                    setTotal(data.total);
                    setHasMore(data.hasMore);
                    setPage(pageNum);
                } else {
                    setSearchFailed(true);
                }
            } catch (error) {
                console.error("Search error:", error);
                setSearchFailed(true);
            } finally {
                setIsLoading(false);
            }
        },
        [channelType, status, fromDate, toDate]
    );

    // A filter changed: search again with it (performSearch is rebuilt with the new filter).
    const queryRef = useRef(query);
    queryRef.current = query;
    useEffect(() => {
        if (isOpen && queryRef.current.trim().length >= 2) void performSearch(queryRef.current);
    }, [performSearch, isOpen]);

    // Debounced search
    const handleQueryChange = (value: string) => {
        setQuery(value);

        if (searchTimeout.current) {
            clearTimeout(searchTimeout.current);
        }

        searchTimeout.current = setTimeout(() => {
            performSearch(value);
        }, 300);
    };

    const handleLoadMore = () => {
        if (!isLoading && hasMore) {
            performSearch(query, page + 1, true);
        }
    };

    const handleResultClick = (result: SearchResult) => {
        onResultClick(
            result.threadId,
            result.type === "message" ? result.id : undefined
        );
        onClose();
    };

    const handleSaveSearch = async () => {
        if (!saveName.trim() || !query.trim()) return;

        try {
            const res = await fetch("/api/comms/saved-searches", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: saveName,
                    query,
                    filters: {
                        channelType: channelType || undefined,
                        status: status || undefined,
                        fromDate: fromDate || undefined,
                        toDate: toDate || undefined,
                    },
                }),
            });

            if (res.ok) {
                setSaveName("");
                setShowSaveDialog(false);
                fetchSavedSearches();
            }
        } catch (error) {
            console.error("Failed to save search:", error);
        }
    };

    const handleDeleteSavedSearch = async (searchId: string) => {
        try {
            await fetch(`/api/comms/saved-searches?id=${searchId}`, {
                method: "DELETE",
            });
            setSavedSearches((prev) => prev.filter((s) => s.id !== searchId));
        } catch (error) {
            console.error("Failed to delete saved search:", error);
        }
    };

    const handleLoadSavedSearch = (saved: SavedSearch) => {
        setQuery(saved.query);
        setChannelType(saved.filters?.channelType || "");
        setStatus(saved.filters?.status || "");
        setFromDate(saved.filters?.fromDate || "");
        setToDate(saved.filters?.toDate || "");
        setShowSaved(false);
        performSearch(saved.query);
    };

    const handleClear = () => {
        setQuery("");
        setResults([]);
        setTotal(0);
        setChannelType("");
        setStatus("");
        setFromDate("");
        setToDate("");
    };

    const ICON_BUTTON = cn("inline-flex size-9 items-center justify-center rounded-control transition-colors active:scale-[0.96]", FOCUS_RING);
    const FIELD = cn("h-9 w-full rounded-control border border-transparent bg-surface-2 px-3 text-[13px] text-ink transition-colors hover:bg-surface-3", FOCUS_RING);

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Rechercher dans les messages"
            size="lg"
            className={className}
            contentClassName="p-0"
        >
            {/* Search field and its tools */}
            <div className="border-b border-line-subtle px-6 py-4">
                <div className="flex items-center gap-2">
                    <div className="relative min-w-0 flex-1">
                        <label htmlFor="comms-search-input" className="sr-only">
                            Mots à rechercher
                        </label>
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" absoluteStrokeWidth aria-hidden />
                        <input
                            id="comms-search-input"
                            ref={inputRef}
                            type="search"
                            value={query}
                            onChange={(e) => handleQueryChange(e.target.value)}
                            placeholder="2 caractères au moins"
                            className={cn("h-10 w-full rounded-control border border-transparent bg-surface-2 pl-9 pr-9 text-[14px] text-ink placeholder:text-ink-4 transition-colors hover:bg-surface-3", FOCUS_RING)}
                        />
                        {isLoading && <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-ink-3 motion-reduce:animate-none" aria-hidden />}
                    </div>
                    {(query || channelType || status || fromDate || toDate) && (
                        <button type="button" onClick={handleClear} aria-label="Effacer la recherche et les filtres" className={cn(ICON_BUTTON, "text-ink-3 hover:bg-surface-3 hover:text-ink")}>
                            <X className="size-4" absoluteStrokeWidth aria-hidden />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setShowFilters(!showFilters)}
                        aria-pressed={showFilters}
                        aria-label="Filtres"
                        className={cn(ICON_BUTTON, showFilters ? "bg-primary-50 text-primary-700" : "text-ink-3 hover:bg-surface-3 hover:text-ink")}
                    >
                        <Filter className="size-4" absoluteStrokeWidth aria-hidden />
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowSaved(!showSaved)}
                        aria-pressed={showSaved}
                        aria-label="Recherches enregistrées"
                        className={cn(ICON_BUTTON, showSaved ? "bg-primary-50 text-primary-700" : "text-ink-3 hover:bg-surface-3 hover:text-ink")}
                    >
                        <Bookmark className="size-4" absoluteStrokeWidth aria-hidden />
                    </button>
                </div>

                {/* Filters */}
                {showFilters && (
                    <div className="mt-4 grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="comms-search-channel" className="mb-1 block text-[12px] text-ink-3">Canal</label>
                            <select
                                id="comms-search-channel"
                                value={channelType}
                                onChange={(e) => setChannelType(e.target.value as CommsChannelType | "")}
                                className={FIELD}
                            >
                                {CHANNEL_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="comms-search-status" className="mb-1 block text-[12px] text-ink-3">Statut</label>
                            <select
                                id="comms-search-status"
                                value={status}
                                onChange={(e) => setStatus(e.target.value as CommsThreadStatus | "")}
                                className={FIELD}
                            >
                                {STATUS_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="comms-search-from" className="mb-1 block text-[12px] text-ink-3">Du</label>
                            <DateInput id="comms-search-from" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={FIELD} />
                        </div>
                        <div>
                            <label htmlFor="comms-search-to" className="mb-1 block text-[12px] text-ink-3">Au</label>
                            <DateInput id="comms-search-to" value={toDate} onChange={(e) => setToDate(e.target.value)} className={FIELD} />
                        </div>
                    </div>
                )}

                {/* Saved searches */}
                {showSaved && (
                    <div className="mt-4 overflow-hidden rounded-panel bg-surface-2">
                        <div className="flex items-center justify-between px-3 py-2 text-[12px] font-medium text-ink-2">
                            <span>Recherches enregistrées</span>
                            {query && (
                                <button type="button" onClick={() => setShowSaveDialog(true)} className={cn("rounded-[6px] text-link hover:underline underline-offset-2", FOCUS_RING)}>
                                    Enregistrer cette recherche
                                </button>
                            )}
                        </div>
                        {savedSearches.length === 0 ? (
                            <p className="px-3 pb-4 pt-1 text-center text-[13px] text-ink-3">
                                Aucune recherche enregistrée. Tapez une recherche, puis « Enregistrer cette recherche ».
                            </p>
                        ) : (
                            <ul className="max-h-48 overflow-y-auto">
                                {savedSearches.map((saved) => (
                                    <li key={saved.id} className="flex items-center justify-between gap-2 px-3 py-1.5 transition-colors hover:bg-surface-3">
                                        <button type="button" onClick={() => handleLoadSavedSearch(saved)} className={cn("min-w-0 flex-1 rounded-[6px] text-left", FOCUS_RING)}>
                                            <span className="block truncate text-[13px] font-medium text-ink">{saved.name}</span>
                                            <span className="block truncate text-[12px] text-ink-3">{saved.query}</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteSavedSearch(saved.id)}
                                            aria-label={`Supprimer la recherche « ${saved.name} »`}
                                            className={cn(ICON_BUTTON, "size-8 text-ink-3 hover:bg-danger-soft hover:text-danger-ink")}
                                        >
                                            <Trash2 className="size-4" absoluteStrokeWidth aria-hidden />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {showSaveDialog && (
                            <div className="border-t border-line-subtle p-3">
                                <label htmlFor="comms-search-save-name" className="mb-1 block text-[12px] text-ink-3">
                                    Nom de la recherche
                                </label>
                                <input
                                    id="comms-search-save-name"
                                    type="text"
                                    value={saveName}
                                    onChange={(e) => setSaveName(e.target.value)}
                                    className={cn(FIELD, "mb-2 bg-surface")}
                                    autoFocus
                                />
                                <div className="flex gap-2">
                                    <Button variant="ghost" size="sm" className="flex-1" onClick={() => setShowSaveDialog(false)}>
                                        Annuler
                                    </Button>
                                    <Button variant="primary" size="sm" className="flex-1" onClick={handleSaveSearch} disabled={!saveName.trim()}>
                                        Enregistrer
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Results */}
            <p role="status" className="sr-only">
                {isLoading ? "Recherche en cours" : query.trim().length >= 2 ? `${total} résultat${total > 1 ? "s" : ""}` : ""}
            </p>
            <div className="max-h-[50vh] overflow-y-auto">
                {searchFailed ? (
                    <p className="px-6 py-8 text-center text-[13px] text-danger-ink" role="alert">
                        La recherche n&apos;a pas abouti. Vérifiez votre connexion, puis modifiez la recherche pour réessayer.
                    </p>
                ) : results.length === 0 && query.trim().length >= 2 && !isLoading ? (
                    <div className="px-6 py-8 text-center text-[13px] text-ink-3">
                        <p>Aucun résultat pour « {query} ».</p>
                        <p className="mt-1">Essayez un autre mot ou retirez des filtres.</p>
                    </div>
                ) : results.length === 0 && query.trim().length < 2 ? (
                    <p className="px-6 py-8 text-center text-[13px] text-ink-3">Tapez au moins 2 caractères pour rechercher.</p>
                ) : (
                    <>
                        {total > 0 && (
                            <div className="px-6 py-2 text-[12px] text-ink-3 tabular-nums">
                                {total} résultat{total > 1 ? "s" : ""}
                            </div>
                        )}
                        <ul>
                            {results.map((result) => (
                                <li key={`${result.type}-${result.id}`}>
                                    <button
                                        type="button"
                                        onClick={() => handleResultClick(result)}
                                        className={cn("w-full px-6 py-3 text-left transition-colors hover:bg-surface-2", FOCUS_RING)}
                                    >
                                        <span className="flex items-start gap-3">
                                            <span
                                                aria-hidden
                                                className={cn(
                                                    "flex size-8 shrink-0 items-center justify-center rounded-control",
                                                    result.type === "thread" ? "bg-primary-50 text-primary-700" : "bg-surface-3 text-ink-2",
                                                )}
                                            >
                                                {result.type === "thread" ? <FileText className="size-4" absoluteStrokeWidth /> : <MessageSquare className="size-4" absoluteStrokeWidth />}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="mb-1 flex items-center gap-2">
                                                    <span className="truncate text-[14px] font-medium text-ink">{result.threadSubject}</span>
                                                    <span className="rounded-[6px] bg-surface-3 px-1.5 py-0.5 text-[12px] text-ink-2">{result.channelName}</span>
                                                </span>
                                                <span
                                                    className="line-clamp-2 block text-[13px] text-ink-2"
                                                    dangerouslySetInnerHTML={{ __html: result.highlightedContent }}
                                                />
                                                <span className="mt-1 block text-[12px] text-ink-3">
                                                    {result.author.name}, le {format(new Date(result.createdAt), "d MMM yyyy", { locale: fr })}
                                                </span>
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                        {hasMore && (
                            <div className="p-4 text-center">
                                <Button variant="secondary" size="sm" onClick={handleLoadMore} isLoading={isLoading}>
                                    <ChevronDown className="size-4" absoluteStrokeWidth aria-hidden />
                                    Charger plus
                                </Button>
                            </div>
                        )}
                    </>
                )}
            </div>
        </Modal>
    );
}

export default SearchPanel;
