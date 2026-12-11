import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { Prisma, ProjectStatus, TaskPriority } from "@prisma/client";

type ProjectMemberInput = {
    userId?: string;
    role?: string;
};

type CreateProjectBody = {
    name?: string;
    description?: string;
    clientId?: string;
    members?: ProjectMemberInput[];
    startDate?: string;
    endDate?: string;
    color?: string;
    icon?: string;
    templateId?: string;
};

type TemplateTask = {
    title: string;
    description?: string | null;
    priority?: TaskPriority;
};

type TemplateStructure = {
    tasks?: TemplateTask[];
};

// GET /api/projects - List projects with filtering, sorting, stats
export async function GET(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }

        const userId = session.user.id;
        const role = session.user.role;
        const { searchParams } = new URL(req.url);

        // Filters
        const status = searchParams.get("status");
        const clientId = searchParams.get("clientId");
        const ownerId = searchParams.get("ownerId");
        const search = searchParams.get("search");
        const sortBy = searchParams.get("sortBy") || "updatedAt";
        const sortOrder = searchParams.get("sortOrder") || "desc";
        const page = Math.max(1, parseInt(searchParams.get("page") || "1") || 1);
        const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") || "50") || 50));

        // Build where clause based on role: a client reads its company's projects,
        // everyone else the projects they own or belong to (never every project).
        let baseWhere: Prisma.ProjectWhereInput;

        if (role === "CLIENT") {
            const user = await prisma.user.findUnique({
                where: { id: userId },
                select: { clientId: true },
            });
            if (user?.clientId) {
                baseWhere = { clientId: user.clientId };
            } else {
                baseWhere = { id: "none" };
            }
        } else {
            baseWhere = {
                OR: [
                    { ownerId: userId },
                    { members: { some: { userId } } },
                ],
            };
        }
        const whereClause: Prisma.ProjectWhereInput = { ...baseWhere };

        // Apply filters
        if (status && Object.values(ProjectStatus).includes(status as ProjectStatus)) {
            whereClause.status = status as ProjectStatus;
        }
        if (clientId) whereClause.clientId = clientId;
        if (ownerId) whereClause.ownerId = ownerId;
        if (search) {
            whereClause.AND = [
                {
                    OR: [
                        { name: { contains: search, mode: "insensitive" } },
                        { description: { contains: search, mode: "insensitive" } },
                    ],
                },
            ];
        }

        // Build orderBy
        const sortDirection: Prisma.SortOrder = sortOrder === "asc" ? "asc" : "desc";
        const orderByMap: Record<string, Prisma.ProjectOrderByWithRelationInput> = {
            name: { name: sortDirection },
            createdAt: { createdAt: sortDirection },
            updatedAt: { updatedAt: sortDirection },
            status: { status: sortDirection },
        };
        const orderBy = orderByMap[sortBy] || { updatedAt: "desc" };

        // Page figures: every project the caller can see, whatever the filters and the page.
        const [projects, total, statusGroups, overdueTasks] = await Promise.all([
            prisma.project.findMany({
                where: whereClause,
                include: {
                    owner: { select: { id: true, name: true, email: true } },
                    client: { select: { id: true, name: true } },
                    members: {
                        include: {
                            user: { select: { id: true, name: true, email: true } },
                        },
                    },
                    _count: {
                        select: { tasks: true },
                    },
                    tasks: {
                        select: { status: true, dueDate: true },
                    },
                },
                orderBy,
                skip: (page - 1) * limit,
                take: limit,
            }),
            prisma.project.count({ where: whereClause }),
            prisma.project.groupBy({
                by: ["status"],
                where: baseWhere,
                _count: { _all: true },
            }),
            prisma.task.count({
                where: {
                    project: baseWhere,
                    dueDate: { lt: new Date() },
                    status: { not: "DONE" },
                },
            }),
        ]);

        const countOf = (s: ProjectStatus) => statusGroups.find((g) => g.status === s)?._count._all ?? 0;
        const summary = {
            total: statusGroups.reduce((acc, g) => acc + g._count._all, 0),
            active: countOf("ACTIVE"),
            completed: countOf("COMPLETED"),
            archived: countOf("ARCHIVED"),
            overdueTasks,
        };

        // Add task stats to each project
        const projectsWithStats = projects.map((p) => {
            const tasksByStatus = {
                TODO: 0,
                IN_PROGRESS: 0,
                IN_REVIEW: 0,
                DONE: 0,
            };
            let overdueCount = 0;
            const now = new Date();

            p.tasks.forEach((t) => {
                tasksByStatus[t.status as keyof typeof tasksByStatus]++;
                if (t.dueDate && new Date(t.dueDate) < now && t.status !== "DONE") {
                    overdueCount++;
                }
            });

            const totalTasks = p.tasks.length;
            const completedTasks = tasksByStatus.DONE;
            const completionPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

            const projectData: Partial<typeof p> = { ...p };
            delete projectData.tasks;
            return {
                ...projectData,
                taskStats: {
                    ...tasksByStatus,
                    total: totalTasks,
                    overdue: overdueCount,
                    completionPercent,
                },
            };
        });

        return NextResponse.json({
            success: true,
            data: projectsWithStats,
            summary,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            },
        });
    } catch (error) {
        console.error("GET /api/projects error:", error);
        return NextResponse.json({ success: false, error: "Erreur serveur" }, { status: 500 });
    }
}

