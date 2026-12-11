import { codesOfStatus } from "@/lib/statuses/catalog";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { DateTime } from "luxon";
import type { Prisma, ActionResult as DbActionResult, Channel as DbChannel } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { ACTION_RESULT_LABELS } from "@/lib/types";
import type { ActionResult, Channel } from "@/lib/types";
import { APP_TIMEZONE } from "@/lib/stats/metrics";

// ============================================
// GET /api/sdr/actions
// Returns the current SDR/BD's actions (calls and other actions) for "my activity" and history.
//
// Query:
//   period     today | all (default today; « today » is the Paris day)
//   limit      page size (default 50, max 500)
//   cursor     id of the last row of the previous page (« Charger plus »)
//   dateFrom   "yyyy-MM-dd" (start of that Paris day) or an ISO instant
//   dateTo     "yyyy-MM-dd" (end of that Paris day) or an ISO instant
//   q          words searched in contact name, société, note (all words must match)
//   missionId, result, channel
//   withTotals 1 → adds `total` (every matching row) and `dayCounts` (per Paris day)
//
// Response: { success, data: Item[], nextCursor: string | null, total?, dayCounts? }.
// `data` stays a bare array: the dashboards and the console read it as is.
// ============================================

/** Day counts are computed by scanning matching rows: skipped above this size. */
const DAY_COUNT_SCAN_MAX = 20_000;

const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function parseBound(raw: string | null, side: "start" | "end"): Date | null {
    if (!raw) return null;
    if (DAY_ONLY.test(raw)) {
        const day = DateTime.fromISO(raw, { zone: APP_TIMEZONE });
        if (!day.isValid) return null;
        return (side === "start" ? day.startOf("day") : day.endOf("day")).toJSDate();
    }
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
}

const parisDay = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });

