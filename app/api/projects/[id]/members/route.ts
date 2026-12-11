import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

// POST /api/projects/[id]/members - Add member
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }

        const { id } = await params;
        const body = await req.json();
        const { userId, role } = body;

        if (!userId) {
            return NextResponse.json({ success: false, error: "userId requis" }, { status: 400 });
        }

        const project = await prisma.project.findUnique({
            where: { id },
            include: { members: true },
        });

        if (!project) {
            return NextResponse.json({ success: false, error: "Projet non trouvé" }, { status: 404 });
        }

        // Check permissions
        const isOwner = project.ownerId === session.user.id;
        const isAdmin = project.members.some(
            (m) => m.userId === session.user.id && ["owner", "admin"].includes(m.role)
        );
        const isManager = session.user.role === "MANAGER";

        // Same rule as editing the project: owner, project admin or manager.
        if (!isOwner && !isAdmin && !isManager) {
            return NextResponse.json(
                { success: false, error: "Seuls le propriétaire, un administrateur du projet ou un manager peuvent ajouter un membre" },
                { status: 403 }
            );
        }

        // Only an owner or a manager hands out the admin or owner role.
        const memberRole = role === "admin" && (isOwner || isManager) ? "admin" : "member";

        const member = await prisma.projectMember.create({
            data: {
                projectId: id,
                userId,
                role: memberRole,
            },
            include: {
                user: { select: { id: true, name: true, email: true } },
            },
        });

        // Log activity
        await prisma.projectActivity.create({
            data: {
                projectId: id,
                userId: session.user.id,
                action: "member_added",
                details: { addedUserId: userId, memberRole },
            },
        });

        return NextResponse.json({ success: true, data: member });
    } catch (error: any) {
        if (error?.code === "P2002") {
            return NextResponse.json({ success: false, error: "Membre déjà ajouté" }, { status: 409 });
        }
        console.error("POST /api/projects/[id]/members error:", error);
        return NextResponse.json({ success: false, error: "Erreur serveur" }, { status: 500 });
    }
}

// DELETE /api/projects/[id]/members - Remove member
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }

        const { id } = await params;
        const { searchParams } = new URL(req.url);
        const userId = searchParams.get("userId");

        if (!userId) {
            return NextResponse.json({ success: false, error: "userId requis" }, { status: 400 });
        }

        const project = await prisma.project.findUnique({
            where: { id },
            include: { members: true },
        });

        if (!project) {
            return NextResponse.json({ success: false, error: "Projet non trouvé" }, { status: 404 });
        }

        // Cannot remove owner
        if (project.ownerId === userId) {
            return NextResponse.json({ success: false, error: "Impossible de retirer le propriétaire" }, { status: 400 });
        }

        const isOwner = project.ownerId === session.user.id;
        const isAdmin = project.members.some(
            (m) => m.userId === session.user.id && ["owner", "admin"].includes(m.role)
        );
        const isManager = session.user.role === "MANAGER";
        const isSelf = userId === session.user.id;

        // Owner, project admin or manager; anyone may leave a project.
        if (!isOwner && !isAdmin && !isManager && !isSelf) {
            return NextResponse.json(
                { success: false, error: "Seuls le propriétaire, un administrateur du projet ou un manager peuvent retirer un membre" },
                { status: 403 }
            );
        }

        await prisma.projectMember.deleteMany({
            where: { projectId: id, userId },
        });

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error("DELETE /api/projects/[id]/members error:", error);
        return NextResponse.json({ success: false, error: "Erreur serveur" }, { status: 500 });
    }
}
