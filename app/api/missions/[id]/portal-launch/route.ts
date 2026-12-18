import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  NotFoundError,
  requireRole,
  successResponse,
  validateRequest,
  withErrorHandler,
} from "@/lib/api-utils";
import { grilleForCall, signedGrilleRequired } from "@/lib/grille/enforce";

const launchSchema = z.object({
  days: z.number().int().min(1).max(30).default(7),
});

export const POST = withErrorHandler(async (
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  await requireRole(["MANAGER"], request);
  const { id } = await params;
  const { days } = await validateRequest(request, launchSchema);

  const existing = await prisma.mission.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw new NotFoundError("Mission introuvable");

  const startedAt = new Date();
  const visibleAt = new Date(startedAt);
  visibleAt.setDate(visibleAt.getDate() + days);

  // « Pas de mission sans grille signée »: the launch phase is when the client reads and
  // accepts the grille, so on an instance that requires one the launch starts without
  // activating the mission; it is activated once the grille is in force (lib/grille/enforce).
  const activate = !(await signedGrilleRequired()) || (await grilleForCall(id)) !== null;

  const mission = await prisma.mission.update({
    where: { id },
    data: {
      ...(activate ? { status: "ACTIVE" as const, isActive: true } : {}),
      portalLaunchStartedAt: startedAt,
      portalVisibleAt: visibleAt,
    },
    select: {
      id: true,
      status: true,
      isActive: true,
      portalLaunchStartedAt: true,
      portalVisibleAt: true,
    },
  });

  return successResponse(mission);
});

export const DELETE = withErrorHandler(async (
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  await requireRole(["MANAGER"], request);
  const { id } = await params;

  const existing = await prisma.mission.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw new NotFoundError("Mission introuvable");

  const mission = await prisma.mission.update({
    where: { id },
    data: { portalVisibleAt: new Date() },
    select: {
      id: true,
      portalLaunchStartedAt: true,
      portalVisibleAt: true,
    },
  });

  return successResponse(mission);
});
