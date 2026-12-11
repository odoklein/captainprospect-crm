"use client";

// ============================================
// PROJETS (portail SDR) — the projects I own or belong to.
// Figures come from the server (every project I can see, whatever the filters),
// the search waits 300 ms and keeps the cards on screen while it reloads.
// Edit and delete follow the server rules: owner, project admin or manager edit;
// owner or manager delete.
// ============================================

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    Plus, FolderKanban, LayoutGrid, LayoutList, Search,
    MoreHorizontal, Copy, Archive, Trash2, AlertTriangle, X,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import {
    Badge, Button, ConfirmModal, EmptyState, Field, Input, LoadError, Modal, ModalFooter,
    SegmentedControl, Textarea, useToast,
} from "@/components/ui";
import { DateInput } from "@/components/ui/DateInput";
import { FOCUS_RING, FIELD_BASE } from "@/components/ui/recipes";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/shadcn";

// ============================================
// TYPES
// ============================================

interface Project {
    id: string;
    name: string;
    description: string | null;
    status: "ACTIVE" | "COMPLETED" | "ARCHIVED";
    color: string | null;
    icon: string | null;
    startDate: string | null;
    endDate: string | null;
    owner: { id: string; name: string; email: string };
    client: { id: string; name: string } | null;
    members: { user: { id: string; name: string; email: string }; role: string }[];
    _count: { tasks: number };
    taskStats: {
        TODO: number;
        IN_PROGRESS: number;
        IN_REVIEW: number;
        DONE: number;
        total: number;
        overdue: number;
        completionPercent: number;
    };
    createdAt: string;
    updatedAt: string;
}

interface ProjectsResponse {
    data: Project[];
    summary: { total: number; active: number; completed: number; archived: number; overdueTasks: number };
    pagination: { total: number; page: number; limit: number; totalPages: number };
}

type StatusFilter = "ALL" | "ACTIVE" | "COMPLETED" | "ARCHIVED";

const PROJECTS_BASE = "/sdr/projects";
const QUERY_KEY = ["sdr", "projects"] as const;

const STATUS_BADGE: Record<Project["status"], { label: string; variant: "default" | "success" | "warning" }> = {
    ACTIVE: { label: "Actif", variant: "default" },
    COMPLETED: { label: "Terminé", variant: "success" },
    ARCHIVED: { label: "Archivé", variant: "warning" },
};

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("fr-FR")} ${n > 1 ? many : one}`;

const CARD = "rounded-card border border-transparent bg-surface shadow-edge";

async function readJson(res: Response) {
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
        const err = new Error(json?.error || `Erreur ${res.status}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
    }
    return json;
}

// ============================================
// PAGE
// ============================================

