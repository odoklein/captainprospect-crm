"use client";

// ============================================
// LIST DETAIL (portail SDR) — the prospects of one list, 20 per page.
// Search and pages run on the server (GET /api/lists/[id]/companies?page=…),
// which also checks the list's mission is in the caller's scope.
// View, search and page live in the URL (?view=&q=&page=).
// ============================================

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Button, DataTable, IconButton, Input, LoadError, SegmentedControl } from "@/components/ui";
import type { Column } from "@/components/ui/DataTable";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import {
    ArrowLeft,
    Building2,
    Users,
    RefreshCw,
    Search,
    ChevronLeft,
    ChevronRight,
    Phone,
} from "@/components/icons";

const UnifiedActionDrawer = dynamic(
    () => import("@/components/drawers/UnifiedActionDrawer").then((m) => ({ default: m.UnifiedActionDrawer })),
    { ssr: false },
);

// ============================================
// TYPES
// ============================================

interface ListHeader {
    id: string;
    name: string;
    type: string;
    source: string | null;
    mission: {
        id: string;
        name: string;
        client: { name: string };
    };
    _count: { companies: number };
}

interface ContactRow {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
    title: string | null;
    companyId: string;
    company: { id: string; name: string };
}

interface CompanyRow {
    id: string;
    name: string;
    industry: string | null;
    country: string | null;
    website: string | null;
    phone: string | null;
    customData?: Record<string, unknown> | null;
    _count: { contacts: number };
}

interface PageResponse<T> {
    items: T[];
    total: number;
    page: number;
    pageSize: number;
    list: ListHeader;
}

type View = "contacts" | "companies";

const PAGE_SIZE = 20;
const CARD = "rounded-card border border-transparent bg-surface shadow-edge";

class HttpError extends Error {
    constructor(message: string, public status: number) {
        super(message);
    }
}

const fmt = (n: number) => n.toLocaleString("fr-FR");
const fullName = (c: { firstName: string | null; lastName: string | null }) =>
    [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || "Contact sans nom";

const formatCustomFieldLabel = (fieldKey: string): string =>
    fieldKey
        .replace(/_/g, " ")
        .split(" ")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" ");

// ============================================
// SDR LIST DETAIL PAGE
// ============================================