// POST /api/projects - Create project
export async function POST(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }

        const role = session.user.role;
        if (!["MANAGER", "DEVELOPER", "BUSINESS_DEVELOPER", "SDR"].includes(role || "")) {
            return NextResponse.json({ success: false, error: "Rôle non autorisé" }, { status: 403 });
        }

        const body = (await req.json()) as CreateProjectBody;
        const { name, description, clientId, members, startDate, endDate, color, icon, templateId } = body;

        if (!name?.trim()) {
            return NextResponse.json({ success: false, error: "Nom requis" }, { status: 400 });
        }

        // If using a template, load it
        let templateTasks: TemplateTask[] = [];
        if (templateId) {
            const template = await prisma.projectTemplate.findUnique({ where: { id: templateId } });
            if (template?.structure) {
                const structure = template.structure as TemplateStructure;
                templateTasks = structure.tasks || [];
            }
        }

        const managerUsers = await prisma.user.findMany({
            where: {
                role: "MANAGER",
                isActive: true,
            },
            select: { id: true },
        });

        const memberMap = new Map<string, string>();
        memberMap.set(session.user.id, "owner");

        for (const manager of managerUsers) {
            if (manager.id !== session.user.id) {
                memberMap.set(manager.id, "admin");
            }
        }

        for (const member of members || []) {
            if (!member?.userId || member.userId === session.user.id) continue;
            if (!memberMap.has(member.userId)) {
                memberMap.set(member.userId, member.role || "member");
            }
        }

        const project = await prisma.project.create({
            data: {
                name: name.trim(),
                description: description?.trim() || null,
                ownerId: session.user.id,
                // Linking a project to a client shows it in that client's portal: managers only.
                clientId: role === "MANAGER" ? clientId || null : null,
                startDate: startDate ? new Date(startDate) : null,
                endDate: endDate ? new Date(endDate) : null,
                color: color || "#6366f1",
                icon: icon || "folder",
                members: {
                    create: Array.from(memberMap.entries()).map(([userId, memberRole]) => ({
                        userId,
                        role: memberRole,
                    })),
                },
            },
            include: {
                owner: { select: { id: true, name: true, email: true } },
                client: { select: { id: true, name: true } },
                members: {
                    include: {
                        user: { select: { id: true, name: true, email: true } },
                    },
                },
                _count: { select: { tasks: true } },
            },
        });

        // Create tasks from template
        if (templateTasks.length > 0) {
            for (let i = 0; i < templateTasks.length; i++) {
                const t = templateTasks[i];
                await prisma.task.create({
                    data: {
                        projectId: project.id,
                        title: t.title,
                        description: t.description || null,
                        priority: t.priority || "MEDIUM",
                        position: i,
                        createdById: session.user.id,
                    },
                });
            }
        }

        // Log activity
        await prisma.projectActivity.create({
            data: {
                projectId: project.id,
                userId: session.user.id,
                action: "project_created",
                details: { name: project.name },
            },
        });

        return NextResponse.json({ success: true, data: project });
    } catch (error) {
        console.error("POST /api/projects error:", error);
        return NextResponse.json({ success: false, error: "Erreur serveur" }, { status: 500 });
    }
}