export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json(
                { success: false, error: "Non autorisé" },
                { status: 401 }
            );
        }

        const role = session.user.role as string;
        if (role !== "SDR" && role !== "BUSINESS_DEVELOPER" && role !== "BOOKER") {
            return NextResponse.json(
                { success: false, error: "Réservé aux SDR/BD" },
                { status: 403 }
            );
        }

        const { searchParams } = new URL(request.url);
        const period = searchParams.get("period") || "today"; // today | all
        const limit = Math.min(parseInt(searchParams.get("limit") || "50") || 50, 500);
        const cursor = searchParams.get("cursor");
        const rawFrom = searchParams.get("dateFrom");
        const rawTo = searchParams.get("dateTo");
        const missionId = searchParams.get("missionId");
        const result = searchParams.get("result");
        const channel = searchParams.get("channel");
        const q = (searchParams.get("q") || "").trim().slice(0, 100);
        const withTotals = searchParams.get("withTotals") === "1";
        const sdrId = session.user.id;
        const isBooker = role === "BOOKER";

        const dateFrom = parseBound(rawFrom, "start");
        const dateTo = parseBound(rawTo, "end");
        if ((rawFrom && !dateFrom) || (rawTo && !dateTo)) {
            return NextResponse.json(
                { success: false, error: "Date invalide : utilisez le format AAAA-MM-JJ." },
                { status: 400 }
            );
        }

        const createdAt: { gte?: Date; lte?: Date } = {};
        if (period === "today") {
            createdAt.gte = DateTime.now().setZone(APP_TIMEZONE).startOf("day").toJSDate();
        }
        if (dateFrom) createdAt.gte = dateFrom;
        if (dateTo) createdAt.lte = dateTo;

        const and: Prisma.ActionWhereInput[] = [];
        // Booker sees ALL actions; SDR/BD sees only their own
        if (!isBooker) and.push({ sdrId });
        if (createdAt.gte || createdAt.lte) and.push({ createdAt });
        if (missionId) and.push({ campaign: { missionId } });
        if (result) and.push({ result: { in: codesOfStatus(result) as DbActionResult[] } });
        if (channel) {
            if (!["CALL", "EMAIL", "LINKEDIN"].includes(channel)) {
                return NextResponse.json({ success: false, error: "Canal inconnu : CALL, EMAIL ou LINKEDIN." }, { status: 400 });
            }
            and.push({ channel: channel as DbChannel });
        }
        for (const word of q.split(/\s+/).filter(Boolean).slice(0, 5)) {
            const contains = { contains: word, mode: "insensitive" as const };
            and.push({
                OR: [
                    { contact: { firstName: contains } },
                    { contact: { lastName: contains } },
                    { contact: { company: { name: contains } } },
                    { company: { name: contains } },
                    { note: contains },
                ],
            });
        }
        const where: Prisma.ActionWhereInput = and.length ? { AND: and } : {};

        const rows = await prisma.action.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: limit + 1,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            include: {
                sdr: {
                    select: { id: true, name: true },
                },
                contact: {
                    select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        title: true,
                        phone: true,
                        company: { select: { id: true, name: true, phone: true } },
                    },
                },
                company: {
                    select: { id: true, name: true, phone: true },
                },
                campaign: {
                    select: {
                        name: true,
                        missionId: true,
                        mission: { select: { id: true, name: true } },
                    },
                },
            },
        });
        const hasMore = rows.length > limit;
        const actions = hasMore ? rows.slice(0, limit) : rows;
        const nextCursor = hasMore ? actions[actions.length - 1].id : null;

        const items = actions.map((a) => {
            const contactName = a.contact
                ? `${(a.contact.firstName || "").trim()} ${(a.contact.lastName || "").trim()}`.trim() || a.contact.company?.name
                : null;
            const companyName = a.contact?.company?.name ?? a.company?.name ?? null;
            const phone = a.contact?.phone ?? a.contact?.company?.phone ?? a.company?.phone ?? null;
            const label = ACTION_RESULT_LABELS[(a.result as ActionResult)] ?? a.result;
            const companyIdResolved = a.companyId ?? a.contact?.company?.id ?? null;

            return {
                id: a.id,
                contactId: a.contactId,
                companyId: companyIdResolved,
                result: a.result,
                resultLabel: label,
                channel: a.channel as Channel,
                campaignName: a.campaign?.name,
                missionId: a.campaign?.mission?.id,
                missionName: a.campaign?.mission?.name,
                contactName: contactName || undefined,
                companyName: companyName || undefined,
                phone: phone || undefined,
                note: a.note ?? undefined,
                createdAt: a.createdAt.toISOString(),
                callbackDate: a.callbackDate?.toISOString() ?? null,
                duration: a.duration ?? null,
            };
        });

        let total: number | undefined;
        let dayCounts: { day: string; total: number; calls: number }[] | undefined;
        if (withTotals) {
            total = !cursor && !hasMore ? actions.length : await prisma.action.count({ where });
            if (total <= DAY_COUNT_SCAN_MAX) {
                const scan = !cursor && !hasMore
                    ? actions.map((a) => ({ createdAt: a.createdAt, channel: a.channel }))
                    : await prisma.action.findMany({ where, select: { createdAt: true, channel: true } });
                const byDay = new Map<string, { total: number; calls: number }>();
                for (const a of scan) {
                    const day = parisDay.format(a.createdAt);
                    const entry = byDay.get(day) ?? { total: 0, calls: 0 };
                    entry.total += 1;
                    if (a.channel === "CALL") entry.calls += 1;
                    byDay.set(day, entry);
                }
                dayCounts = [...byDay.entries()].map(([day, c]) => ({ day, ...c }));
            }
        }

        return NextResponse.json({
            success: true,
            data: items,
            nextCursor,
            ...(total !== undefined ? { total } : {}),
            ...(dayCounts ? { dayCounts } : {}),
        });
    } catch (error) {
        console.error("[GET /api/sdr/actions] Error:", error);
        return NextResponse.json(
            { success: false, error: "L'historique n'a pas pu être lu. Réessayez dans un instant." },
            { status: 500 }
        );
    }
}
