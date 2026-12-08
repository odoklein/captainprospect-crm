"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import {
    ChevronUp,
    ChevronDown,
    ArrowLeft,
    ArrowRight,
    Search,
    Minus,
    X,
    Inbox,
    Check,
} from "@/components/icons";
import { cn } from "@/lib/utils";

// ============================================
// DATA TABLE COMPONENT
// BoardUI data table look (MIT, (c) 2026 Mertcan Dundar Esmergul): grey header
// band, hairline row dividers, Previous / numbers / Next footer, blue
// checkboxes with an indeterminate header. Table chrome lives in the
// `.bui-table` rules of app/globals.css.
// ============================================

const CHECKBOX = "inline-flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors cursor-pointer";
const CHECKBOX_ON = "border-blue-600 bg-blue-600 text-white";
const CHECKBOX_OFF = "border-[#d4d4d4] bg-white text-transparent hover:border-blue-500";
const PAGER_BTN = "inline-flex h-8 items-center gap-1 rounded-lg border border-[#e5e5e5] bg-white px-2.5 text-[13px] font-medium text-[#0a0a0a] shadow-[0_1px_1px_0_rgb(0_0_0/0.05)] transition-colors hover:bg-[#fafafa] disabled:cursor-not-allowed disabled:text-[#a3a3a3] disabled:shadow-none disabled:hover:bg-white";

/** Page numbers with ellipses: 1 … 4 5 6 … 12 */
function pageWindow(current: number, total: number): (number | "gap")[] {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const out: (number | "gap")[] = [1];
    const from = Math.max(2, current - 1);
    const to = Math.min(total - 1, current + 1);
    if (from > 2) out.push("gap");
    for (let n = from; n <= to; n++) out.push(n);
    if (to < total - 1) out.push("gap");
    out.push(total);
    return out;
}

export interface Column<T> {
    key: string;
    header: string | React.ReactNode;
    sortable?: boolean;
    /** Path for sorting (e.g. "company.name", "confidence"). Uses key if not set. */
    sortField?: string;
    width?: string;
    /** Column text and header alignment */
    align?: "left" | "center" | "right";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a cell value is whatever row[key] holds
    render?: (value: any, row: T) => React.ReactNode;
    /** Optional importance flag used for primary vs secondary columns */
    importance?: "primary" | "secondary";
    /** Optional custom class for header cell */
    headerClassName?: string;
    /** Optional custom class for body cell */
    className?: string;
}

export type TableDensity = "compact" | "normal" | "comfortable";

interface DataTableProps<T> {
    data: T[];
    columns: Column<T>[];
    keyField: keyof T | ((row: T) => string);
    searchable?: boolean;
    searchPlaceholder?: string;
    searchFields?: (keyof T | string)[];
    pagination?: boolean;
    pageSize?: number;
    loading?: boolean;
    emptyMessage?: string;
    onRowClick?: (row: T) => void;
    /** Optional class name per row (e.g. for highlighting recently updated rows) */
    getRowClassName?: (row: T) => string;
    className?: string;
    /** Enable UI to toggle visibility of columns marked as importance="secondary" */
    enableSecondaryColumnsToggle?: boolean;
    /** Enable row selection with checkboxes */
    selectable?: boolean;
    /** Currently selected row IDs (controlled) */
    selectedIds?: Set<string>;
    /** Callback when selection changes */
    onSelectionChange?: (selectedIds: string[]) => void;
    /** Back to page 1 whenever this changes (external filters on `data`). */
    resetPageKey?: string;
    /** Row density: compact (dense operational tables), normal (default), comfortable */
    density?: TableDensity;
    /** Enable sticky header */
    stickyHeader?: boolean;
    /** Additional controls to display on the right side of the search/toolbar */
    toolbarRight?: React.ReactNode;
    /** "fixed": column widths are honoured and long cells truncate (no horizontal scroll). */
    layout?: "auto" | "fixed";
    /** Row shown as open (e.g. in a side pane beside the table). */
    activeRowKey?: string | null;
    /** ↑/↓ or j/k move a cursor through the rows, Entrée opens it (onRowClick). Off while typing. */
    keyboardNav?: boolean;
}

type SortDirection = "asc" | "desc" | null;

