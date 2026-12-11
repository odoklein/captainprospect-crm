import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

// GET /api/projects/[id]/activity - Activity feed
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }

        const { id } = await params;

        // The feed is for the project's people: owner, members, managers.
        const project = await prisma.project.findUnique({
            where: { id },
            select: { ownerId: true, members: { where: { userId: session.user.id }, select: { id: true } } },
        });
        if (!project) {
            return NextResponse.json({ success: false, error: "Projet non trouvé" }, { status: 404 });
        }
        if (session.user.role !== "MANAGER" && project.ownerId !== session.user.id && project.members.length === 0) {
            return NextResponse.json({ success: false, error: "Vous n'avez pas accès à ce projet" }, { status: 403 });
        }

        const { searchParams } = new URL(req.url);
        const page = Math.max(1, parseInt(searchParams.get("page") || "1") || 1);
        const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "30") || 30));
        const actionFilter = searchParams.get("action"); // filter by action type

        const whereClause: any = { projectId: id };
        if (actionFilter) {
            whereClause.action = actionFilter;
        }

        const [activities, total] = await Promise.all([
            prisma.projectActivity.findMany({
                where: whereClause,
                include: {
                    user: { select: { id: true, name: true } },
                    task: { select: { id: true, title: true } },
                },
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * limit,
                take: limit,
            }),
            prisma.projectActivity.count({ where: whereClause }),
        ]);

        return NextResponse.json({
            success: true,
            data: activities,
            pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
        });
    } catch (error) {
        console.error("GET /api/projects/[id]/activity error:", error);
        return NextResponse.json({ success: false, error: "Erreur serveur" }, { status: 500 });
    }
}
