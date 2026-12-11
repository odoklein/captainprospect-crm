"use client";

import { useState, useEffect, useCallback, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
    ArrowLeft, LayoutDashboard, Columns3, List, BarChart3,
    Activity, Settings, Plus, Calendar,
    Users, CheckCircle2, Clock, AlertTriangle, FolderKanban, Circle, CircleDashed, Eye,
} from "@/components/icons";
import { AiMark } from "@/components/ui/AiMark";
import { cn } from "@/lib/utils";
import {
    Badge, Button, ConfirmModal, Field, Input, LoadError, Modal, ModalFooter, SegmentedControl, Tabs, Textarea, useToast,
} from "@/components/ui";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { KanbanBoard } from "@/components/tasks/KanbanBoard";
import { TaskDetailDrawer } from "@/components/tasks/TaskDetailDrawer";
import { TaskFilters, TaskFilterState } from "@/components/tasks/TaskFilters";
import { NewTaskModal } from "@/components/tasks/NewTaskModal";
import dynamic from "next/dynamic";

const PROJECTS_BASE = "/sdr/projects";

// ============================================
// TYPES
// ============================================

// Charts of the « Analytique » tab: downloaded when it is opened.
const ProjectAnalytics = dynamic(() => import("@/components/projects/ProjectAnalytics").then((m) => ({ default: m.ProjectAnalytics })), { ssr: false });

interface ProjectData {
    id: string;
    name: string;
    description: string | null;
    status: string;
    color: string | null;
    icon: string | null;
    startDate: string | null;
    endDate: string | null;
    owner: { id: string; name: string; email: string };
    client: { id: string; name: string } | null;
    members: { user: { id: string; name: string; email: string; role: string }; role: string }[];
    tasks: any[];
    milestones: any[];
    activities: any[];
    taskStats: any;
    /** What the server lets the caller do (GET /api/projects/[id]). */
    permissions?: { canEdit: boolean; canDelete: boolean; canManageMembers: boolean };
    createdAt: string;
    updatedAt: string;
}

type LoadState = "loading" | "ready" | "forbidden" | "missing" | "failed";

const CARD = "rounded-card border border-transparent bg-surface shadow-edge";

const TASK_STATUS: Record<string, { label: string; dot: string; icon: typeof Circle }> = {
    TODO: { label: "À faire", dot: "text-ink-4", icon: CircleDashed },
    IN_PROGRESS: { label: "En cours", dot: "text-info", icon: Circle },
    IN_REVIEW: { label: "En revue", dot: "text-warning", icon: Eye },
    DONE: { label: "Terminée", dot: "text-success", icon: CheckCircle2 },
};

const PROJECT_STATUS_LABEL: Record<string, string> = { ACTIVE: "Actif", COMPLETED: "Terminé", ARCHIVED: "Archivé" };

async function readJson(res: Response) {
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error || `Erreur ${res.status}`);
    return json;
}

// ============================================
// PAGE
// ============================================

