import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { parisDay, parisMidnight } from "@/lib/manager-home/today-rules";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const TYPES = ["info", "success", "warning", "error"] as const;

/** Filters of the notifications page: « unread », a type, or nothing. */
function filterWhere(filter: string | null, q: string | null): Prisma.NotificationWhereInput {
    const where: Prisma.NotificationWhereInput = {};
    if (filter === "unread") where.isRead = false;
    else if (filter && (TYPES as readonly string[]).includes(filter)) where.type = filter;
    const query = q?.trim();
    if (query) {
        where.OR = [
            { title: { contains: query, mode: "insensitive" } },
            { message: { contains: query, mode: "insensitive" } },
        ];
    }
    return where;
}

// GET /api/notifications
// Query: limit (default 50, max 100), cursor (id of the last row loaded), filter
// (unread | info | success | warning | error), q (search in title and message).
// Totals come from the server, never from the loaded rows, so the bell and the
// page always agree: total, unreadCount, todayCount (Paris day) and matching
// (rows under the current filter and search).
export async function GET(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }
        const userId = session.user.id;
        const params = req.nextUrl.searchParams;
        const limitParam = Number(params.get("limit"));
        const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(Math.floor(limitParam), MAX_LIMIT) : DEFAULT_LIMIT;
        const cursor = params.get("cursor");
        const filtered = filterWhere(params.get("filter"), params.get("q"));
        const where: Prisma.NotificationWhereInput = { userId, ...filtered };
        const hasFilter = Object.keys(filtered).length > 0;
        const todayStart = parisMidnight(parisDay(new Date()));

        const [rows, unreadCount, total, todayCount, matching] = await Promise.all([
            prisma.notification.findMany({
                where,
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: limit + 1,
                ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            }),
            prisma.notification.count({ where: { userId, isRead: false } }),
            prisma.notification.count({ where: { userId } }),
            prisma.notification.count({ where: { userId, createdAt: { gte: todayStart } } }),
            hasFilter ? prisma.notification.count({ where }) : Promise.resolve(null),
        ]);

        const hasMore = rows.length > limit;
        const notifications = hasMore ? rows.slice(0, limit) : rows;
        return NextResponse.json({
            success: true,
            data: {
                notifications,
                unreadCount,
                total,
                todayCount,
                matching: matching ?? total,
                nextCursor: hasMore ? notifications[notifications.length - 1].id : null,
            },
        });
    } catch (error: unknown) {
        const prismaError = error as { code?: string };
        if (prismaError?.code === "P1001" || prismaError?.code === "P1017") {
            // Database unreachable: say so (503) rather than an empty list that reads « all caught up ».
            console.warn("Database unreachable for notifications:", prismaError?.code);
            return NextResponse.json({ success: false, error: "Base de données injoignable, réessayez dans un instant." }, { status: 503 });
        }
        console.error("GET /api/notifications error:", error);
        return NextResponse.json({ success: false, error: "Notifications non chargées, réessayez dans un instant." }, { status: 500 });
    }
}

// PATCH /api/notifications - Mark all as read, or only `ids` when given ({ ids: string[] })
export async function PATCH(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }
        const body = (await req.json().catch(() => null)) as { ids?: unknown } | null;
        const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 500) : null;

        const result = await prisma.notification.updateMany({
            where: { userId: session.user.id, isRead: false, ...(ids ? { id: { in: ids } } : {}) },
            data: { isRead: true },
        });

        return NextResponse.json({ success: true, data: { updated: result.count } });
    } catch (error: unknown) {
        const prismaError = error as { code?: string };
        if (prismaError?.code === "P1001" || prismaError?.code === "P1017") {
            console.warn("Database unreachable:", prismaError?.code);
            return NextResponse.json({ success: false, error: "Base de données injoignable, réessayez dans un instant." }, { status: 503 });
        }
        console.error("PATCH /api/notifications error:", error);
        return NextResponse.json({ success: false, error: "Notifications non mises à jour, réessayez dans un instant." }, { status: 500 });
    }
}

// DELETE /api/notifications - Delete several of the viewer's notifications in one request ({ ids: string[] })
export async function DELETE(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }
        const body = (await req.json().catch(() => null)) as { ids?: unknown } | null;
        const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
        if (ids.length === 0) {
            return NextResponse.json({ success: false, error: "Aucune notification indiquée." }, { status: 400 });
        }
        const result = await prisma.notification.deleteMany({
            where: { userId: session.user.id, id: { in: ids } },
        });
        return NextResponse.json({ success: true, data: { deleted: result.count } });
    } catch (error) {
        console.error("DELETE /api/notifications error:", error);
        return NextResponse.json({ success: false, error: "Notifications non supprimées, réessayez dans un instant." }, { status: 500 });
    }
}