/** Get value from row by key; supports nested paths e.g. "contact.firstName" */
function getValueAtPath<T extends Record<string, unknown>>(row: T, field: string): unknown {
    if (!field.includes(".")) return row[field];
    const parts = field.split(".");
    let current: unknown = row;
    for (const part of parts) {
        current = current != null && typeof current === "object" && part in current
            ? (current as Record<string, unknown>)[part]
            : undefined;
    }
    return current;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are callers' own interfaces (no index signature)
export function DataTable<T extends Record<string, any>>({
    data,
    columns,
    keyField,
    searchable = false,
    searchPlaceholder = "Rechercher...",
    searchFields,
    pagination = true,
    pageSize = 10,
    loading = false,
    emptyMessage = "Aucune donnée",
    onRowClick,
    getRowClassName,
    className,
    enableSecondaryColumnsToggle = false,
    selectable = false,
    selectedIds: controlledSelectedIds,
    onSelectionChange,
    resetPageKey,
    density = "normal",
    stickyHeader = false,
    toolbarRight,
    layout = "auto",
    activeRowKey = null,
    keyboardNav = false,
}: DataTableProps<T>) {
    const [searchQuery, setSearchQuery] = useState("");
    const [internalSelectedIds, setInternalSelectedIds] = useState<Set<string>>(new Set());

    const selectedIds = controlledSelectedIds ?? internalSelectedIds;
    const setSelectedIds = (updater: (prev: Set<string>) => Set<string>) => {
        const next = updater(selectedIds);
        onSelectionChange?.(Array.from(next));
        if (controlledSelectedIds === undefined) {
            setInternalSelectedIds(next);
        }
    };
    const [sortKey, setSortKey] = useState<string | null>(null);
    const [sortDirection, setSortDirection] = useState<SortDirection>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [showSecondaryMenu, setShowSecondaryMenu] = useState(false);

    // Padding per density; colours, borders and header casing come from .bui-table.
    const ds = {
        compact: {
            th: "px-2.5 py-1.5",
            td: "px-2.5 py-1.5 text-[13px] text-[#0a0a0a]",
            checkTh: "w-9 px-2 py-1.5 text-center",
            checkTd: "w-9 px-2 py-1.5 text-center",
        },
        normal: {
            th: "px-3 py-2.5",
            td: "px-3 py-2.5 text-[14px] text-[#0a0a0a]",
            checkTh: "w-11 px-3 py-2.5 text-center",
            checkTd: "w-11 px-3 py-2.5 text-center",
        },
        comfortable: {
            th: "px-4 py-3.5",
            td: "px-4 py-3.5 text-[14px] text-[#0a0a0a]",
            checkTh: "w-12 px-4 py-3.5 text-center",
            checkTd: "w-12 px-4 py-3.5 text-center",
        },
    }[density];

    // Compute secondary columns (those explicitly marked as such)
    const secondaryColumns = useMemo(
        () => columns.filter((c) => c.importance === "secondary"),
        [columns]
    );

    // Visible secondary column keys; by default show none if any secondary exist,
    // otherwise everything is treated as primary for backwards compatibility.
    // Kept by key, so a refresh of the data never hides a column the user chose to show.
    const [visibleSecondaryKeys, setVisibleSecondaryKeys] = useState<string[]>([]);

    const columnsMenuRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!showSecondaryMenu) return;
        const onPointer = (e: PointerEvent) => {
            if (!columnsMenuRef.current?.contains(e.target as Node)) setShowSecondaryMenu(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            setShowSecondaryMenu(false);
            columnsMenuRef.current?.querySelector("button")?.focus();
        };
        document.addEventListener("pointerdown", onPointer);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("pointerdown", onPointer);
            document.removeEventListener("keydown", onKey);
        };
    }, [showSecondaryMenu]);

    // Columns actually rendered in the table (all primaries + visible secondaries)
    const visibleColumns = useMemo(
        () =>
            columns.filter(
                (c) =>
                    c.importance !== "secondary" ||
                    visibleSecondaryKeys.includes(c.key)
            ),
        [columns, visibleSecondaryKeys]
    );

    // Get row key
    const getRowKey = (row: T): string => {
        if (typeof keyField === "function") {
            return keyField(row);
        }
        return String(row[keyField]);
    };

    // Filter data (supports nested paths in searchFields e.g. "contact.firstName")
    const filteredData = useMemo(() => {
        if (!searchQuery.trim()) return data;

        const query = searchQuery.toLowerCase();
        return data.filter((row) => {
            const fieldsToSearch = searchFields || (Object.keys(row) as (keyof T)[]);
            return fieldsToSearch.some((field) => {
                const value = getValueAtPath(row, field as string);
                return value != null && String(value).toLowerCase().includes(query);
            });
        });
    }, [data, searchQuery, searchFields]);

    // Sort data (supports nested paths via sortField)
    const sortedData = useMemo(() => {
        if (!sortKey || !sortDirection) return filteredData;

        const column = columns.find((c) => c.key === sortKey);
        const path = (column?.sortField ?? sortKey) as string;

        return [...filteredData].sort((a, b) => {
            const aVal = getValueAtPath(a, path);
            const bVal = getValueAtPath(b, path);

            if (aVal === bVal) return 0;
            if (aVal == null) return 1;
            if (bVal == null) return -1;

            let comparison: number;
            if (typeof aVal === "number" && typeof bVal === "number") {
                comparison = aVal - bVal;
            } else {
                const aStr = String(aVal).toLowerCase();
                const bStr = String(bVal).toLowerCase();
                comparison = aStr.localeCompare(bStr);
            }
            return sortDirection === "asc" ? (comparison < 0 ? -1 : comparison > 0 ? 1 : 0) : comparison > 0 ? -1 : comparison < 0 ? 1 : 0;
        });
    }, [filteredData, sortKey, sortDirection, columns]);

    // Paginate data
    const paginatedData = useMemo(() => {
        if (!pagination) return sortedData;

        const start = (currentPage - 1) * pageSize;
        return sortedData.slice(start, start + pageSize);
    }, [sortedData, pagination, currentPage, pageSize]);

    const totalPages = Math.ceil(sortedData.length / pageSize);

    // Keyboard cursor: an index into sortedData, so it can cross pages.
    const [cursor, setCursor] = useState<number | null>(null);
    const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
    const cursorKey = cursor !== null && sortedData[cursor] ? getRowKey(sortedData[cursor]) : null;
    useEffect(() => {
        if (!keyboardNav) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
            if (!sortedData.length) return;
            // Arrows and Entrée keep their meaning on a focused control (segmented
            // control, button, link…); j / k work from anywhere but a text field.
            const onControl = !!el && el !== document.body && !!el.closest("button, a, [role]");
            const down = e.key === "j" || (e.key === "ArrowDown" && !onControl);
            const up = e.key === "k" || (e.key === "ArrowUp" && !onControl);
            if (down || up) {
                e.preventDefault();
                const first = pagination ? (currentPage - 1) * pageSize : 0;
                const next = cursor === null ? first : Math.max(0, Math.min(sortedData.length - 1, cursor + (down ? 1 : -1)));
                setCursor(next);
                if (pagination) setCurrentPage(Math.floor(next / pageSize) + 1);
                const key = getRowKey(sortedData[next]);
                requestAnimationFrame(() => rowRefs.current.get(key)?.scrollIntoView({ block: "nearest" }));
            } else if (e.key === "Enter" && !onControl && cursor !== null && sortedData[cursor]) {
                e.preventDefault();
                onRowClick?.(sortedData[cursor]);
            } else if (e.key === "Escape" && cursor !== null) {
                setCursor(null);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
        // getRowKey is derived from keyField
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [keyboardNav, sortedData, cursor, currentPage, pageSize, pagination, onRowClick]);

    // Reset to first page only when search query changes (not when data changes e.g. after quick action)
    useEffect(() => {
        setCurrentPage(1);
    }, [searchQuery, resetPageKey]);

    // When data length changes (e.g. row removed), clamp current page so we don't show an empty page
    useEffect(() => {
        if (!pagination || totalPages < 1) return;
        setCurrentPage((p) => Math.min(p, totalPages));
    }, [sortedData.length, pageSize, pagination, totalPages]);

    // Handle row selection toggle
    const toggleRowSelection = (rowKey: string, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(rowKey)) next.delete(rowKey);
            else next.add(rowKey);
            return next;
        });
    };

    // Handle select all on current page
    const toggleSelectAllOnPage = (e: React.MouseEvent) => {
        e.stopPropagation();
        const pageKeys = paginatedData.map((r) => getRowKey(r));
        const allSelected = pageKeys.every((k) => selectedIds.has(k));
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (allSelected) {
                pageKeys.forEach((k) => next.delete(k));
            } else {
                pageKeys.forEach((k) => next.add(k));
            }
            return next;
        });
    };

    const allOnPageSelected = selectable && paginatedData.length > 0 && paginatedData.every((r) => selectedIds.has(getRowKey(r)));
    const someOnPageSelected = selectable && paginatedData.some((r) => selectedIds.has(getRowKey(r)));
    const allSelected = selectable && sortedData.length > 0 && sortedData.every((r) => selectedIds.has(getRowKey(r)));

    const toggleSelectAll = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (allSelected) {
            setSelectedIds(() => new Set());
        } else {
            const allKeys = sortedData.map((r) => getRowKey(r));
            setSelectedIds(() => new Set(allKeys));
        }
    };

    // Handle sort
    const handleSort = (key: string) => {
        if (sortKey === key) {
            if (sortDirection === "asc") {
                setSortDirection("desc");
            } else if (sortDirection === "desc") {
                setSortKey(null);
                setSortDirection(null);
            }
        } else {
            setSortKey(key);
            setSortDirection("asc");
        }
    };

    const hasToolbar = searchable || enableSecondaryColumnsToggle || toolbarRight;

    const checkbox = (state: "on" | "off" | "mixed", onClick: (e: React.MouseEvent) => void, label: string) => (
        <button
            type="button"
            onClick={onClick}
            className={cn(CHECKBOX, state === "off" ? CHECKBOX_OFF : CHECKBOX_ON)}
            aria-label={label}
            aria-pressed={state === "mixed" ? "mixed" : state === "on"}
        >
            {state === "on" ? <Check className="size-3" strokeWidth={3} /> : state === "mixed" ? <Minus className="size-3" strokeWidth={3} /> : null}
        </button>
    );

    return (
        <div className={cn("space-y-0", className)}>
            {/* Toolbar */}
            {hasToolbar && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-3 pb-3 pt-1">
                    {/* Search */}
                    {searchable ? (
                        <div className="relative min-w-[200px] max-w-sm flex-1">
                            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#a3a3a3]" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder={searchPlaceholder}
                                aria-label="Rechercher dans le tableau"
                                className="h-9 w-full rounded-xl border border-transparent bg-[#f7f7f7] pl-9 pr-8 text-[14px] text-[#0a0a0a] transition-colors placeholder:text-[#a3a3a3] focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery("")}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#a3a3a3] transition-colors hover:bg-[#ebebeb] hover:text-[#0a0a0a]"
                                    aria-label="Effacer la recherche"
                                >
                                    <X className="size-3.5" />
                                </button>
                            )}
                        </div>
                    ) : <div />}

                    {/* Right Controls */}
                    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2.5 sm:ml-auto">
                        {/* Secondary columns toggle */}
                        {enableSecondaryColumnsToggle && secondaryColumns.length > 0 && (
                            <div ref={columnsMenuRef} className="relative">
                                <button
                                    type="button"
                                    aria-expanded={showSecondaryMenu}
                                    onClick={() => setShowSecondaryMenu((v) => !v)}
                                    className={PAGER_BTN}
                                >
                                    Colonnes
                                    <ChevronDown className="size-3.5 text-[#a3a3a3]" />
                                </button>
                                {showSecondaryMenu && (
                                    <div className="absolute right-0 top-full z-20 mt-1 w-56 rounded-xl border border-[#ebebeb] bg-white shadow-[0_8px_24px_-8px_rgb(0_0_0/0.18)]">
                                        <div className="border-b border-[#ebebeb] px-3 py-2">
                                            <p className="text-[12px] font-medium text-[#858585]">Afficher / masquer</p>
                                        </div>
                                        <div className="max-h-64 overflow-y-auto py-1">
                                            {secondaryColumns.map((col) => {
                                                const checked = visibleSecondaryKeys.includes(col.key);
                                                return (
                                                    <label
                                                        key={col.key}
                                                        className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] text-[#0a0a0a] hover:bg-[#f7f7f7]"
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            className="size-4 rounded border-[#d4d4d4] text-blue-600 focus:ring-blue-500"
                                                            checked={checked}
                                                            onChange={() => {
                                                                setVisibleSecondaryKeys((prev) =>
                                                                    checked
                                                                        ? prev.filter((k) => k !== col.key)
                                                                        : [...prev, col.key]
                                                                );
                                                            }}
                                                        />
                                                        <span>
                                                            {typeof col.header === "string"
                                                                ? col.header
                                                                : col.key}
                                                        </span>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {toolbarRight}
                    </div>
                </div>
            )}

            {/* Select all prompt bar */}
            {selectable && sortedData.length > 0 && selectedIds.size > 0 && (
                <div className="mx-3 mb-2 flex items-center justify-between rounded-lg bg-blue-50 px-3 py-1.5 text-[13px]">
                    <span className="font-medium text-blue-900">
                        {selectedIds.size} {selectedIds.size > 1 ? "éléments sélectionnés" : "élément sélectionné"}
                    </span>
                    <button
                        type="button"
                        onClick={toggleSelectAll}
                        className="font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                    >
                        {allSelected ? "Tout désélectionner" : `Sélectionner tous les ${sortedData.length}`}
                    </button>
                </div>
            )}

            {/* Table Viewport */}
            <div className="overflow-x-auto">
                <table className={cn("bui-table bui-table-dense", layout === "fixed" && "table-fixed")}>
                    <thead className={cn(stickyHeader && "sticky top-0 z-10")}>
                        <tr>
                            {selectable && (
                                <th
                                    className={ds.checkTh}
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    {checkbox(
                                        allOnPageSelected ? "on" : someOnPageSelected ? "mixed" : "off",
                                        toggleSelectAllOnPage,
                                        allOnPageSelected ? "Désélectionner la page" : "Sélectionner la page",
                                    )}
                                </th>
                            )}
                            {visibleColumns.map((column) => {
                                const alignClass = column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : "text-left";
                                const alignJustify = column.align === "right" ? "justify-end" : column.align === "center" ? "justify-center" : "justify-start";
                                const sorted = sortKey === column.key && sortDirection;
                                const HeaderTag = column.sortable ? "button" : "div";
                                return (
                                    <th
                                        key={column.key}
                                        className={cn(
                                            ds.th,
                                            alignClass,
                                            column.sortable && "group/th cursor-pointer select-none transition-colors hover:text-[#0a0a0a]",
                                            column.headerClassName
                                        )}
                                        style={{ width: column.width }}
                                        aria-sort={sorted ? (sorted === "asc" ? "ascending" : "descending") : undefined}
                                        onClick={() => column.sortable && handleSort(column.key)}
                                    >
                                        {/* A real button when it sorts: its click (or Entrée) bubbles to the cell. */}
                                        <HeaderTag {...(column.sortable && { type: "button" as const })} className={cn("inline-flex items-center gap-1.5 rounded-sm", alignJustify)}>
                                            {typeof column.header === "string" ? (
                                                <span>{column.header}</span>
                                            ) : (
                                                column.header
                                            )}
                                            {column.sortable && (
                                                sorted === "asc" ? (
                                                    <ChevronUp className="size-3.5 shrink-0 text-[#0a0a0a]" />
                                                ) : (
                                                    <ChevronDown
                                                        className={cn(
                                                            "size-3.5 shrink-0 transition-opacity",
                                                            sorted === "desc" ? "text-[#0a0a0a]" : "text-[#a3a3a3] opacity-0 group-hover/th:opacity-100 group-focus-within/th:opacity-100",
                                                        )}
                                                    />
                                                )
                                            )}
                                        </HeaderTag>
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr>
                                <td
                                    colSpan={visibleColumns.length + (selectable ? 1 : 0)}
                                    className="px-4 py-12 text-center"
                                >
                                    <div className="flex flex-col items-center gap-2.5">
                                        <div className="size-7 animate-spin rounded-full border-[2.5px] border-blue-600 border-t-transparent" />
                                        <span className="text-[13px] font-medium text-[#737373]">Chargement des données...</span>
                                    </div>
                                </td>
                            </tr>
                        ) : paginatedData.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={visibleColumns.length + (selectable ? 1 : 0)}
                                    className="px-4 py-12 text-center"
                                >
                                    <div className="flex flex-col items-center gap-2">
                                        <div className="flex size-10 items-center justify-center rounded-xl bg-[#f7f7f7]">
                                            <Inbox className="size-5 text-[#a3a3a3]" />
                                        </div>
                                        <p className="text-[13px] font-medium text-[#737373]">{emptyMessage}</p>
                                    </div>
                                </td>
                            </tr>
                        ) : (
                            paginatedData.map((row) => {
                                const rowKey = getRowKey(row);
                                const isSelected = selectedIds.has(rowKey);
                                const isActive = activeRowKey !== null && activeRowKey === rowKey;
                                const isCursor = keyboardNav && cursorKey === rowKey;
                                return (
                                    <tr
                                        key={rowKey}
                                        ref={(el) => {
                                            if (el) rowRefs.current.set(rowKey, el);
                                            else rowRefs.current.delete(rowKey);
                                        }}
                                        onClick={() => {
                                            if (keyboardNav) setCursor(sortedData.indexOf(row));
                                            onRowClick?.(row);
                                        }}
                                        aria-current={isActive ? "true" : undefined}
                                        data-cursor={isCursor ? "" : undefined}
                                        className={cn(
                                            "group",
                                            onRowClick && "cursor-pointer",
                                            selectable && isSelected && "bg-[#f7f7f7]",
                                            getRowClassName?.(row),
                                            isCursor && "bg-[#f7f7f7] [&>td:first-child]:shadow-[inset_2px_0_0_#d4d4d4]",
                                            isActive && "!bg-blue-50 [&>td:first-child]:shadow-[inset_2px_0_0_var(--color-primary)]",
                                        )}
                                    >
                                        {selectable && (
                                            <td
                                                className={ds.checkTd}
                                                onClick={(e) => toggleRowSelection(rowKey, e)}
                                            >
                                                {checkbox(
                                                    isSelected ? "on" : "off",
                                                    (e) => {
                                                        e.stopPropagation();
                                                        toggleRowSelection(rowKey);
                                                    },
                                                    isSelected ? "Désélectionner" : "Sélectionner",
                                                )}
                                            </td>
                                        )}
                                        {visibleColumns.map((column) => {
                                            const alignClass = column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : "text-left";
                                            return (
                                                <td
                                                    key={column.key}
                                                    className={cn(ds.td, alignClass, column.className)}
                                                >
                                                    {column.render
                                                        ? column.render(row[column.key], row)
                                                        : row[column.key]}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {/* Pagination: Previous / page numbers / Next */}
            {pagination && totalPages > 1 && (
                <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-2 px-3 pb-1 pt-3">
                    <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className={PAGER_BTN}
                    >
                        <ArrowLeft className="size-4" />
                        Précédent
                    </button>

                    <div className="flex items-center gap-2">
                        <span className="hidden text-[12px] tabular-nums text-[#a3a3a3] sm:inline">
                            {((currentPage - 1) * pageSize) + 1}–{Math.min(currentPage * pageSize, sortedData.length)} sur {sortedData.length}
                        </span>
                        <ul className="flex items-center gap-0.5">
                            {pageWindow(currentPage, totalPages).map((n, i) =>
                                n === "gap" ? (
                                    <li key={`gap-${i}`} className="flex size-8 items-center justify-center text-[13px] text-[#a3a3a3]" aria-hidden>…</li>
                                ) : (
                                    <li key={n}>
                                        <button
                                            type="button"
                                            onClick={() => setCurrentPage(n)}
                                            aria-label={`Page ${n}`}
                                            aria-current={n === currentPage ? "page" : undefined}
                                            className={cn(
                                                "flex size-8 items-center justify-center rounded-lg text-[13px] font-medium tabular-nums transition-colors",
                                                n === currentPage
                                                    ? "bg-[#f0f0f0] text-[#0a0a0a]"
                                                    : "text-[#737373] hover:bg-[#f7f7f7] hover:text-[#0a0a0a]",
                                            )}
                                        >
                                            {n}
                                        </button>
                                    </li>
                                ),
                            )}
                        </ul>
                    </div>

                    <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                        className={PAGER_BTN}
                    >
                        Suivant
                        <ArrowRight className="size-4" />
                    </button>
                </nav>
            )}
        </div>
    );
}

export default DataTable;
