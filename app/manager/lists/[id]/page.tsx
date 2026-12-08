"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
    Archive, ArchiveRestore, ArrowLeft, Building2, ChevronDown, Download, Edit, MoreHorizontal, Phone, Plus, RefreshCw, Trash2, Upload, UserPlus,
} from "@/components/icons";
import { Button, ConfirmModal, ContextMenu, DataTable, useContextMenu, useToast } from "@/components/ui";
import type { Column } from "@/components/ui/DataTable";
import { BOARD_CARD } from "@/components/ui/board";
import { ExclusionBadge } from "@/components/exclusions/ExclusionBadge";
import { api } from "@/components/lists/import/api";
import { num, plural } from "@/components/lists/import/source";
import { listState, StateLabel } from "@/components/lists/ListState";
import { ListSummary } from "@/components/lists/ListSummary";
import {
    EmptyBlock, FacetSelect, ICON_CONTROL, LoadingBar, PRIMARY_CONTROL, TableSkeleton, ViewTabs, WorkspaceFrame, WorkspaceHeader, WorkspaceMain,
} from "@/components/workspace/Workspace";
import { listStock, type ListReach } from "@/lib/lists/stock";
import type { ListReadiness } from "@/lib/lists/readiness";
import type { ListHealthMetrics } from "@/lib/types/health";
import { cn } from "@/lib/utils";

const CompanyDrawer = dynamic(() => import("@/components/drawers/CompanyDrawer").then((m) => ({ default: m.CompanyDrawer })), { ssr: false });
const ContactDrawer = dynamic(() => import("@/components/drawers/ContactDrawer").then((m) => ({ default: m.ContactDrawer })), { ssr: false });
const UnifiedActionDrawer = dynamic(() => import("@/components/drawers/UnifiedActionDrawer").then((m) => ({ default: m.UnifiedActionDrawer })), { ssr: false });

// ============================================
// /manager/lists/[id] — one list: where it stands in one card, then its
// companies and people. Pace, results and SDRs open on demand (ListSummary).
// ============================================

interface ListDetail {
    id: string;
    name: string;
    type: string;
    source: string | null;
    isActive: boolean;
    isArchived: boolean;
    mission: { id: string; name: string; client: { name: string } | null };
    reach: ListReach;
    readiness: ListReadiness | null;
}

interface Contact {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
    title: string | null;
    linkedin: string | null;
    status: "INCOMPLETE" | "PARTIAL" | "ACTIONABLE";
    companyId: string;
    excludedAt?: string | null;
}

interface Company {
    id: string;
    name: string;
    industry: string | null;
    country: string | null;
    website: string | null;
    phone: string | null;
    size: string | null;
    status: "INCOMPLETE" | "PARTIAL" | "ACTIONABLE";
    customData?: Record<string, unknown> | null;
    _count: { contacts: number };
    contacts: Contact[];
    excludedAt?: string | null;
    exclusionReason?: string | null;
    exclusionExpiresAt?: string | null;
}

interface ClientInterlocuteur {
    id: string;
    firstName: string;
    lastName: string;
    title?: string;
    emails: { value: string; label: string; isPrimary: boolean }[];
    phones: { value: string; label: string; isPrimary: boolean }[];
    bookingLinks: { label: string; url: string; durationMinutes: number }[];
    isActive: boolean;
}

type Way = "phone" | "email" | "none";
type CompanyRow = Company & { way: Way; people: string };
type ContactRow = Contact & { companyName: string; fullName: string; way: Way; dial: string };
type View = "companies" | "contacts";

const WAYS: { id: Way; label: string }[] = [
    { id: "phone", label: "Avec un numéro" },
    { id: "email", label: "Email seulement" },
    { id: "none", label: "Injoignables" },
];