export default function SDRProjectsPage() {
    const { data: session } = useSession();
    const me = session?.user?.id ?? null;
    const isManager = session?.user?.role === "MANAGER";
    const toast = useToast();
    const queryClient = useQueryClient();

    const [view, setView] = useState<"grid" | "list">("grid");
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
    const [showCreate, setShowCreate] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
    const [deleting, setDeleting] = useState(false);

    // Search waits for a pause in typing.
    useEffect(() => {
        const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
        return () => clearTimeout(t);
    }, [search]);

    const projectsQuery = useQuery<ProjectsResponse>({
        queryKey: [...QUERY_KEY, debouncedSearch, statusFilter],
        queryFn: async () => {
            const params = new URLSearchParams();
            if (debouncedSearch) params.set("search", debouncedSearch);
            if (statusFilter !== "ALL") params.set("status", statusFilter);
            return readJson(await fetch(`/api/projects?${params}`, { cache: "no-store" }));
        },
        placeholderData: keepPreviousData,
    });
    const { data, isError, isFetching, refetch, isPlaceholderData } = projectsQuery;
    const projects = data?.data ?? [];
    const summary = data?.summary;
    const shown = data?.pagination.total ?? 0;
    const filtered = debouncedSearch !== "" || statusFilter !== "ALL";

    const refresh = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

    const canEdit = (p: Project) =>
        isManager || p.owner.id === me || p.members.some((m) => m.user.id === me && ["owner", "admin"].includes(m.role));
    const canDelete = (p: Project) => isManager || p.owner.id === me;

    const setStatus = async (p: Project, status: Project["status"]) => {
        const res = await fetch(`/api/projects/${p.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status }),
        });
        await readJson(res);
    };

    const handleArchive = async (p: Project) => {
        const previous = p.status;
        try {
            await setStatus(p, "ARCHIVED");
            refresh();
            toast.addToast({
                type: "success",
                title: `« ${p.name} » archivé`,
                message: "Il reste visible avec le filtre Archivés.",
                duration: 8000,
                action: {
                    label: "Annuler",
                    onClick: () => {
                        setStatus(p, previous)
                            .then(() => {
                                refresh();
                                toast.success(`« ${p.name} » n'est plus archivé`);
                            })
                            .catch((e: Error) => toast.error("Le projet est resté archivé", `${e.message}. Changez son statut dans ses paramètres.`));
                    },
                },
            });
        } catch (e) {
            toast.error(`« ${p.name} » n'a pas été archivé`, `${(e as Error).message}. Réessayez.`);
        }
    };

    const handleDuplicate = async (p: Project) => {
        try {
            await readJson(await fetch(`/api/projects/${p.id}/duplicate`, { method: "POST" }));
            refresh();
            toast.success(`Copie de « ${p.name} » créée`);
        } catch (e) {
            toast.error(`« ${p.name} » n'a pas été copié`, `${(e as Error).message}. Réessayez.`);
        }
    };

    const confirmDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await readJson(await fetch(`/api/projects/${deleteTarget.id}`, { method: "DELETE" }));
            toast.success(`« ${deleteTarget.name} » supprimé`);
            setDeleteTarget(null);
            refresh();
        } catch (e) {
            toast.error(`« ${deleteTarget.name} » n'a pas été supprimé`, `${(e as Error).message}. Réessayez.`);
        } finally {
            setDeleting(false);
        }
    };

    const resetFilters = () => {
        setSearch("");
        setDebouncedSearch("");
        setStatusFilter("ALL");
    };

    const cardActions = (p: Project) => ({
        onDuplicate: () => void handleDuplicate(p),
        onArchive: canEdit(p) && p.status !== "ARCHIVED" ? () => void handleArchive(p) : undefined,
        onDelete: canDelete(p) ? () => setDeleteTarget(p) : undefined,
    });

    let content: ReactNode;
    if (!data && isError) {
        content = <LoadError what="vos projets" onRetry={() => void refetch()} retrying={isFetching} />;
    } else if (!data) {
        content = (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Chargement des projets">
                {[0, 1, 2].map((i) => (
                    <div key={i} className={cn(CARD, "h-[176px] animate-pulse motion-reduce:animate-none")} />
                ))}
            </div>
        );
    } else if (projects.length === 0) {
        content = filtered ? (
            <EmptyState
                icon={Search}
                title="Aucun projet ne correspond"
                description="Changez la recherche ou le statut, ou retirez les filtres."
                action={<Button variant="secondary" onClick={resetFilters}>Retirer les filtres</Button>}
            />
        ) : (
            <EmptyState
                icon={FolderKanban}
                title="Aucun projet pour l'instant"
                description="Créez un projet pour suivre ses tâches avec votre équipe."
                action={<Button leftIcon={<Plus className="size-4" absoluteStrokeWidth aria-hidden />} onClick={() => setShowCreate(true)}>Créer un projet</Button>}
            />
        );
    } else {
        content = (
            <div
                className={cn("transition-opacity duration-150 motion-reduce:transition-none", isPlaceholderData && "opacity-60")}
                aria-busy={isPlaceholderData || undefined}
            >
                {isError && (
                    <p role="alert" className="mb-3 text-[13px] text-danger-ink">
                        La liste n&apos;a pas pu être mise à jour.{" "}
                        <button type="button" className={cn("font-semibold underline", FOCUS_RING)} onClick={() => void refetch()}>
                            Réessayer
                        </button>
                    </p>
                )}
                {view === "grid" ? (
                    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {projects.map((p) => (
                            <li key={p.id}>
                                <ProjectCard project={p} {...cardActions(p)} />
                            </li>
                        ))}
                    </ul>
                ) : (
                    <ul className="space-y-2">
                        {projects.map((p) => (
                            <li key={p.id}>
                                <ProjectRow project={p} {...cardActions(p)} />
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        );
    }

    return (
        <div className="mx-auto w-full max-w-7xl space-y-5 p-6">
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-[20px] font-semibold leading-7 tracking-[-0.02em] text-ink">Projets</h1>
                    <p className="text-[13px] text-ink-3 tabular-nums">
                        {data ? (filtered ? `${plural(shown, "projet affiché", "projets affichés")} sur ${summary?.total ?? 0}` : plural(summary?.total ?? 0, "projet", "projets")) : " "}
                    </p>
                </div>
                <Button leftIcon={<Plus className="size-4" absoluteStrokeWidth aria-hidden />} onClick={() => setShowCreate(true)} className="active:scale-[0.96]">
                    Nouveau projet
                </Button>
            </header>

            {/* Figures: every project I can see, whatever the filters */}
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Kpi label="Projets" value={summary?.total} />
                <Kpi label="Actifs" value={summary?.active} />
                <Kpi label="Terminés" value={summary?.completed} />
                <Kpi label="Tâches en retard" value={summary?.overdueTasks} tone={summary && summary.overdueTasks > 0 ? "danger" : undefined} />
            </dl>

            <div className="flex flex-wrap items-center gap-3">
                <div className="w-full sm:w-72">
                    <Input
                        size="sm"
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Nom ou description"
                        aria-label="Rechercher un projet"
                        icon={<Search className="size-4" absoluteStrokeWidth aria-hidden />}
                    />
                </div>
                <SegmentedControl
                    ariaLabel="Statut des projets"
                    size="sm"
                    value={statusFilter}
                    onChange={setStatusFilter}
                    options={[
                        { value: "ALL", label: "Tous" },
                        { value: "ACTIVE", label: "Actifs" },
                        { value: "COMPLETED", label: "Terminés" },
                        { value: "ARCHIVED", label: "Archivés" },
                    ]}
                />
                <div className="ml-auto">
                    <SegmentedControl
                        ariaLabel="Affichage"
                        size="sm"
                        value={view}
                        onChange={setView}
                        options={[
                            { value: "grid", label: "Cartes", icon: LayoutGrid },
                            { value: "list", label: "Lignes", icon: LayoutList },
                        ]}
                    />
                </div>
            </div>

            {content}

            <CreateProjectModal
                isOpen={showCreate}
                onClose={() => setShowCreate(false)}
                showClient={isManager}
                onCreated={(name) => {
                    setShowCreate(false);
                    refresh();
                    toast.success(`Projet « ${name} » créé`);
                }}
            />

            <ConfirmModal
                isOpen={deleteTarget !== null}
                onClose={() => !deleting && setDeleteTarget(null)}
                onConfirm={() => void confirmDelete()}
                title={deleteTarget ? `Supprimer « ${deleteTarget.name} » ?` : "Supprimer le projet ?"}
                message={
                    deleteTarget
                        ? `Le projet et ${plural(deleteTarget.taskStats?.total ?? 0, "tâche", "tâches")} seront supprimés pour toute l'équipe. Cette action est définitive.`
                        : ""
                }
                confirmText="Supprimer le projet"
                cancelText="Garder le projet"
                variant="danger"
                isLoading={deleting}
            />
        </div>
    );
}

// ============================================
// CREATE
// ============================================

const EMPTY_FORM = { name: "", description: "", clientId: "", color: "#6366f1", startDate: "", endDate: "", memberIds: [] as string[] };

function CreateProjectModal({
    isOpen,
    onClose,
    onCreated,
    showClient,
}: {
    isOpen: boolean;
    onClose: () => void;
    onCreated: (name: string) => void;
    showClient: boolean;
}) {
    const [form, setForm] = useState(EMPTY_FORM);
    const [nameError, setNameError] = useState<string | null>(null);
    const [dateError, setDateError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [creating, setCreating] = useState(false);

    // Clients are a manager list (/api/clients refuses other roles); members for everyone.
    const usersQuery = useQuery<{ id: string; name: string }[]>({
        queryKey: ["projects", "member-options"],
        enabled: isOpen,
        staleTime: 5 * 60_000,
        queryFn: async () => {
            const json = await readJson(await fetch("/api/users?role=MANAGER,SDR,DEVELOPER,BUSINESS_DEVELOPER&limit=200"));
            return (json.data?.users ?? []).map((u: { id: string; name: string }) => ({ id: u.id, name: u.name }));
        },
    });
    const clientsQuery = useQuery<{ id: string; name: string }[]>({
        queryKey: ["projects", "client-options"],
        enabled: isOpen && showClient,
        staleTime: 5 * 60_000,
        queryFn: async () => (await readJson(await fetch("/api/clients"))).data ?? [],
    });
    const users = usersQuery.data ?? [];

    const close = () => {
        if (creating) return;
        setNameError(null);
        setDateError(null);
        setSubmitError(null);
        onClose();
    };

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        const name = form.name.trim();
        const nameErr = name ? null : "Donnez un nom au projet.";
        const dateErr = form.startDate && form.endDate && form.endDate < form.startDate ? "La date de fin doit suivre la date de début." : null;
        setNameError(nameErr);
        setDateError(dateErr);
        setSubmitError(null);
        if (nameErr) {
            document.getElementById("project-name")?.focus();
            return;
        }
        if (dateErr) return;
        setCreating(true);
        try {
            await readJson(
                await fetch("/api/projects", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        name,
                        description: form.description.trim() || null,
                        clientId: showClient ? form.clientId || null : null,
                        color: form.color,
                        startDate: form.startDate || null,
                        endDate: form.endDate || null,
                        members: form.memberIds.map((id) => ({ userId: id })),
                    }),
                }),
            );
            setForm(EMPTY_FORM);
            onCreated(name);
        } catch (err) {
            setSubmitError(`Le projet n'a pas été créé : ${(err as Error).message}. Vérifiez les champs puis réessayez.`);
        } finally {
            setCreating(false);
        }
    };

    return (
        <Modal isOpen={isOpen} onClose={close} title="Nouveau projet" size="lg">
            <form onSubmit={submit} noValidate className="space-y-4">
                <Input
                    id="project-name"
                    label="Nom"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Nom du projet"
                    error={nameError ?? undefined}
                    autoFocus
                />
                <Textarea
                    id="project-description"
                    label="Description"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    rows={3}
                    placeholder="À quoi sert ce projet ?"
                />
                <div className="grid grid-cols-2 gap-4">
                    {showClient && (
                        <Field label="Client" htmlFor="project-client">
                            <select
                                id="project-client"
                                value={form.clientId}
                                onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                                className={cn(FIELD_BASE, "h-10 px-3 text-sm")}
                            >
                                <option value="">Aucun client</option>
                                {(clientsQuery.data ?? []).map((c) => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                            </select>
                        </Field>
                    )}
                    <Field label="Couleur" htmlFor="project-color">
                        <input
                            id="project-color"
                            type="color"
                            value={form.color}
                            onChange={(e) => setForm({ ...form, color: e.target.value })}
                            className={cn("h-10 w-14 cursor-pointer rounded-control border border-line bg-surface", FOCUS_RING)}
                        />
                    </Field>
                </div>
                <Field
                    label="Membres de l'équipe"
                    htmlFor="project-member-add"
                    hint={usersQuery.isError ? "La liste des personnes n'a pas pu être chargée. Vous pourrez ajouter des membres depuis le projet." : "Vous serez propriétaire du projet. Les managers y sont ajoutés d'office."}
                >
                    <select
                        id="project-member-add"
                        value=""
                        onChange={(e) => {
                            const id = e.target.value;
                            if (id && !form.memberIds.includes(id)) setForm({ ...form, memberIds: [...form.memberIds, id] });
                        }}
                        className={cn(FIELD_BASE, "h-10 px-3 text-sm")}
                    >
                        <option value="">Ajouter un membre</option>
                        {users.filter((u) => !form.memberIds.includes(u.id)).map((u) => (
                            <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                    </select>
                    {form.memberIds.length > 0 && (
                        <ul className="mt-2 flex flex-wrap gap-2" aria-label="Membres ajoutés">
                            {form.memberIds.map((id) => {
                                const name = users.find((x) => x.id === id)?.name ?? "Membre";
                                return (
                                    <li key={id} className="inline-flex items-center gap-1 rounded-control bg-primary-50 py-1 pl-2.5 pr-1 text-[13px] text-primary-700">
                                        {name}
                                        <button
                                            type="button"
                                            onClick={() => setForm({ ...form, memberIds: form.memberIds.filter((x) => x !== id) })}
                                            className={cn("rounded-md p-1 transition-colors hover:bg-primary-100 active:scale-[0.96]", FOCUS_RING)}
                                            aria-label={`Retirer ${name}`}
                                        >
                                            <X className="size-3.5" absoluteStrokeWidth aria-hidden />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </Field>
                <div className="grid grid-cols-2 gap-4">
                    <Field label="Date de début" htmlFor="project-start">
                        <DateInput id="project-start" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
                    </Field>
                    <Field label="Date de fin" htmlFor="project-end" error={dateError ?? undefined}>
                        <DateInput
                            id="project-end"
                            value={form.endDate}
                            onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                            aria-invalid={dateError ? true : undefined}
                        />
                    </Field>
                </div>
                {submitError && (
                    <p role="alert" className="text-[13px] font-medium text-danger-ink">{submitError}</p>
                )}
                <ModalFooter>
                    <Button type="button" variant="ghost" onClick={close} disabled={creating}>
                        Annuler
                    </Button>
                    <Button type="submit" isLoading={creating}>
                        Créer le projet
                    </Button>
                </ModalFooter>
            </form>
        </Modal>
    );
}

// ============================================
// SUB-COMPONENTS
// ============================================

function Kpi({ label, value, tone }: { label: string; value: number | undefined; tone?: "danger" }) {
    return (
        <div className={cn(CARD, "flex min-w-0 flex-col-reverse px-4 py-3")}>
            <dt className="text-[12px] text-ink-3">{label}</dt>
            <dd className={cn("flex items-center gap-2 text-[20px] font-semibold leading-7 tabular-nums", tone === "danger" ? "text-danger-ink" : "text-ink")}>
                {tone === "danger" && <AlertTriangle className="size-4 shrink-0" absoluteStrokeWidth aria-hidden />}
                {value === undefined ? " " : value.toLocaleString("fr-FR")}
            </dd>
        </div>
    );
}

interface ActionProps {
    onDuplicate: () => void;
    onArchive?: () => void;
    onDelete?: () => void;
}

function ProjectMenu({ project, onDuplicate, onArchive, onDelete }: ActionProps & { project: Project }) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    aria-label={`Actions sur ${project.name}`}
                    className={cn("relative z-10 rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink active:scale-[0.96]", FOCUS_RING)}
                >
                    <MoreHorizontal className="size-4" absoluteStrokeWidth aria-hidden />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onSelect={onDuplicate}>
                    <Copy className="size-4" absoluteStrokeWidth aria-hidden /> Dupliquer
                </DropdownMenuItem>
                {onArchive && (
                    <DropdownMenuItem onSelect={onArchive}>
                        <Archive className="size-4" absoluteStrokeWidth aria-hidden /> Archiver
                    </DropdownMenuItem>
                )}
                {onDelete && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                            <Trash2 className="size-4" absoluteStrokeWidth aria-hidden /> Supprimer
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function Initials({ name }: { name: string }) {
    const initials = name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
    return (
        <span
            className="flex size-7 items-center justify-center rounded-full border-2 border-surface bg-primary-100 text-[12px] font-semibold text-primary-700"
            title={name}
        >
            <span aria-hidden>{initials}</span>
            <span className="sr-only">{name}</span>
        </span>
    );
}

/** A card: the project name is the link (stretched over the card), the menu sits above it. */
function ProjectCard({ project, ...actions }: ActionProps & { project: Project }) {
    const stats = project.taskStats;
    const percent = stats?.completionPercent || 0;
    const badge = STATUS_BADGE[project.status];

    return (
        <article className={cn(CARD, "group relative flex h-full flex-col p-4 transition-shadow duration-200 hover:shadow-edge-hover motion-reduce:transition-none")}>
            <div className="mb-3 h-1.5 w-16 rounded-full" style={{ backgroundColor: project.color || "#6366f1" }} aria-hidden />

            <div className="mb-2 flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                    <h2 className="truncate text-[14px] font-semibold text-ink" title={project.name}>
                        <Link
                            href={`${PROJECTS_BASE}/${project.id}`}
                            className={cn("rounded-sm after:absolute after:inset-0 after:rounded-card after:content-['']", FOCUS_RING)}
                        >
                            {project.name}
                        </Link>
                    </h2>
                    {project.client && <p className="mt-0.5 truncate text-[12px] text-ink-3" title={project.client.name}>{project.client.name}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                    <ProjectMenu project={project} {...actions} />
                </div>
            </div>

            {project.description && (
                <p className="mb-3 line-clamp-2 text-[12px] text-ink-3" title={project.description}>{project.description}</p>
            )}

            <div className="mb-3 mt-auto">
                <div className="mb-1 flex items-center justify-between text-[12px] text-ink-3 tabular-nums">
                    <span>{percent} % terminé</span>
                    <span>{plural(stats?.total || 0, "tâche", "tâches")}</span>
                </div>
                <div
                    className="h-1.5 overflow-hidden rounded-full bg-surface-3"
                    role="progressbar"
                    aria-valuenow={percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`Avancement de ${project.name}`}
                >
                    <div className="h-full rounded-full bg-primary-600" style={{ width: `${percent}%` }} />
                </div>
            </div>

            <div className="flex items-center justify-between">
                <div className="flex -space-x-1.5">
                    {project.members.slice(0, 4).map((m) => (
                        <Initials key={m.user.id} name={m.user.name} />
                    ))}
                    {project.members.length > 4 && (
                        <span className="flex size-7 items-center justify-center rounded-full border-2 border-surface bg-surface-3 text-[12px] font-semibold text-ink-3 tabular-nums">
                            +{project.members.length - 4}
                        </span>
                    )}
                </div>
                {(stats?.overdue || 0) > 0 && (
                    <span className="flex items-center gap-1 text-[12px] font-medium text-danger-ink tabular-nums">
                        <AlertTriangle className="size-3.5" absoluteStrokeWidth aria-hidden />
                        {stats.overdue} en retard
                    </span>
                )}
            </div>
        </article>
    );
}

function ProjectRow({ project, ...actions }: ActionProps & { project: Project }) {
    const stats = project.taskStats;
    const badge = STATUS_BADGE[project.status];

    return (
        <article className={cn(CARD, "relative flex items-center gap-4 rounded-panel px-4 py-3 transition-shadow duration-200 hover:shadow-edge-hover motion-reduce:transition-none")}>
            <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: project.color || "#6366f1" }} aria-hidden />
            <div className="min-w-0 flex-1">
                <h2 className="truncate text-[14px] font-semibold text-ink" title={project.name}>
                    <Link
                        href={`${PROJECTS_BASE}/${project.id}`}
                        className={cn("rounded-sm after:absolute after:inset-0 after:rounded-panel after:content-['']", FOCUS_RING)}
                    >
                        {project.name}
                    </Link>
                </h2>
                {project.client && <p className="truncate text-[12px] text-ink-3" title={project.client.name}>{project.client.name}</p>}
            </div>
            <Badge variant={badge.variant}>{badge.label}</Badge>
            <div className="w-24 text-right tabular-nums">
                <p className="text-[13px] font-medium text-ink-2">{stats?.completionPercent || 0} %</p>
                <p className="text-[12px] text-ink-3">{plural(stats?.total || 0, "tâche", "tâches")}</p>
            </div>
            <div className="flex -space-x-1.5">
                {project.members.slice(0, 3).map((m) => (
                    <Initials key={m.user.id} name={m.user.name} />
                ))}
            </div>
            <ProjectMenu project={project} {...actions} />
        </article>
    );
}