export default function SDRProjectDetailPage() {
    const params = useParams();
    const router = useRouter();
    const projectId = params.id as string;
    const toast = useToast();

    const [project, setProject] = useState<ProjectData | null>(null);
    const [loadState, setLoadState] = useState<LoadState>("loading");
    const [retrying, setRetrying] = useState(false);
    const [activeTab, setActiveTab] = useState("overview");
    const [taskView, setTaskView] = useState<"board" | "list">("board");
    const [selectedTask, setSelectedTask] = useState<string | null>(null);
    const [showTaskDrawer, setShowTaskDrawer] = useState(false);
    const [showNewTask, setShowNewTask] = useState(false);
    const [newTaskDefaultStatus, setNewTaskDefaultStatus] = useState<string | undefined>();
    const [aiReportLoading, setAiReportLoading] = useState(false);
    const [aiReport, setAiReport] = useState<string | null>(null);
    const [showAiReport, setShowAiReport] = useState(false);
    const [filters, setFilters] = useState<TaskFilterState>({
        search: "", statuses: [], priorities: [], assigneeIds: [], labels: [],
    });
    const [allUsers, setAllUsers] = useState<{ id: string; name: string }[]>([]);
    const [addMemberLoading, setAddMemberLoading] = useState(false);

    const fetchProject = useCallback(async () => {
        try {
            const res = await fetch(`/api/projects/${projectId}`, { cache: "no-store" });
            if (res.status === 403) {
                setLoadState("forbidden");
                return;
            }
            if (res.status === 404) {
                setLoadState("missing");
                return;
            }
            const json = await readJson(res);
            setProject({
                ...json.data,
                tasks: Array.isArray(json.data.tasks) ? json.data.tasks : [],
            });
            setLoadState("ready");
        } catch {
            // Keep what is on screen after a failed refresh; only a first load shows the error.
            setLoadState((s) => (s === "ready" ? s : "failed"));
        } finally {
            setRetrying(false);
        }
    }, [projectId]);

    useEffect(() => {
        fetchProject();
    }, [fetchProject]);

    const canManageMembers = project?.permissions?.canManageMembers ?? false;

    useEffect(() => {
        if (!project?.id || !canManageMembers) return;
        fetch("/api/users?role=MANAGER,SDR,DEVELOPER,BUSINESS_DEVELOPER&limit=200")
            .then((r) => r.json())
            .then((json) => {
                if (json.success && json.data?.users) {
                    setAllUsers(json.data.users.map((u: { id: string; name: string }) => ({ id: u.id, name: u.name })));
                }
            })
            .catch(() => {});
    }, [project?.id, canManageMembers]);

    const allTasks = Array.isArray(project?.tasks) ? project.tasks : [];

    const matchesFilter = (t: any) => {
        if (filters.search && !t.title?.toLowerCase().includes(filters.search.toLowerCase())) return false;
        if (filters.statuses.length > 0 && !filters.statuses.includes(t.status)) return false;
        if (filters.priorities.length > 0 && !filters.priorities.includes(t.priority)) return false;
        if (filters.assigneeIds.length > 0) {
            if (filters.assigneeIds.includes("unassigned") && !t.assigneeId) return true;
            if (t.assigneeId && filters.assigneeIds.includes(t.assigneeId)) return true;
            if (!filters.assigneeIds.includes("unassigned") && !t.assigneeId) return false;
            return false;
        }
        return true;
    };

    const filteredTasksBoard = allTasks.filter((t: any) => {
        if (t.parentTaskId) return false;
        return matchesFilter(t);
    });

    const filteredTasksList = allTasks.filter(matchesFilter);

    const members = project?.members?.map((m) => ({ id: m.user.id, name: m.user.name })) || [];

    // Board handlers: move the card at once, put it back if the server refuses.
    const handleStatusChange = async (taskId: string, newStatus: string, newPosition: number) => {
        const snapshot = project;
        setProject((p) =>
            p ? { ...p, tasks: p.tasks.map((t: any) => (t.id === taskId ? { ...t, status: newStatus, position: newPosition } : t)) } : p,
        );
        try {
            await readJson(
                await fetch(`/api/tasks/${taskId}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ status: newStatus, position: newPosition }),
                }),
            );
            fetchProject();
        } catch (e) {
            setProject(snapshot);
            toast.error("La tâche n'a pas changé de colonne", `${(e as Error).message}. Réessayez.`);
        }
    };

    const handleReorder = async (updates: { id: string; position: number; status?: string }[]) => {
        try {
            await readJson(
                await fetch("/api/tasks/reorder", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ updates }),
                }),
            );
        } catch (e) {
            toast.error("Le nouvel ordre n'a pas été enregistré", `${(e as Error).message}. L'ordre précédent est rétabli.`);
            fetchProject();
        }
    };

    const handleTaskClick = (taskId: string) => {
        setSelectedTask(taskId);
        setShowTaskDrawer(true);
    };

    const handleAddTask = (status?: string) => {
        setNewTaskDefaultStatus(status);
        setShowNewTask(true);
    };

    const handleTaskCreated = () => {
        setShowNewTask(false);
        fetchProject();
    };

    const addMember = async (userId: string) => {
        if (!userId) return;
        const name = allUsers.find((u) => u.id === userId)?.name ?? "Le membre";
        setAddMemberLoading(true);
        try {
            await readJson(
                await fetch(`/api/projects/${projectId}/members`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ userId, role: "member" }),
                }),
            );
            toast.success(`${name} ajouté au projet`);
            fetchProject();
        } catch (e) {
            toast.error(`${name} n'a pas été ajouté`, `${(e as Error).message}. Réessayez.`);
        } finally {
            setAddMemberLoading(false);
        }
    };

    // AI Report
    const generateAiReport = async () => {
        if (!project) return;
        setAiReportLoading(true);
        try {
            const json = await readJson(
                await fetch("/api/ai/mistral/project-report", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        projectName: project.name,
                        projectDescription: project.description,
                        taskStats: {
                            total: project.taskStats?.total || 0,
                            completed: project.taskStats?.completed || 0,
                            inProgress: (project.taskStats?.byStatus?.IN_PROGRESS || 0) + (project.taskStats?.byStatus?.IN_REVIEW || 0),
                            overdue: project.taskStats?.overdue || 0,
                            completionPercent: project.taskStats?.completionPercent || 0,
                        },
                        teamMembers: project.taskStats?.byAssignee || [],
                        startDate: project.startDate,
                        endDate: project.endDate,
                    }),
                }),
            );
            setAiReport(json.data.report);
            setShowAiReport(true);
        } catch (e) {
            toast.error("Le rapport IA n'a pas pu être rédigé", `${(e as Error).message}. Réessayez dans un instant.`);
        } finally {
            setAiReportLoading(false);
        }
    };

    const backLink = (
        <Link
            href={PROJECTS_BASE}
            className={cn("inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-ink-3 transition-colors hover:text-ink", FOCUS_RING)}
        >
            <ArrowLeft className="size-4" absoluteStrokeWidth aria-hidden />
            Projets
        </Link>
    );

    if (loadState === "loading" || (loadState === "ready" && !project)) {
        return (
            <div className="mx-auto max-w-7xl space-y-4 p-6" role="status" aria-label="Chargement du projet">
                <div className="h-7 w-64 animate-pulse rounded-control bg-surface-3 motion-reduce:animate-none" />
                <div className={cn(CARD, "h-40 animate-pulse motion-reduce:animate-none")} />
            </div>
        );
    }

    if (loadState !== "ready" || !project) {
        return (
            <div className="mx-auto max-w-7xl space-y-4 p-6">
                {backLink}
                {loadState === "failed" ? (
                    <LoadError
                        what="ce projet"
                        retrying={retrying}
                        onRetry={() => {
                            setRetrying(true);
                            fetchProject();
                        }}
                    />
                ) : (
                    <div role="alert" className={cn(CARD, "px-6 py-12 text-center")}>
                        <p className="text-[14px] font-semibold text-ink">
                            {loadState === "forbidden" ? "Vous n'avez pas accès à ce projet" : "Projet non trouvé"}
                        </p>
                        <p className="mx-auto mt-1 max-w-[44ch] text-[13px] text-ink-3">
                            {loadState === "forbidden"
                                ? "Seuls ses membres le voient. Demandez à son propriétaire de vous ajouter."
                                : "Il a peut-être été supprimé. Retrouvez vos projets dans la liste."}
                        </p>
                        <Button variant="secondary" className="mt-4" onClick={() => router.push(PROJECTS_BASE)}>
                            Voir mes projets
                        </Button>
                    </div>
                )}
            </div>
        );
    }

    const tabs = [
        { id: "overview", label: "Vue d'ensemble", icon: <LayoutDashboard className="size-3.5" absoluteStrokeWidth aria-hidden /> },
        { id: "tasks", label: `Tâches (${allTasks.length})`, icon: <Columns3 className="size-3.5" absoluteStrokeWidth aria-hidden /> },
        { id: "analytics", label: "Analytique", icon: <BarChart3 className="size-3.5" absoluteStrokeWidth aria-hidden /> },
        { id: "activity", label: "Activité", icon: <Activity className="size-3.5" absoluteStrokeWidth aria-hidden /> },
        { id: "settings", label: "Paramètres", icon: <Settings className="size-3.5" absoluteStrokeWidth aria-hidden /> },
    ];

    const percent = project.taskStats?.completionPercent || 0;

    return (
        <div className="mx-auto max-w-7xl p-6">
            {/* Back + Header */}
            <div className="mb-6">
                <div className="mb-3">{backLink}</div>

                <header className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                        <div
                            className="flex size-10 shrink-0 items-center justify-center rounded-control"
                            style={{ backgroundColor: (project.color || "#6366f1") + "20" }}
                            aria-hidden
                        >
                            <FolderKanban className="size-5" absoluteStrokeWidth style={{ color: project.color || "#6366f1" }} />
                        </div>
                        <div className="min-w-0">
                            <h1 className="truncate text-[20px] font-semibold leading-7 tracking-[-0.02em] text-ink" title={project.name}>
                                {project.name}
                            </h1>
                            <div className="mt-0.5 flex items-center gap-2">
                                <Badge variant={project.status === "ACTIVE" ? "primary" : project.status === "COMPLETED" ? "success" : "default"}>
                                    {PROJECT_STATUS_LABEL[project.status] ?? "Statut inconnu"}
                                </Badge>
                                {project.client && <span className="text-[12px] text-ink-3">{project.client.name}</span>}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <Button
                            variant="secondary"
                            onClick={generateAiReport}
                            isLoading={aiReportLoading}
                            leftIcon={<AiMark className="size-4" />}
                            className="active:scale-[0.96]"
                        >
                            Rapport IA
                        </Button>
                        <Button
                            onClick={() => handleAddTask()}
                            leftIcon={<Plus className="size-4" absoluteStrokeWidth aria-hidden />}
                            className="active:scale-[0.96]"
                        >
                            Nouvelle tâche
                        </Button>
                    </div>
                </header>
            </div>

            {/* Progress bar */}
            <div className="mb-6">
                <div className="mb-1 flex items-center justify-between text-[13px] tabular-nums">
                    <span className="font-medium text-ink-2">{percent} % terminé</span>
                    <span className="text-ink-3">
                        {project.taskStats?.completed || 0} sur {project.taskStats?.total || 0} {(project.taskStats?.total || 0) > 1 ? "tâches" : "tâche"}
                    </span>
                </div>
                <div
                    className="h-2 overflow-hidden rounded-full bg-surface-3"
                    role="progressbar"
                    aria-valuenow={percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Avancement du projet"
                >
                    <div
                        className="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
                        style={{ width: `${percent}%`, backgroundColor: project.color || "#6366f1" }}
                    />
                </div>
            </div>

            {/* Tabs */}
            <Tabs tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab} />

            {/* Tab content */}
            <div className="mt-6">
                {/* ---- OVERVIEW ---- */}
                {activeTab === "overview" && (
                    <div className="space-y-6">
                        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                            <OverviewStat icon={<FolderKanban className="size-4" absoluteStrokeWidth aria-hidden />} label="Total tâches" value={project.taskStats?.total || 0} />
                            <OverviewStat
                                icon={<Clock className="size-4" absoluteStrokeWidth aria-hidden />}
                                label="En cours"
                                value={(project.taskStats?.byStatus?.IN_PROGRESS || 0) + (project.taskStats?.byStatus?.IN_REVIEW || 0)}
                            />
                            <OverviewStat icon={<CheckCircle2 className="size-4" absoluteStrokeWidth aria-hidden />} label="Terminées" value={project.taskStats?.completed || 0} />
                            <OverviewStat
                                icon={<AlertTriangle className="size-4" absoluteStrokeWidth aria-hidden />}
                                label="En retard"
                                value={project.taskStats?.overdue || 0}
                                danger={(project.taskStats?.overdue || 0) > 0}
                            />
                        </dl>

                        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                            <div className="space-y-4 lg:col-span-2">
                                {project.description && (
                                    <section className={cn(CARD, "p-4")}>
                                        <h2 className="mb-2 text-[14px] font-semibold text-ink-2">Description</h2>
                                        <p className="whitespace-pre-wrap text-[13px] text-ink-2">{project.description}</p>
                                    </section>
                                )}

                                <section className={cn(CARD, "p-4")}>
                                    <h2 className="mb-3 text-[14px] font-semibold text-ink-2">Activité récente</h2>
                                    <ActivityList
                                        activities={project.activities?.slice(0, 10) ?? []}
                                        onTaskClick={handleTaskClick}
                                        compact
                                    />
                                </section>
                            </div>

                            <div className="space-y-4">
                                <section className={cn(CARD, "p-4")}>
                                    <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold text-ink-2">
                                        <Users className="size-4" absoluteStrokeWidth aria-hidden /> Équipe <span className="tabular-nums">({project.members?.length || 0})</span>
                                    </h2>
                                    <ul className="space-y-2">
                                        {project.members?.map((m) => {
                                            const memberTasks = project.taskStats?.byAssignee?.find((a: any) => a.name === m.user.name);
                                            return (
                                                <li key={m.user.id} className="flex items-center gap-3">
                                                    <span className="flex size-8 items-center justify-center rounded-full bg-primary-100 text-[12px] font-semibold text-primary-700" aria-hidden>
                                                        {m.user.name.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase()}
                                                    </span>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="truncate text-[13px] font-medium text-ink-2" title={m.user.name}>{m.user.name}</p>
                                                        <p className="text-[12px] text-ink-3">{m.role === "owner" ? "Propriétaire" : m.role === "admin" ? "Administrateur" : "Membre"}</p>
                                                    </div>
                                                    {memberTasks && (
                                                        <span className="text-[12px] text-ink-3 tabular-nums" title="Tâches terminées sur tâches assignées">
                                                            {memberTasks.completed} sur {memberTasks.count}
                                                        </span>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                    {canManageMembers && (
                                        <div className="mt-3 border-t border-line-subtle pt-3">
                                            <label htmlFor="project-add-member" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                                                Ajouter un membre
                                            </label>
                                            <select
                                                id="project-add-member"
                                                value=""
                                                onChange={(e) => void addMember(e.target.value)}
                                                disabled={addMemberLoading}
                                                aria-busy={addMemberLoading || undefined}
                                                className={cn(FIELD_BASE, "h-10 px-3 text-sm")}
                                            >
                                                <option value="">{addMemberLoading ? "Ajout en cours" : "Choisir une personne"}</option>
                                                {allUsers
                                                    .filter((u) => !project.members?.some((m) => m.user.id === u.id))
                                                    .map((u) => (
                                                        <option key={u.id} value={u.id}>{u.name}</option>
                                                    ))}
                                            </select>
                                        </div>
                                    )}
                                </section>

                                <section className={cn(CARD, "p-4")}>
                                    <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold text-ink-2">
                                        <Calendar className="size-4" absoluteStrokeWidth aria-hidden /> Dates
                                    </h2>
                                    <dl className="space-y-2 text-[13px] tabular-nums">
                                        <div className="flex justify-between">
                                            <dt className="text-ink-3">Créé le</dt>
                                            <dd className="text-ink-2">{new Date(project.createdAt).toLocaleDateString("fr-FR")}</dd>
                                        </div>
                                        {project.startDate && (
                                            <div className="flex justify-between">
                                                <dt className="text-ink-3">Début</dt>
                                                <dd className="text-ink-2">{new Date(project.startDate).toLocaleDateString("fr-FR")}</dd>
                                            </div>
                                        )}
                                        {project.endDate && (
                                            <div className="flex justify-between">
                                                <dt className="text-ink-3">Fin prévue</dt>
                                                <dd className="text-ink-2">{new Date(project.endDate).toLocaleDateString("fr-FR")}</dd>
                                            </div>
                                        )}
                                    </dl>
                                </section>
                            </div>
                        </div>
                    </div>
                )}

                {/* ---- TASKS TAB ---- */}
                {activeTab === "tasks" && (
                    <div className="space-y-4">
                        <div className="flex items-center justify-between gap-4">
                            <TaskFilters onFiltersChange={setFilters} members={members} className="flex-1" />
                            <SegmentedControl
                                ariaLabel="Affichage des tâches"
                                size="sm"
                                value={taskView}
                                onChange={setTaskView}
                                options={[
                                    { value: "board", label: "Tableau", icon: Columns3 },
                                    { value: "list", label: "Liste", icon: List },
                                ]}
                            />
                        </div>

                        {taskView === "board" ? (
                            <KanbanBoard
                                tasks={filteredTasksBoard}
                                onStatusChange={handleStatusChange}
                                onReorder={handleReorder}
                                onTaskClick={handleTaskClick}
                                onAddTask={handleAddTask}
                            />
                        ) : filteredTasksList.length === 0 ? (
                            <div className={cn(CARD, "px-6 py-10 text-center")}>
                                <p className="text-[14px] font-semibold text-ink">
                                    {allTasks.length === 0 ? "Aucune tâche dans ce projet" : "Aucune tâche ne correspond aux filtres"}
                                </p>
                                <p className="mt-1 text-[13px] text-ink-3">
                                    {allTasks.length === 0 ? "Ajoutez la première pour démarrer." : "Retirez un filtre pour revoir les tâches."}
                                </p>
                                {allTasks.length === 0 && (
                                    <Button className="mt-4" leftIcon={<Plus className="size-4" absoluteStrokeWidth aria-hidden />} onClick={() => handleAddTask()}>
                                        Nouvelle tâche
                                    </Button>
                                )}
                            </div>
                        ) : (
                            <ul className="space-y-2">
                                {filteredTasksList.map((task: any) => {
                                    const overdue = !!task.dueDate && new Date(task.dueDate) < new Date() && task.status !== "DONE";
                                    return (
                                        <li key={task.id} className={cn(task.parentTaskId && "ml-4")}>
                                            <button
                                                type="button"
                                                onClick={() => handleTaskClick(task.id)}
                                                className={cn(
                                                    CARD,
                                                    "flex w-full items-center gap-4 rounded-panel px-4 py-3 text-left transition-shadow duration-150 hover:shadow-edge-hover active:scale-[0.99] motion-reduce:transition-none",
                                                    FOCUS_RING,
                                                )}
                                            >
                                                <TaskStatusTag status={task.status} />
                                                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink" title={task.title}>
                                                    {task.parentTaskId && <span className="sr-only">Sous-tâche : </span>}
                                                    {task.title}
                                                </span>
                                                <PriorityBadge priority={task.priority} />
                                                {task.assignee && (
                                                    <span
                                                        className="flex size-6 items-center justify-center rounded-full bg-primary-100 text-[12px] font-semibold text-primary-700"
                                                        title={`Assignée à ${task.assignee.name}`}
                                                    >
                                                        <span aria-hidden>{task.assignee.name.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase()}</span>
                                                        <span className="sr-only">Assignée à {task.assignee.name}</span>
                                                    </span>
                                                )}
                                                {task.dueDate && (
                                                    <span className={cn("flex items-center gap-1 text-[12px] tabular-nums", overdue ? "font-medium text-danger-ink" : "text-ink-3")}>
                                                        {overdue && <AlertTriangle className="size-3.5" absoluteStrokeWidth aria-hidden />}
                                                        {overdue ? "En retard, " : "Échéance "}
                                                        {new Date(task.dueDate).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                                                    </span>
                                                )}
                                                {(task._count?.subtasks || 0) > 0 && (
                                                    <span className="text-[12px] text-ink-3 tabular-nums">
                                                        {task.subtasks?.filter((s: any) => s.status === "DONE").length || 0} sur {task._count?.subtasks} sous-tâches
                                                    </span>
                                                )}
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                )}

                {/* ---- ANALYTICS TAB ---- */}
                {activeTab === "analytics" && project.taskStats && <ProjectAnalytics taskStats={project.taskStats} />}

                {/* ---- ACTIVITY TAB ---- */}
                {activeTab === "activity" && (
                    <div className="max-w-2xl">
                        <ActivityList activities={project.activities ?? []} onTaskClick={handleTaskClick} />
                    </div>
                )}

                {/* ---- SETTINGS TAB ---- */}
                {activeTab === "settings" && (
                    <ProjectSettings project={project} onUpdate={fetchProject} projectsBase={PROJECTS_BASE} />
                )}
            </div>

            <TaskDetailDrawer
                taskId={selectedTask}
                isOpen={showTaskDrawer}
                onClose={() => { setShowTaskDrawer(false); setSelectedTask(null); }}
                onUpdate={fetchProject}
                members={members}
            />

            <NewTaskModal
                isOpen={showNewTask}
                onClose={() => setShowNewTask(false)}
                onSuccess={handleTaskCreated}
                defaultProjectId={projectId}
                lockProject
                defaultStatus={newTaskDefaultStatus}
                members={members}
            />

            <Modal isOpen={showAiReport} onClose={() => setShowAiReport(false)} title="Rapport IA du projet" size="lg">
                <div className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink-2">{aiReport}</div>
                <ModalFooter>
                    <Button variant="ghost" onClick={() => setShowAiReport(false)}>
                        Fermer
                    </Button>
                </ModalFooter>
            </Modal>
        </div>
    );
}

// ============================================
// SUB-COMPONENTS
// ============================================

function OverviewStat({ icon, label, value, danger }: { icon: React.ReactNode; label: string; value: number; danger?: boolean }) {
    return (
        <div className={cn(CARD, "flex flex-col p-4")}>
            <dt className="flex items-center gap-2 text-[12px] font-medium text-ink-3">
                <span className={danger ? "text-danger" : "text-ink-4"}>{icon}</span>
                {label}
            </dt>
            <dd className={cn("mt-1 text-[24px] font-semibold leading-8 tabular-nums", danger ? "text-danger-ink" : "text-ink")}>{value}</dd>
        </div>
    );
}

/** Status as an icon AND a word: never colour alone. */
function TaskStatusTag({ status }: { status: string }) {
    const s = TASK_STATUS[status] ?? { label: "Sans statut", dot: "text-ink-4", icon: CircleDashed };
    const Icon = s.icon;
    return (
        <span className="flex w-[92px] shrink-0 items-center gap-1.5 text-[12px] text-ink-3">
            <Icon className={cn("size-3.5 shrink-0", s.dot)} absoluteStrokeWidth aria-hidden />
            {s.label}
        </span>
    );
}

function PriorityBadge({ priority }: { priority: string }) {
    const styles: Record<string, string> = {
        URGENT: "bg-danger-soft text-danger-ink",
        HIGH: "bg-warning-soft text-warning-ink",
        MEDIUM: "bg-info-soft text-info-ink",
        LOW: "bg-surface-3 text-ink-3",
    };
    const labels: Record<string, string> = {
        URGENT: "Urgente", HIGH: "Haute", MEDIUM: "Moyenne", LOW: "Basse",
    };
    return (
        <span className={cn("rounded-md px-1.5 py-0.5 text-[12px] font-medium", styles[priority] ?? styles.LOW)}>
            {labels[priority] ?? "Sans priorité"}
        </span>
    );
}

function ActivityList({ activities, onTaskClick, compact }: { activities: any[]; onTaskClick: (id: string) => void; compact?: boolean }) {
    if (activities.length === 0) {
        return <p className="py-4 text-center text-[13px] text-ink-3">Rien encore. Les tâches créées et modifiées apparaîtront ici.</p>;
    }
    return (
        <ul className={cn("space-y-3", compact && "max-h-64 overflow-y-auto")}>
            {activities.map((a: any) => (
                <li key={a.id} className="flex gap-3">
                    <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-3" aria-hidden>
                        <Activity className="size-3 text-ink-4" absoluteStrokeWidth />
                    </span>
                    <div className="min-w-0">
                        <p className="text-[13px] text-ink-2">
                            <span className="font-medium text-ink">{a.user?.name}</span> {formatActivity(a.action, a.details)}
                            {a.task && (
                                <button
                                    type="button"
                                    onClick={() => onTaskClick(a.task.id)}
                                    className={cn("ml-1 rounded-sm text-primary-600 hover:underline", FOCUS_RING)}
                                >
                                    {a.task.title}
                                </button>
                            )}
                        </p>
                        <p className="text-[12px] text-ink-3 tabular-nums">
                            {new Date(a.createdAt).toLocaleString("fr-FR", {
                                day: "numeric", month: "short", ...(compact ? {} : { year: "numeric" }), hour: "2-digit", minute: "2-digit",
                            })}
                        </p>
                    </div>
                </li>
            ))}
        </ul>
    );
}

function ProjectSettings({ project, onUpdate, projectsBase }: { project: ProjectData; onUpdate: () => void; projectsBase: string }) {
    const { data: session } = useSession();
    const toast = useToast();
    const router = useRouter();
    const [name, setName] = useState(project.name);
    const [description, setDescription] = useState(project.description || "");
    const [color, setColor] = useState(project.color || "#6366f1");
    const [status, setStatus] = useState(project.status);
    const [nameError, setNameError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [savingTemplate, setSavingTemplate] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const canEdit = project.permissions?.canEdit ?? false;
    const canDelete = project.permissions?.canDelete ?? false;
    // Templates are created by managers and developers (POST /api/projects/templates).
    const canSaveTemplate = ["MANAGER", "DEVELOPER"].includes(session?.user?.role ?? "");

    const save = async (e: FormEvent) => {
        e.preventDefault();
        if (!name.trim()) {
            setNameError("Donnez un nom au projet.");
            document.getElementById("project-settings-name")?.focus();
            return;
        }
        setNameError(null);
        setSaving(true);
        try {
            await readJson(
                await fetch(`/api/projects/${project.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ name, description, color, status }),
                }),
            );
            toast.success("Projet enregistré");
            onUpdate();
        } catch (err) {
            toast.error("Les modifications n'ont pas été enregistrées", `${(err as Error).message}. Réessayez.`);
        } finally {
            setSaving(false);
        }
    };

    const saveAsTemplate = async () => {
        setSavingTemplate(true);
        try {
            await readJson(
                await fetch("/api/projects/templates", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        name: `Modèle ${project.name}`,
                        description: project.description,
                        projectId: project.id,
                    }),
                }),
            );
            toast.success("Modèle créé", `« Modèle ${project.name} » reprend les tâches de ce projet.`);
        } catch (err) {
            toast.error("Le modèle n'a pas été créé", `${(err as Error).message}. Réessayez.`);
        } finally {
            setSavingTemplate(false);
        }
    };

    const deleteProject = async () => {
        setDeleting(true);
        try {
            await readJson(await fetch(`/api/projects/${project.id}`, { method: "DELETE" }));
            toast.success(`« ${project.name} » supprimé`);
            router.push(projectsBase);
        } catch (err) {
            toast.error(`« ${project.name} » n'a pas été supprimé`, `${(err as Error).message}. Réessayez.`);
            setDeleting(false);
            setConfirmDelete(false);
        }
    };

    if (!canEdit && !canDelete) {
        return (
            <div className={cn(CARD, "max-w-xl p-5")}>
                <p className="text-[14px] font-semibold text-ink">Paramètres réservés</p>
                <p className="mt-1 text-[13px] text-ink-3">
                    Seuls le propriétaire ({project.owner.name}), un administrateur du projet ou un manager peuvent modifier ce projet. Vous pouvez travailler sur ses tâches.
                </p>
            </div>
        );
    }

    return (
        <div className="max-w-xl space-y-6">
            {canEdit && (
                <form onSubmit={save} noValidate className="space-y-4">
                    <Input
                        id="project-settings-name"
                        label="Nom du projet"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        error={nameError ?? undefined}
                    />
                    <Textarea
                        id="project-settings-description"
                        label="Description"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        rows={4}
                    />
                    <div className="grid grid-cols-2 gap-4">
                        <Field label="Couleur" htmlFor="project-settings-color">
                            <input
                                id="project-settings-color"
                                type="color"
                                value={color}
                                onChange={(e) => setColor(e.target.value)}
                                className={cn("h-10 w-full cursor-pointer rounded-control border border-line bg-surface", FOCUS_RING)}
                            />
                        </Field>
                        <Field label="Statut" htmlFor="project-settings-status">
                            <select
                                id="project-settings-status"
                                value={status}
                                onChange={(e) => setStatus(e.target.value)}
                                className={cn(FIELD_BASE, "h-10 px-3 text-sm")}
                            >
                                <option value="ACTIVE">Actif</option>
                                <option value="COMPLETED">Terminé</option>
                                <option value="ARCHIVED">Archivé</option>
                            </select>
                        </Field>
                    </div>

                    <div className="flex flex-wrap gap-3">
                        <Button type="submit" isLoading={saving} className="active:scale-[0.96]">
                            Enregistrer
                        </Button>
                        {canSaveTemplate && (
                            <Button type="button" variant="secondary" isLoading={savingTemplate} onClick={saveAsTemplate} className="active:scale-[0.96]">
                                Enregistrer comme modèle
                            </Button>
                        )}
                    </div>
                </form>
            )}

            {canDelete && (
                <section className="border-t border-line-subtle pt-6">
                    <h2 className="mb-1 text-[14px] font-semibold text-danger-ink">Supprimer le projet</h2>
                    <p className="mb-3 text-[13px] text-ink-3">Le projet et toutes ses tâches disparaissent pour toute l&apos;équipe.</p>
                    <Button variant="danger" onClick={() => setConfirmDelete(true)} className="active:scale-[0.96]">
                        Supprimer « {project.name} »
                    </Button>
                </section>
            )}

            <ConfirmModal
                isOpen={confirmDelete}
                onClose={() => !deleting && setConfirmDelete(false)}
                onConfirm={() => void deleteProject()}
                title={`Supprimer « ${project.name} » ?`}
                message={`Le projet et ${(project.taskStats?.total ?? 0) > 1 ? `ses ${project.taskStats.total} tâches` : (project.taskStats?.total ?? 0) === 1 ? "sa tâche" : "son contenu"} seront supprimés pour toute l'équipe. Cette action est définitive.`}
                confirmText="Supprimer le projet"
                cancelText="Garder le projet"
                variant="danger"
                isLoading={deleting}
            />
        </div>
    );
}

// ============================================
// HELPERS
// ============================================

const STATUS_WORD: Record<string, string> = {
    TODO: "À faire",
    IN_PROGRESS: "En cours",
    IN_REVIEW: "En revue",
    DONE: "Terminée",
    ACTIVE: "Actif",
    COMPLETED: "Terminé",
    ARCHIVED: "Archivé",
};

function formatActivity(action: string, details: any): string {
    switch (action) {
        case "project_created": return "a créé le projet";
        case "project_updated":
            return details?.statusTo ? `a passé le projet en « ${STATUS_WORD[details.statusTo] ?? "autre statut"} »` : "a mis à jour le projet";
        case "project_duplicated": return "a dupliqué le projet";
        case "task_created": return "a créé la tâche";
        case "task_deleted": return `a supprimé la tâche « ${details?.title ?? "sans titre"} »`;
        case "status_changed":
            return details?.to ? `a passé en « ${STATUS_WORD[details.to] ?? "autre statut"} » la tâche` : "a changé le statut de la tâche";
        case "assigned": return "a modifié l'assignation de";
        case "priority_changed": return "a changé la priorité de";
        case "commented": return "a commenté";
        case "subtask_created": return "a ajouté une sous-tâche à";
        case "member_added": return "a ajouté un membre au projet";
        case "milestone_created": return `a créé le jalon « ${details?.title ?? "sans titre"} »`;
        case "bulk_status_change": return `a mis à jour ${details?.taskCount ?? 0} tâches`;
        default: return "a modifié le projet";
    }
}