export default function SDRListDetailPage({ params }: { params: Promise<{ id: string }> }) {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();

    const [listId, setListId] = useState<string>("");
    useEffect(() => {
        params.then((p) => setListId(p.id));
    }, [params]);

    const view: View = searchParams.get("view") === "companies" ? "companies" : "contacts";
    const urlQuery = searchParams.get("q") ?? "";
    const page = Math.max(1, Number(searchParams.get("page")) || 1);

    const setParams = (patch: Record<string, string | null>, resetPage = true) => {
        const next = new URLSearchParams(searchParams.toString());
        for (const [k, v] of Object.entries(patch)) {
            if (!v || (k === "view" && v === "contacts") || (k === "page" && v === "1")) next.delete(k);
            else next.set(k, v);
        }
        if (resetPage && !("page" in patch)) next.delete("page");
        const qs = next.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    };

    // Search box: local text, written to the URL after a pause.
    const [query, setQuery] = useState(urlQuery);
    const [syncedQ, setSyncedQ] = useState(urlQuery);
    if (syncedQ !== urlQuery) {
        setSyncedQ(urlQuery);
        setQuery(urlQuery);
    }
    useEffect(() => {
        if (query.trim() === urlQuery) return;
        const t = setTimeout(() => setParams({ q: query.trim() || null }), 300);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [query, urlQuery]);

    const dataQuery = useQuery<PageResponse<ContactRow | CompanyRow>, HttpError>({
        queryKey: ["sdr", "list", listId, view, urlQuery, page],
        enabled: !!listId,
        placeholderData: keepPreviousData,
        retry: (count, err) => err.status !== 403 && err.status !== 404 && count < 2,
        queryFn: async () => {
            const p = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), view });
            if (urlQuery) p.set("q", urlQuery);
            const res = await fetch(`/api/lists/${listId}/companies?${p}`, { cache: "no-store" });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) throw new HttpError(json?.error || `Erreur ${res.status}`, res.status);
            return json.data;
        },
    });
    const { data, error, isFetching, isPlaceholderData, refetch } = dataQuery;
    const list = data?.list ?? null;

    // Drawer: the UnifiedActionDrawer (contact or company fiche: view, edit, act)
    const [drawerTarget, setDrawerTarget] = useState<{ contactId: string | null; companyId: string } | null>(null);

    // Open a fiche from the URL (e.g. from global search), once.
    const appliedUrlDrawer = useRef(false);
    useEffect(() => {
        const contactId = searchParams.get("contactId");
        const companyId = searchParams.get("companyId");
        if (appliedUrlDrawer.current || !companyId || !list) return;
        appliedUrlDrawer.current = true;
        setDrawerTarget({ contactId: contactId || null, companyId });
        setParams({ contactId: null, companyId: null }, false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams, list]);

    // Edits made inside the drawer don't flow back through callbacks: re-pull on close.
    const closeDrawer = () => {
        setDrawerTarget(null);
        void refetch();
    };

    const callOnThisList = () => {
        if (!list) return;
        try {
            localStorage.setItem("sdr_selected_mission", list.mission.id);
            localStorage.setItem("sdr_selected_list", list.id);
        } catch {
            /* storage unavailable: the calling screen picks its default list */
        }
        router.push("/sdr/action");
    };

    // ============================================
    // COLUMNS
    // ============================================

    const companyItems = view === "companies" ? ((data?.items ?? []) as CompanyRow[]) : [];
    const contactItems = view === "contacts" ? ((data?.items ?? []) as ContactRow[]) : [];

    const customCompanyFieldKeys = Array.from(
        new Set(companyItems.flatMap((company) => (company.customData ? Object.keys(company.customData) : []))),
    );

    const nameButton = (label: string, sub: string | null, onClick: () => void, icon: ReactNode) => (
        <button
            type="button"
            onClick={onClick}
            className={cn("group flex min-w-0 items-center gap-3 rounded-control text-left", FOCUS_RING)}
        >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-surface-3 text-ink-3" aria-hidden>
                {icon}
            </span>
            <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-ink group-hover:text-primary-700" title={label}>
                    {label}
                </span>
                {sub && <span className="block truncate text-[12px] text-ink-3" title={sub}>{sub}</span>}
            </span>
        </button>
    );

    const companyColumns: Column<CompanyRow>[] = [
        {
            key: "name",
            header: "Société",
            render: (_, company) =>
                nameButton(
                    company.name,
                    company.website,
                    () => setDrawerTarget({ contactId: null, companyId: company.id }),
                    <Building2 className="size-4" absoluteStrokeWidth />,
                ),
        },
        {
            key: "industry",
            header: "Secteur",
            render: (value) => <span className="text-ink-2">{value || <span className="text-ink-4">Non renseigné</span>}</span>,
        },
        {
            key: "country",
            header: "Pays",
            render: (value) => <span className="text-ink-2">{value || <span className="text-ink-4">Non renseigné</span>}</span>,
        },
        {
            key: "contacts",
            header: "Contacts",
            render: (_, company) => <span className="tabular-nums text-ink-2">{fmt(company._count.contacts)}</span>,
        },
        ...customCompanyFieldKeys.map<Column<CompanyRow>>((fieldKey) => ({
            key: `custom_${fieldKey}`,
            header: formatCustomFieldLabel(fieldKey),
            importance: "secondary",
            render: (_, company) => {
                const value = company.customData ? company.customData[fieldKey] : undefined;
                if (value === null || value === undefined || value === "") return <span className="text-ink-4">Vide</span>;
                return <span className="text-ink-2">{String(value)}</span>;
            },
        })),
    ];

    const contactColumns: Column<ContactRow>[] = [
        {
            key: "firstName",
            header: "Contact",
            render: (_, contact) =>
                nameButton(
                    fullName(contact),
                    contact.title,
                    () => setDrawerTarget({ contactId: contact.id, companyId: contact.companyId }),
                    <Users className="size-4" absoluteStrokeWidth />,
                ),
        },
        {
            key: "company",
            header: "Société",
            render: (_, contact) => <span className="font-medium text-ink-2">{contact.company?.name}</span>,
        },
        {
            key: "email",
            header: "Email",
            render: (value) => (value ? <span className="text-[13px] text-ink-2">{value}</span> : <span className="text-[12px] text-ink-4">Pas d&apos;email</span>),
        },
        {
            key: "phone",
            header: "Téléphone",
            render: (value) => (value ? <span className="text-[13px] tabular-nums text-ink-2">{value}</span> : <span className="text-[12px] text-ink-4">Pas de numéro</span>),
        },
    ];

    // ============================================
    // RENDER
    // ============================================

    const backLink = (
        <Link
            href="/sdr/lists"
            className={cn("inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-ink-3 transition-colors hover:text-ink", FOCUS_RING)}
        >
            <ArrowLeft className="size-4" absoluteStrokeWidth aria-hidden />
            Mes listes
        </Link>
    );

    if (!data && error) {
        const denied = error.status === 403;
        const missing = error.status === 404;
        return (
            <div className="mx-auto max-w-[1600px] space-y-4 p-6">
                {backLink}
                {denied || missing ? (
                    <div role="alert" className={cn(CARD, "px-6 py-12 text-center")}>
                        <p className="text-[14px] font-semibold text-ink">{denied ? "Vous n'avez pas accès à cette liste" : "Liste non trouvée"}</p>
                        <p className="mx-auto mt-1 max-w-[46ch] text-[13px] text-ink-3">
                            {denied
                                ? "Sa mission n'est pas à votre planning du jour. Choisissez une autre liste, ou demandez à votre manager de vous planifier."
                                : "Elle a peut-être été supprimée. Choisissez une autre liste."}
                        </p>
                        <Button variant="secondary" className="mt-4" onClick={() => router.push("/sdr/lists")}>
                            Voir mes listes
                        </Button>
                    </div>
                ) : (
                    <LoadError what="cette liste" onRetry={() => void refetch()} retrying={isFetching} />
                )}
            </div>
        );
    }

    if (!data || !list) {
        return (
            <div className="mx-auto max-w-[1600px] space-y-4 p-6" role="status" aria-label="Chargement de la liste">
                <div className="h-7 w-64 animate-pulse rounded-control bg-surface-3 motion-reduce:animate-none" />
                <div className={cn(CARD, "h-96 animate-pulse motion-reduce:animate-none")} />
            </div>
        );
    }

    const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
    const start = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
    const end = Math.min(data.total, data.page * data.pageSize);
    const noun = view === "contacts" ? (data.total > 1 ? "contacts" : "contact") : data.total > 1 ? "sociétés" : "société";

    const emptyMessage = urlQuery
        ? `Aucun résultat pour « ${urlQuery} ». Changez la recherche.`
        : view === "contacts"
            ? "Aucun contact dans cette liste. Passez à la vue Sociétés pour appeler les sociétés."
            : "Aucune société dans cette liste. Demandez à votre manager de l'importer.";

    return (
        <div className="mx-auto max-w-[1600px] space-y-5 p-6">
            {/* Header */}
            <div className="space-y-3">
                {backLink}
                <header className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                        <h1 className="truncate text-[20px] font-semibold leading-7 tracking-[-0.02em] text-ink" title={list.name}>
                            {list.name}
                        </h1>
                        <p className="text-[13px] text-ink-3">
                            {list.mission.client.name}, mission {list.mission.name}
                        </p>
                    </div>
                    <Button
                        onClick={callOnThisList}
                        leftIcon={<Phone className="size-4" absoluteStrokeWidth aria-hidden />}
                        className="active:scale-[0.96]"
                    >
                        Appeler sur cette liste
                    </Button>
                </header>
            </div>

            {/* Toolbar */}
            <div className="flex flex-wrap items-end gap-3">
                <SegmentedControl
                    ariaLabel="Afficher"
                    size="sm"
                    value={view}
                    onChange={(v) => {
                        setQuery("");
                        setParams({ view: v, q: null });
                    }}
                    options={[
                        { value: "contacts", label: "Contacts", icon: Users },
                        { value: "companies", label: "Sociétés", icon: Building2 },
                    ]}
                />
                <div className="w-full sm:w-80">
                    <Input
                        size="sm"
                        type="search"
                        label={view === "contacts" ? "Rechercher un contact" : "Rechercher une société"}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={view === "contacts" ? "Nom, email ou société" : "Nom ou secteur"}
                        icon={<Search className="size-4" absoluteStrokeWidth aria-hidden />}
                    />
                </div>
                <IconButton
                    icon={RefreshCw}
                    label="Actualiser la liste"
                    variant="outline"
                    size="sm"
                    onClick={() => void refetch()}
                    isLoading={isFetching && !isPlaceholderData}
                    className="ml-auto"
                />
            </div>

            {error && (
                <p role="alert" className="text-[13px] text-danger-ink">
                    La liste n&apos;a pas pu être mise à jour.{" "}
                    <button type="button" className={cn("rounded-sm font-semibold underline", FOCUS_RING)} onClick={() => void refetch()}>
                        Réessayer
                    </button>
                </p>
            )}

            {/* Table */}
            <div
                className={cn(CARD, "overflow-hidden transition-opacity duration-150 motion-reduce:transition-none", isPlaceholderData && "opacity-60")}
                aria-busy={isPlaceholderData || undefined}
            >
                {view === "companies" ? (
                    <DataTable<CompanyRow>
                        data={companyItems}
                        columns={companyColumns}
                        keyField="id"
                        pagination={false}
                        emptyMessage={emptyMessage}
                        enableSecondaryColumnsToggle
                    />
                ) : (
                    <DataTable<ContactRow>
                        data={contactItems}
                        columns={contactColumns}
                        keyField="id"
                        pagination={false}
                        emptyMessage={emptyMessage}
                    />
                )}
                {data.total > 0 && (
                    <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-line-subtle px-4 py-2.5 text-[12px] text-ink-3">
                        <span className="tabular-nums">
                            {fmt(start)} à {fmt(end)} sur {fmt(data.total)} {noun}
                        </span>
                        <div className="flex items-center gap-1">
                            <IconButton
                                icon={ChevronLeft}
                                label="Page précédente"
                                size="sm"
                                disabled={data.page <= 1}
                                onClick={() => setParams({ page: String(data.page - 1) }, false)}
                            />
                            <span className="px-1 tabular-nums">
                                Page {data.page} sur {totalPages}
                            </span>
                            <IconButton
                                icon={ChevronRight}
                                label="Page suivante"
                                size="sm"
                                disabled={data.page >= totalPages}
                                onClick={() => setParams({ page: String(data.page + 1) }, false)}
                            />
                        </div>
                    </nav>
                )}
            </div>

            {drawerTarget && (
                <UnifiedActionDrawer
                    isOpen
                    onClose={closeDrawer}
                    contactId={drawerTarget.contactId}
                    companyId={drawerTarget.companyId}
                    missionId={list.mission.id}
                    missionName={list.mission.name}
                    enableGooglePhoneLookup
                    onActionRecorded={() => void refetch()}
                    onContactSelect={(newContactId) =>
                        setDrawerTarget((prev) => (prev ? { ...prev, contactId: newContactId } : prev))
                    }
                />
            )}
        </div>
    );
}
