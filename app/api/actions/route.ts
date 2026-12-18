import { NextRequest, NextResponse } from 'next/server';
import {
 successResponse,
 errorResponse,
 paginatedResponse,
 requireRole,
 withErrorHandler,
 validateRequest,
 getPaginationParams,
} from '@/lib/api-utils';
import { actionService } from '@/lib/services/ActionService';
import { liveTableAnswer } from '@/lib/actions/live-table';
import { createActionSchema, recordAction } from '@/lib/actions/record-action';
import { stampGrilleSafely } from '@/lib/sas/service';

// ============================================
// GET /api/actions - List actions
// ============================================

export const GET = withErrorHandler(async (request: NextRequest) => {
 const session = await requireRole(['MANAGER', 'SDR', 'BUSINESS_DEVELOPER', 'BOOKER'], request);
 const { searchParams } = new URL(request.url);
 const { page, limit } = getPaginationParams(searchParams);

 // Build filters
 const filters: any = { page, limit };

 const missionId = searchParams.get('missionId');
 const result = searchParams.get('result');
 const from = searchParams.get('from');
 const to = searchParams.get('to');
 const contactId = searchParams.get('contactId');
 const companyId = searchParams.get('companyId');
 if (missionId) filters.missionId = missionId;

 // When viewing actions for a specific contact or company (drawer history),
 // show ALL actions from all team members so every role can see notes & history.
 // Only filter by sdrId when listing actions in general (no entity-specific filter).
 const isEntityView = !!(contactId || companyId);

 if (session.user.role === 'SDR' || session.user.role === 'BUSINESS_DEVELOPER') {
 if (!isEntityView) {
 const isTeamLeadForMission = missionId
 ? await actionService.isTeamLeadForMission(session.user.id, missionId)
 : false;
 if (!isTeamLeadForMission) {
 filters.sdrId = session.user.id;
 }
 }
 // When isEntityView (contactId or companyId), no sdrId filter → show all actions
 } else {
 const sdrId = searchParams.get('sdrId');
 if (sdrId) filters.sdrId = sdrId;
 }
 if (result) filters.result = result;
 if (from) filters.from = new Date(from);
 if (to) filters.to = new Date(to);
 if (contactId) filters.contactId = contactId;
 if (companyId) filters.companyId = companyId;
 // Drawer history: include the company's copies in other lists of the mission.
 if (companyId && searchParams.get('includeTwins') === 'true') filters.includeTwins = true;
 const listId = searchParams.get('listId');
 if (listId) filters.listId = listId;

 // Prospection screen: slim rows, then only what changed since `known` (lib/actions/live-table).
 if (searchParams.get('view') === 'table') {
 return successResponse(liveTableAnswer(await actionService.getActionsTable(filters), searchParams.get('known')));
 }

 // Use service layer
 const { actions, total } = await actionService.getActions(filters);

 return paginatedResponse(actions, total, page, limit);
});

// ============================================
// POST /api/actions - Create new action
// ============================================

export const POST = withErrorHandler(async (request: NextRequest) => {
 const session = await requireRole(['SDR', 'MANAGER', 'BUSINESS_DEVELOPER', 'BOOKER'], request);
 const data = await validateRequest(request, createActionSchema);
 const result = await recordAction({ id: session.user.id, role: session.user.role }, data);
 if (result.ok) {
  // A booked meeting records the grille version it will be judged on at the sas.
  if (result.action?.result === 'MEETING_BOOKED' && !result.action?.rebookedAbsent) await stampGrilleSafely(result.action.id);
  return successResponse(result.action, 201);
 }
 // A refusal by the anti-doublon rules carries the company's state, so the pane can show why.
 if (result.ownership) return NextResponse.json({ success: false, error: result.error, ownership: result.ownership }, { status: result.status ?? 409 });
 return errorResponse(result.error, result.status ?? 400);
});