const nameOf = (c: Contact) => [c.firstName, c.lastName].filter(Boolean).join(" ");
const webUrl = (v: string) => (/^https?:\/\//i.test(v) ? v : `https://${v}`);
const stop = (e: React.MouseEvent) => e.stopPropagation();
const Missing = () => <span className="text-ink-3">Aucun</span>;
/** « code_naf » and « codeNaf » read « Code naf »; names typed at import stay as they are. */
const fieldName = (key: string) => {
    if (key === "additionalPhones") return "Autres numéros";
    const words = key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`);
    return words.charAt(0).toUpperCase() + words.slice(1);
};
const fieldText = (v: unknown) =>
    v === null || v === undefined ? "" : Array.isArray(v) ? v.filter((x) => typeof x !== "object").join(", ") : typeof v === "object" ? "" : String(v);

const TITLE_BUTTON = "block max-w-full truncate rounded-sm text-left font-medium text-ink hover:underline";

export default function ListDetailPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const router = useRouter();
    const searchParams = useSearchParams();
    const queries = useQueryClient();
    const { success, error: showError, addToast } = useToast();

    const listQuery = useQuery({ queryKey: ["list", id], queryFn: () => api<ListDetail>(`/api/lists/${id}`) });
    const companiesQuery = useQuery({ queryKey: ["list", id, "companies"], queryFn: () => api<Company[]>(`/api/lists/${id}/companies`) });
    const healthQuery = useQuery({ queryKey: ["list", id, "health"], queryFn: () => api<ListHealthMetrics>(`/api/lists/${id}/health`), staleTime: 2 * 60_000 });
    const list = listQuery.data;
    const companies = companiesQuery.data;
    const refresh = () => queries.invalidateQueries({ queryKey: ["list", id] });

    const missionId = list?.mission.id;
    const { data: booking } = useQuery({
        queryKey: ["mission-client-booking", missionId],
        queryFn: () => api<{ bookingUrl: string | null; interlocuteurs: ClientInterlocuteur[] }>(`/api/missions/${missionId}/client-booking`),
        enabled: Boolean(missionId),
        staleTime: 5 * 60_000,
    });

    const [view, setView] = useState<View>("companies");
    const [way, setWay] = useState<Way | "">("");
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [creating, setCreating] = useState<View | null>(null);
    const [target, setTarget] = useState<{ contactId: string | null; companyId: string } | null>(null);
    const [deleting, setDeleting] = useState<"list" | "selection" | null>(null);
    const [busy, setBusy] = useState(false);
    const addMenu = useContextMenu();
    const moreMenu = useContextMenu();

    const changeView = (v: View) => {
        setView(v);
        setSelected(new Set());
    };

    // ── rows ─────────────────────────────────────
    const companyRows = useMemo<CompanyRow[]>(
        () =>
            (companies ?? []).map((c) => ({
                ...c,
                people: c.contacts.map(nameOf).filter(Boolean).join(", "),
                way: c.phone || c.contacts.some((p) => p.phone) ? "phone" : c.contacts.some((p) => p.email) ? "email" : "none",
            })),
        [companies],
    );
    const contactRows = useMemo<ContactRow[]>(
        () =>
            (companies ?? []).flatMap((c) =>
                c.contacts.map((p) => {
                    // Same fallback as the SDR queue: no direct number, the company's is dialled.
                    const dial = p.phone || c.phone || "";
                    return { ...p, companyId: c.id, companyName: c.name, fullName: nameOf(p), dial, way: (dial ? "phone" : p.email ? "email" : "none") as Way };
                }),
            ),
        [companies],
    );
    const rows = view === "companies" ? companyRows : contactRows;
    const ways = WAYS.map((w) => ({ ...w, count: rows.filter((r) => r.way === w.id).length })).filter((w) => w.count > 0);
    const shownCompanies = useMemo(() => (way ? companyRows.filter((r) => r.way === way) : companyRows), [companyRows, way]);
    const shownContacts = useMemo(() => (way ? contactRows.filter((r) => r.way === way) : contactRows), [contactRows, way]);

    // Opened from the global search: ?contactId=&companyId= shows that record.
    const linked = useRef(false);
    useEffect(() => {
        const companyId = searchParams.get("companyId");
        if (linked.current || !companies || !companyId) return;
        const company = companies.find((c) => c.id === companyId);
        if (!company) return;
        linked.current = true;
        const contactId = searchParams.get("contactId");
        setTarget({ companyId, contactId: company.contacts.some((c) => c.id === contactId) ? contactId : null });
        router.replace(`/manager/lists/${id}`, { scroll: false });
    }, [searchParams, companies, id, router]);

    // ── columns (stable: the table forgets the shown extras when they change) ──
    const companyColumns = useMemo<Column<CompanyRow>[]>(() => {
        const extras = [...new Set((companies ?? []).flatMap((c) => Object.entries(c.customData ?? {}).filter(([, v]) => fieldText(v)).map(([k]) => k)))];
        return [
            {
                key: "name",
                header: "Société",
                sortable: true,
                className: "max-w-[280px]",
                render: (_, c) => (
                    <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-2">
                            <button type="button" className={TITLE_BUTTON} title={c.name} onClick={(e) => (stop(e), setTarget({ contactId: null, companyId: c.id }))}>
                                {c.name}
                            </button>
                            {/* Excluded rows stay: a company that vanished reads as lost data and gets imported again. */}
                            {c.excludedAt && (
                                <ExclusionBadge size="sm" className="shrink-0" info={{ reason: c.exclusionReason, createdAt: c.excludedAt, expiresAt: c.exclusionExpiresAt, target: "COMPANY" }} />
                            )}
                        </div>
                        {c.website && (
                            <a href={webUrl(c.website)} target="_blank" rel="noopener noreferrer" onClick={stop} title={c.website} className="mt-0.5 block w-fit max-w-full truncate text-[12px] text-ink-3 hover:text-link hover:underline">
                                {c.website.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")}
                            </a>
                        )}
                    </div>
                ),
            },
            {
                key: "people",
                header: "Contacts",
                className: "max-w-[240px]",
                render: (_, c) =>
                    c.contacts.length === 0 ? (
                        <Missing />
                    ) : (
                        <div className="min-w-0">
                            <p className="truncate text-ink-2" title={c.people}>{nameOf(c.contacts[0]) || "Sans nom"}</p>
                            {c.contacts.length > 1 && <p className="mt-0.5 text-[12px] text-ink-3">et {plural(c.contacts.length - 1, "autre")}</p>}
                        </div>
                    ),
            },
            {
                key: "phone",
                header: "Pour les joindre",
                render: (_, c) => {
                    const person = c.contacts.find((p) => p.phone);
                    if (c.phone || person) {
                        return (
                            <div className="whitespace-nowrap">
                                <a href={`tel:${c.phone || person?.phone}`} onClick={stop} className="tabular-nums text-ink hover:underline">{c.phone || person?.phone}</a>
                                <p className="mt-0.5 text-[12px] text-ink-3">{c.phone ? "Standard" : "Numéro direct"}</p>
                            </div>
                        );
                    }
                    return <span className="whitespace-nowrap text-ink-3">{c.way === "email" ? "Email seulement" : "Injoignable"}</span>;
                },
            },
            { key: "industry", header: "Secteur", sortable: true, className: "max-w-[200px]", render: (v) => <span className="block truncate text-ink-2" title={v ?? undefined}>{v}</span> },
            { key: "country", header: "Pays", sortable: true, importance: "secondary", render: (v) => <span className="text-ink-2">{v}</span> },
            { key: "size", header: "Effectif", sortable: true, importance: "secondary", render: (v) => <span className="text-ink-2">{v}</span> },
            ...extras.map(
                (key): Column<CompanyRow> => ({
                    key: `custom_${key}`,
                    header: fieldName(key),
                    importance: "secondary",
                    className: "max-w-[240px]",
                    render: (_, c) => {
                        const text = fieldText(c.customData?.[key]);
                        return <span className="block truncate text-ink-2" title={text}>{text}</span>;
                    },
                }),
            ),
        ];
    }, [companies]);

    const contactColumns = useMemo<Column<ContactRow>[]>(
        () => [
            {
                key: "fullName",
                header: "Contact",
                sortable: true,
                className: "max-w-[260px]",
                render: (_, c) => (
                    <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-2">
                            <button type="button" className={TITLE_BUTTON} title={c.fullName} onClick={(e) => (stop(e), setTarget({ contactId: c.id, companyId: c.companyId }))}>
                                {c.fullName || "Sans nom"}
                            </button>
                            {c.excludedAt && <ExclusionBadge size="sm" className="shrink-0" info={{ createdAt: c.excludedAt, target: "CONTACT" }} />}
                        </div>
                        {c.title && <p className="mt-0.5 truncate text-[12px] text-ink-3" title={c.title}>{c.title}</p>}
                    </div>
                ),
            },
            { key: "companyName", header: "Société", sortable: true, className: "max-w-[220px]", render: (v) => <span className="block truncate text-ink-2" title={v}>{v}</span> },
            {
                key: "dial",
                header: "Téléphone",
                render: (_, c) =>
                    c.dial ? (
                        <div className="whitespace-nowrap">
                            <a href={`tel:${c.dial}`} onClick={stop} className="tabular-nums text-ink hover:underline">{c.dial}</a>
                            {!c.phone && <p className="mt-0.5 text-[12px] text-ink-3">Standard</p>}
                        </div>
                    ) : (
                        <Missing />
                    ),
            },
            {
                key: "email",
                header: "Email",
                className: "max-w-[240px]",
                render: (v) => (v ? <a href={`mailto:${v}`} onClick={stop} title={v} className="block w-fit max-w-full truncate text-ink-2 hover:text-link hover:underline">{v}</a> : <Missing />),
            },
            {
                key: "linkedin",
                header: "LinkedIn",
                render: (v, c) =>
                    v ? (
                        <a href={webUrl(v)} target="_blank" rel="noopener noreferrer" onClick={stop} aria-label={`Profil LinkedIn de ${c.fullName || "ce contact"}`} className="text-link hover:underline">
                            Profil
                        </a>
                    ) : (
                        <Missing />
                    ),
            },
        ],
        [],
    );

    // ── actions ──────────────────────────────────
    const setArchived = async (archived: boolean, undo = true) => {
        try {
            await api(`/api/lists/${id}`, { method: "PATCH", json: { isArchived: archived } });
            await refresh();
            addToast({
                type: "success",
                title: archived ? "Liste archivée" : "Liste désarchivée",
                action: undo ? { label: "Annuler", onClick: () => void setArchived(!archived, false) } : undefined,
            });
        } catch (e) {
            showError("La liste n'a pas changé", e instanceof Error ? e.message : undefined);
        }
    };

    const deleteList = async () => {
        setBusy(true);
        try {
            await api(`/api/lists/${id}`, { method: "DELETE" });
            success("Liste supprimée", list?.name);
            router.push("/manager/lists");
        } catch (e) {
            showError("La liste n'a pas pu être supprimée", e instanceof Error ? e.message : undefined);
            setBusy(false);
            setDeleting(null);
        }
    };

    const deleteSelection = async () => {
        setBusy(true);
        const ids = [...selected];
        const failed = new Set<string>();
        // A few at a time: hundreds at once exhaust the database's connections.
        for (let i = 0; i < ids.length; i += 8) {
            await Promise.all(ids.slice(i, i + 8).map((x) => api(`/api/${view}/${x}`, { method: "DELETE" }).catch(() => failed.add(x))));
        }
        await refresh();
        // What failed stays selected, ready for another try.
        setSelected(failed);
        setBusy(false);
        setDeleting(null);
        const what = (n: number) => (view === "companies" ? plural(n, "société") : plural(n, "contact"));
        if (failed.size > 0) showError("Suppression incomplète", `Il reste ${what(failed.size)}, toujours dans la sélection. Réessayez.`);
        else success("Suppression terminée", `${what(ids.length)} en moins dans la liste.`);
    };

    if (listQuery.isError) {
        return (
            <WorkspaceFrame>
                <WorkspaceMain>
                    <EmptyBlock
                        title="Cette liste n'a pas pu être ouverte"
                        body={listQuery.error.message}
                        action={
                            <>
                                <Button size="sm" variant="secondary" onClick={() => listQuery.refetch()}>Réessayer</Button>
                                <Link href="/manager/lists" className={PRIMARY_CONTROL}>Voir toutes les listes</Link>
                            </>
                        }
                    />
                </WorkspaceMain>
            </WorkspaceFrame>
        );
    }

    const stock = list ? listStock(list.reach, healthQuery.data?.actions7d ?? 0) : null;
    const importHref = `/manager/lists/import?listId=${id}`;
    const fetching = listQuery.isFetching || companiesQuery.isFetching;
    const noun = view === "companies" ? "société" : "contact";
    const tableProps = {
        keyField: "id" as const,
        searchable: true,
        pagination: true,
        pageSize: 25,
        density: "compact" as const,
        enableSecondaryColumnsToggle: true,
        selectable: true,
        selectedIds: selected,
        onSelectionChange: (ids: string[]) => setSelected(new Set(ids)),
        resetPageKey: `${view}|${way}`,
        activeRowKey: target ? (view === "companies" ? target.companyId : target.contactId) : null,
        keyboardNav: !target && !creating && !deleting,
        emptyMessage: way ? "Personne avec ce filtre" : "Aucun résultat pour cette recherche",
        toolbarRight: (
            <>
                {selected.size > 0 && (
                    <Button size="xs" variant="secondary" onClick={() => setDeleting("selection")} leftIcon={<Trash2 className="size-3.5" aria-hidden />} className="h-8 text-danger-ink hover:bg-danger-soft hover:text-danger-ink">
                        Supprimer
                    </Button>
                )}
                {(ways.length > 1 || way) && <FacetSelect label="Joignables" value={way} options={ways} allLabel="Tous" onChange={(v) => setWay(v as Way | "")} />}
            </>
        ),
    };

    return (
        <WorkspaceFrame>
            <WorkspaceMain>
                <WorkspaceHeader
                    leading={
                        <Link href="/manager/lists" className={ICON_CONTROL} aria-label="Retour aux listes" title="Retour aux listes">
                            <ArrowLeft className="size-4" aria-hidden />
                        </Link>
                    }
                    title={list?.name ?? "Liste"}
                    badge={list && stock && <StateLabel state={listState(list, stock, healthQuery.data)} className="rounded-full bg-surface-2 px-2 py-0.5" />}
                    subtitle={list && [list.mission.client?.name, list.mission.name, list.source && `source : ${list.source}`].filter(Boolean).join(", ")}
                    actions={
                        <>
                            <button type="button" onClick={refresh} disabled={fetching} aria-label="Actualiser la liste" title="Actualiser" className={ICON_CONTROL}>
                                <RefreshCw className={cn("size-3.5", fetching && "animate-spin motion-reduce:animate-none")} aria-hidden />
                            </button>
                            <button type="button" aria-haspopup="menu" aria-expanded={Boolean(moreMenu.position)} aria-label="Autres actions" title="Autres actions" onClick={(e) => moreMenu.handleContextMenu(e)} className={ICON_CONTROL}>
                                <MoreHorizontal className="size-4" aria-hidden />
                            </button>
                            <button type="button" aria-haspopup="menu" aria-expanded={Boolean(addMenu.position)} onClick={(e) => addMenu.handleContextMenu(e)} className={PRIMARY_CONTROL}>
                                <Plus className="size-3.5" aria-hidden /> Ajouter des prospects <ChevronDown className="-mr-1 size-3.5 opacity-70" aria-hidden />
                            </button>
                        </>
                    }
                />

                <div className="relative min-h-0 flex-1 overflow-y-auto">
                    <LoadingBar loading={fetching && Boolean(list && companies)} />
                    <div className="mx-auto w-full max-w-[1320px] space-y-4 px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
                        {list && stock ? (
                            stock.prospects > 0 && (
                                <ListSummary listId={id} stock={stock} health={healthQuery.data} healthFailed={healthQuery.isError} readiness={list.isArchived ? null : list.readiness} onChanged={refresh} />
                            )
                        ) : (
                            <div className={cn(BOARD_CARD, "h-[148px] animate-pulse motion-reduce:animate-none")} aria-hidden />
                        )}

                        <section className={cn(BOARD_CARD, "min-w-0 overflow-clip")} aria-label="Prospects de la liste" aria-busy={companiesQuery.isLoading}>
                            <div className="border-b border-line px-4 pt-3 sm:px-5">
                                <ViewTabs<View>
                                    label="Prospects"
                                    value={view}
                                    onChange={changeView}
                                    tabs={[
                                        { id: "companies", label: "Sociétés", count: companyRows.length },
                                        { id: "contacts", label: "Contacts", count: contactRows.length },
                                    ]}
                                />
                            </div>
                            {companiesQuery.isLoading ? (
                                <TableSkeleton />
                            ) : companiesQuery.isError ? (
                                <EmptyBlock title="Les prospects n'ont pas pu être chargés" action={<Button size="sm" variant="secondary" onClick={() => companiesQuery.refetch()}>Réessayer</Button>} />
                            ) : rows.length === 0 ? (
                                <EmptyBlock
                                    title={view === "companies" ? "Cette liste est vide" : "Aucun contact nommé"}
                                    body={view === "companies" ? "Importez un fichier Excel ou CSV, ou ajoutez les sociétés une par une." : "Les SDR appellent le standard des sociétés. Ajoutez des contacts pour qu'ils sachent qui demander."}
                                    action={
                                        <>
                                            <Button size="sm" variant="secondary" onClick={() => setCreating(companyRows.length === 0 ? "companies" : view)}>
                                                {companyRows.length === 0 ? "Ajouter une société" : "Ajouter un contact"}
                                            </Button>
                                            <Link href={importHref} className={cn(PRIMARY_CONTROL, "h-9")}>Importer un fichier</Link>
                                        </>
                                    }
                                />
                            ) : (
                                <div className="px-1 pb-3 pt-3 sm:px-2">
                                    {view === "companies" ? (
                                        <DataTable
                                            key="companies"
                                            {...tableProps}
                                            data={shownCompanies}
                                            columns={companyColumns}
                                            searchPlaceholder="Société, contact, numéro, secteur"
                                            searchFields={["name", "people", "phone", "industry", "country", "website"]}
                                            onRowClick={(c) => setTarget({ contactId: null, companyId: c.id })}
                                        />
                                    ) : (
                                        <DataTable
                                            key="contacts"
                                            {...tableProps}
                                            data={shownContacts}
                                            columns={contactColumns}
                                            searchPlaceholder="Nom, fonction, société, email, numéro"
                                            searchFields={["fullName", "title", "companyName", "email", "dial"]}
                                            onRowClick={(c) => setTarget({ contactId: c.id, companyId: c.companyId })}
                                        />
                                    )}
                                </div>
                            )}
                        </section>
                    </div>
                </div>
            </WorkspaceMain>

            <ContextMenu
                label="Ajouter des prospects"
                position={addMenu.position}
                onClose={addMenu.close}
                items={[
                    { label: "Importer un fichier", description: "Excel ou CSV, ajouté à cette liste.", icon: <Upload className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />, onClick: () => router.push(importHref) },
                    { label: "Ajouter une société", icon: <Building2 className="size-4 shrink-0 text-ink-3" aria-hidden />, onClick: () => setCreating("companies") },
                    { label: "Ajouter un contact", icon: <UserPlus className="size-4 shrink-0 text-ink-3" aria-hidden />, onClick: () => setCreating("contacts"), disabled: companyRows.length === 0 },
                ]}
            />
            <ContextMenu
                label="Autres actions"
                position={moreMenu.position}
                onClose={moreMenu.close}
                items={[
                    { label: "Modifier la liste", icon: <Edit className="size-4 shrink-0" aria-hidden />, onClick: () => router.push(`/manager/lists/${id}/edit`) },
                    {
                        label: "Vérifier les numéros",
                        description: "Mobiles sans contact, numéros présents sur plusieurs fiches.",
                        icon: <Phone className="mt-0.5 size-4 shrink-0" aria-hidden />,
                        onClick: () => router.push(`/manager/lists/${id}/numeros`),
                    },
                    { label: "Exporter en CSV", icon: <Download className="size-4 shrink-0" aria-hidden />, onClick: () => window.location.assign(`/api/lists/${id}/export`) },
                    {
                        label: list?.isArchived ? "Désarchiver" : "Archiver",
                        icon: list?.isArchived ? <ArchiveRestore className="size-4 shrink-0" aria-hidden /> : <Archive className="size-4 shrink-0" aria-hidden />,
                        onClick: () => void setArchived(!list?.isArchived),
                        disabled: !list,
                        divider: true,
                    },
                    { label: "Supprimer la liste", icon: <Trash2 className="size-4 shrink-0" aria-hidden />, onClick: () => setDeleting("list"), variant: "danger", disabled: !list },
                ]}
            />

            {/* Creation only: a record is read and edited in the same drawer as the SDRs'. */}
            {creating === "companies" && <CompanyDrawer isOpen onClose={() => setCreating(null)} company={null} onCreate={refresh} isManager listId={id} isCreating />}
            {creating === "contacts" && <ContactDrawer isOpen onClose={() => setCreating(null)} contact={null} onCreate={refresh} isManager listId={id} companies={companies ?? []} isCreating />}
            {target && list && (
                <UnifiedActionDrawer
                    isOpen
                    onClose={() => {
                        setTarget(null);
                        void refresh();
                    }}
                    contactId={target.contactId}
                    companyId={target.companyId}
                    missionId={list.mission.id}
                    missionName={list.mission.name}
                    enableGooglePhoneLookup
                    clientBookingUrl={booking?.bookingUrl || undefined}
                    clientInterlocuteurs={booking?.interlocuteurs ?? []}
                    onActionRecorded={refresh}
                    onContactSelect={(contactId) => setTarget((t) => (t ? { ...t, contactId } : t))}
                />
            )}

            <ConfirmModal
                isOpen={deleting === "list"}
                onClose={() => !busy && setDeleting(null)}
                onConfirm={deleteList}
                title="Supprimer la liste ?"
                message={`« ${list?.name} » sera supprimée avec ses ${num(companyRows.length)} sociétés, leurs contacts et leurs appels. Pour la retirer sans rien perdre, archivez-la plutôt.`}
                confirmText="Supprimer la liste"
                variant="danger"
                isLoading={busy}
            />
            <ConfirmModal
                isOpen={deleting === "selection"}
                onClose={() => !busy && setDeleting(null)}
                onConfirm={deleteSelection}
                title={`Supprimer ${plural(selected.size, noun)} ?`}
                message={view === "companies" ? "Leurs contacts et leurs appels seront supprimés aussi. C'est définitif." : "Leurs appels seront supprimés aussi. C'est définitif."}
                confirmText={`Supprimer ${plural(selected.size, noun)}`}
                variant="danger"
                isLoading={busy}
            />
        </WorkspaceFrame>
    );
}
