import { db } from '../db/sqlite';
import { OrderStatus, PendingApproval } from '../types';
import { generateId } from '../utils/crypto';
import { createAndEmitNotification } from './notifications';

interface ApprovalRow {
  id: string;
  owner_id: string;
  tool_name: string;
  action_summary: string;
  payload_json: string;
  status: string;
  requested_by: string;
  created_at: string;
  resolved_at: string | null;
}

export function mapApprovalRow(row: ApprovalRow): PendingApproval {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(row.payload_json) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    toolName: row.tool_name,
    actionSummary: row.action_summary,
    payload,
    status: row.status as 'pending' | 'approved' | 'rejected',
    requestedBy: row.requested_by,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

export async function createPendingApproval(params: {
  ownerId: string;
  toolName: string;
  actionSummary: string;
  payload: Record<string, unknown>;
  requestedBy?: string;
}): Promise<PendingApproval> {
  const now = new Date().toISOString();
  const id = generateId('apr');
  db.prepare(
    `INSERT INTO pending_approvals (id, owner_id, tool_name, action_summary, payload_json, status, requested_by, created_at, resolved_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, NULL)`
  ).run(
    id,
    params.ownerId,
    params.toolName,
    params.actionSummary,
    JSON.stringify(params.payload),
    params.requestedBy || 'Gemini MCP',
    now
  );

  const row = db.prepare('SELECT * FROM pending_approvals WHERE id = ?').get<ApprovalRow>(id);
  const approval = mapApprovalRow(row!);

  await createAndEmitNotification({
    ownerId: params.ownerId,
    category: 'gemini',
    sound: 'gemini-ping',
    title: 'Single-Tap AI Approval Needed',
    message: params.actionSummary,
    deepLink: '/home/approvals',
  });

  return approval;
}

export function resolveApprovalAction(
  ownerId: string,
  approvalId: string,
  decision: 'approved' | 'rejected'
): { approval: PendingApproval; executionResult: string } {
  const row = db
    .prepare('SELECT * FROM pending_approvals WHERE id = ? AND owner_id = ?')
    .get<ApprovalRow>(approvalId, ownerId);

  if (!row) {
    throw new Error('Pending approval not found');
  }

  const now = new Date().toISOString();
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(row.payload_json) as Record<string, unknown>;
  } catch {
    payload = {};
  }

  let executionResult = 'Rejected by user.';

  if (decision === 'approved' && row.status === 'pending') {
    if (row.tool_name === 'tasks_bulk_delete') {
      const ids = Array.isArray(payload.taskIds)
        ? payload.taskIds.filter((v): v is string => typeof v === 'string')
        : [];
      if (ids.length > 0) {
        const placeholders = ids.map(() => '?').join(',');
        const res = db
          .prepare(`DELETE FROM tasks WHERE owner_id = ? AND id IN (${placeholders})`)
          .run(ownerId, ...ids);
        executionResult = `Deleted ${String(res.changes)} task(s).`;
      } else {
        executionResult = 'No matching task IDs to delete.';
      }
    } else if (row.tool_name === 'memories_bulk_delete') {
      const ids = Array.isArray(payload.memoryIds)
        ? payload.memoryIds.filter((v): v is string => typeof v === 'string')
        : [];
      if (ids.length > 0) {
        const placeholders = ids.map(() => '?').join(',');
        const res = db
          .prepare(`DELETE FROM memories WHERE owner_id = ? AND id IN (${placeholders})`)
          .run(ownerId, ...ids);
        executionResult = `Deleted ${String(res.changes)} memory item(s).`;
      } else {
        executionResult = 'No matching memory IDs to delete.';
      }
    } else if (row.tool_name === 'gemini_plans_overwrite') {
      const planId = typeof payload.planId === 'string' ? payload.planId : '';
      const title = typeof payload.title === 'string' ? payload.title : undefined;
      const content = typeof payload.content === 'string' ? payload.content : undefined;
      const checklist = Array.isArray(payload.checklist) ? payload.checklist : undefined;
      const planDate = typeof payload.planDate === 'string' ? payload.planDate : undefined;
      const planTime = typeof payload.planTime === 'string' ? payload.planTime : undefined;
      if (planId) {
        const existing = db
          .prepare('SELECT * FROM gemini_plans WHERE id = ? AND owner_id = ?')
          .get<{
            id: string;
            title: string;
            content: string;
            checklist_json: string;
            plan_date: string;
            plan_time: string;
          }>(planId, ownerId);
        if (existing) {
          db.prepare(
            `UPDATE gemini_plans
             SET title = ?, content = ?, checklist_json = ?, plan_date = ?, plan_time = ?, updated_at = ?
             WHERE id = ? AND owner_id = ?`
          ).run(
            title ?? existing.title,
            content ?? existing.content,
            checklist ? JSON.stringify(checklist) : existing.checklist_json,
            planDate ?? existing.plan_date,
            planTime ?? existing.plan_time,
            now,
            planId,
            ownerId
          );
          executionResult = `Overwrote Gemini plan "${title ?? existing.title}".`;
        } else {
          executionResult = 'Target Gemini plan not found.';
        }
      }
    } else if (row.tool_name === 'orders_update_status') {
      const orderId = typeof payload.orderId === 'string' ? payload.orderId : '';
      const externalRef = typeof payload.externalRef === 'string' ? payload.externalRef : '';
      const nextStatus = (typeof payload.nextStatus === 'string'
        ? payload.nextStatus
        : 'in_progress') as OrderStatus;

      if (orderId) {
        db.prepare(
          'UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
        ).run(nextStatus, now, orderId, ownerId);
        executionResult = `Updated order status to "${nextStatus}".`;
      } else if (externalRef) {
        db.prepare(
          'UPDATE orders SET status = ?, updated_at = ? WHERE external_ref = ? AND owner_id = ?'
        ).run(nextStatus, now, externalRef, ownerId);
        executionResult = `Updated order ${externalRef} status to "${nextStatus}".`;
      }
    } else {
      executionResult = `Approved action "${row.tool_name}".`;
    }
  } else if (decision === 'approved') {
    executionResult = 'Approval was already processed.';
  }

  db.prepare(
    'UPDATE pending_approvals SET status = ?, resolved_at = ? WHERE id = ? AND owner_id = ?'
  ).run(decision, now, approvalId, ownerId);

  const updated = db
    .prepare('SELECT * FROM pending_approvals WHERE id = ?')
    .get<ApprovalRow>(approvalId);

  return {
    approval: mapApprovalRow(updated!),
    executionResult,
  };
}
