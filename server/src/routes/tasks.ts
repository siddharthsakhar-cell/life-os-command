import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/sqlite';
import type { AuthenticatedRequest } from '../middleware/auth';
import {
  createCalendarEventWithGoogle,
  listCalendarEventsForOwner,
  syncGoogleCalendarAndTasks,
} from '../services/google';
import { PriorityLevel, RepeatRule, SubTask, TaskItem, TaskList } from '../types';
import { generateId } from '../utils/crypto';

export const tasksRouter = Router();

interface TaskListRow {
  id: string;
  owner_id: string;
  name: string;
  color: string;
  icon: string;
  google_task_list_id: string | null;
  sort_order: number;
  created_at: string;
}

interface TaskRow {
  id: string;
  owner_id: string;
  list_id: string;
  title: string;
  notes: string;
  subtasks_json: string;
  priority: string;
  due_date: string | null;
  reminder_time: string | null;
  repeat_rule: string;
  repeat_days_json: string;
  is_complete_day: number;
  completed: number;
  completed_at: string | null;
  google_task_id: string | null;
  created_at: string;
  updated_at: string;
}

export function mapTaskListRow(row: TaskListRow): TaskList {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    color: row.color,
    icon: row.icon,
    googleTaskListId: row.google_task_list_id,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

export function mapTaskRow(row: TaskRow): TaskItem {
  let subtasks: SubTask[] = [];
  let repeatDays: number[] = [];
  try {
    subtasks = JSON.parse(row.subtasks_json) as SubTask[];
  } catch {
    subtasks = [];
  }
  try {
    repeatDays = JSON.parse(row.repeat_days_json) as number[];
  } catch {
    repeatDays = [];
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    listId: row.list_id,
    title: row.title,
    notes: row.notes,
    subtasks,
    priority: row.priority as PriorityLevel,
    dueDate: row.due_date,
    reminderTime: row.reminder_time,
    repeatRule: row.repeat_rule as RepeatRule,
    repeatDays,
    isCompleteDay: row.is_complete_day === 1,
    completed: row.completed === 1,
    completedAt: row.completed_at,
    googleTaskId: row.google_task_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

tasksRouter.get('/api/tasks/lists', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const rows = db
    .prepare('SELECT * FROM task_lists WHERE owner_id = ? ORDER BY sort_order ASC, created_at ASC')
    .all<TaskListRow>(ownerId);
  res.json({ lists: rows.map(mapTaskListRow) });
});

const createListSchema = z.object({
  name: z.string().min(1).max(80),
  color: z.string().optional(),
  icon: z.string().optional(),
});

tasksRouter.post('/api/tasks/lists', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createListSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task list payload', details: parsed.error.flatten() });
    return;
  }

  const now = new Date().toISOString();
  const id = generateId('list');
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM task_lists WHERE owner_id = ?')
    .get<{ cnt: number }>(ownerId);

  db.prepare(
    `INSERT INTO task_lists (id, owner_id, name, color, icon, google_task_list_id, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`
  ).run(
    id,
    ownerId,
    parsed.data.name.trim(),
    parsed.data.color || '#A8C7FA',
    parsed.data.icon || 'list',
    countRow?.cnt ?? 0,
    now
  );

  const row = db.prepare('SELECT * FROM task_lists WHERE id = ?').get<TaskListRow>(id);
  res.status(201).json({ list: mapTaskListRow(row!) });
});

tasksRouter.delete('/api/tasks/lists/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const listId = req.params.id;
  const result = db
    .prepare('DELETE FROM task_lists WHERE id = ? AND owner_id = ?')
    .run(listId, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Task list not found' });
    return;
  }
  res.json({ ok: true });
});

tasksRouter.get('/api/tasks', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const rows = db
    .prepare(
      `SELECT * FROM tasks WHERE owner_id = ?
       ORDER BY completed ASC, is_complete_day DESC, COALESCE(due_date, '9999-12-31') ASC, created_at DESC`
    )
    .all<TaskRow>(ownerId);
  const calendarEvents = listCalendarEventsForOwner(ownerId);
  res.json({
    tasks: rows.map(mapTaskRow),
    calendarEvents,
  });
});

const subtaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  done: z.boolean(),
});

const createTaskSchema = z.object({
  listId: z.string().min(1).optional(),
  title: z.string().min(1).max(300),
  notes: z.string().optional(),
  subtasks: z.array(subtaskSchema).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  dueDate: z.string().nullable().optional(),
  reminderTime: z.string().nullable().optional(),
  repeatRule: z.enum(['none', 'daily', 'weekdays', 'weekly', 'custom']).optional(),
  repeatDays: z.array(z.number().int().min(0).max(6)).optional(),
  isCompleteDay: z.boolean().optional(),
});

tasksRouter.post('/api/tasks', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task payload', details: parsed.error.flatten() });
    return;
  }

  let listId = parsed.data.listId;
  if (!listId) {
    const firstList = db
      .prepare('SELECT id FROM task_lists WHERE owner_id = ? ORDER BY sort_order ASC LIMIT 1')
      .get<{ id: string }>(ownerId);
    if (!firstList) {
      res.status(400).json({ error: 'No task list available' });
      return;
    }
    listId = firstList.id;
  } else {
    const validList = db
      .prepare('SELECT id FROM task_lists WHERE id = ? AND owner_id = ?')
      .get<{ id: string }>(listId, ownerId);
    if (!validList) {
      res.status(404).json({ error: 'Target task list not found' });
      return;
    }
  }

  const now = new Date().toISOString();
  const id = generateId('task');
  db.prepare(
    `INSERT INTO tasks (
      id, owner_id, list_id, title, notes, subtasks_json, priority, due_date, reminder_time,
      repeat_rule, repeat_days_json, is_complete_day, completed, completed_at, google_task_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)`
  ).run(
    id,
    ownerId,
    listId,
    parsed.data.title.trim(),
    parsed.data.notes ?? '',
    JSON.stringify(parsed.data.subtasks ?? []),
    parsed.data.priority ?? 'medium',
    parsed.data.dueDate ?? null,
    parsed.data.reminderTime ?? null,
    parsed.data.repeatRule ?? 'none',
    JSON.stringify(parsed.data.repeatDays ?? []),
    parsed.data.isCompleteDay ? 1 : 0,
    now,
    now
  );

  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get<TaskRow>(id);
  res.status(201).json({ task: mapTaskRow(row!) });
});

const updateTaskSchema = z.object({
  listId: z.string().optional(),
  title: z.string().min(1).max(300).optional(),
  notes: z.string().optional(),
  subtasks: z.array(subtaskSchema).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  dueDate: z.string().nullable().optional(),
  reminderTime: z.string().nullable().optional(),
  repeatRule: z.enum(['none', 'daily', 'weekdays', 'weekly', 'custom']).optional(),
  repeatDays: z.array(z.number().int().min(0).max(6)).optional(),
  isCompleteDay: z.boolean().optional(),
  completed: z.boolean().optional(),
});

tasksRouter.patch('/api/tasks/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = updateTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task update payload', details: parsed.error.flatten() });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM tasks WHERE id = ? AND owner_id = ?')
    .get<TaskRow>(req.params.id, ownerId);

  if (!existing) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }

  const data = parsed.data;
  const now = new Date().toISOString();
  const nextCompleted = data.completed !== undefined ? data.completed : existing.completed === 1;
  const completedAt =
    data.completed === undefined
      ? existing.completed_at
      : data.completed
        ? now
        : null;

  db.prepare(
    `UPDATE tasks SET
      list_id = ?, title = ?, notes = ?, subtasks_json = ?, priority = ?,
      due_date = ?, reminder_time = ?, repeat_rule = ?, repeat_days_json = ?,
      is_complete_day = ?, completed = ?, completed_at = ?, updated_at = ?
     WHERE id = ? AND owner_id = ?`
  ).run(
    data.listId ?? existing.list_id,
    data.title !== undefined ? data.title.trim() : existing.title,
    data.notes !== undefined ? data.notes : existing.notes,
    data.subtasks !== undefined ? JSON.stringify(data.subtasks) : existing.subtasks_json,
    data.priority ?? existing.priority,
    data.dueDate !== undefined ? data.dueDate : existing.due_date,
    data.reminderTime !== undefined ? data.reminderTime : existing.reminder_time,
    data.repeatRule ?? existing.repeat_rule,
    data.repeatDays !== undefined ? JSON.stringify(data.repeatDays) : existing.repeat_days_json,
    data.isCompleteDay !== undefined ? (data.isCompleteDay ? 1 : 0) : existing.is_complete_day,
    nextCompleted ? 1 : 0,
    completedAt,
    now,
    existing.id,
    ownerId
  );

  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get<TaskRow>(existing.id);
  res.json({ task: mapTaskRow(row!) });
});

tasksRouter.delete('/api/tasks/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const result = db
    .prepare('DELETE FROM tasks WHERE id = ? AND owner_id = ?')
    .run(req.params.id, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }
  res.json({ ok: true });
});

const createEventSchema = z.object({
  title: z.string().min(1).max(200),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  allDay: z.boolean().optional(),
  location: z.string().nullable().optional(),
});

tasksRouter.post('/api/calendar/events', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const parsed = createEventSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid calendar event', details: parsed.error.flatten() });
      return;
    }
    const result = await createCalendarEventWithGoogle(ownerId, parsed.data);
    res.status(201).json(result);
  } catch (err) {
    console.error('[calendar/events] error:', err);
    res.status(500).json({ error: 'Failed to create calendar event' });
  }
});

tasksRouter.post('/api/integrations/google/sync', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const result = await syncGoogleCalendarAndTasks(ownerId);
    res.json(result);
  } catch (err) {
    console.error('[google/sync] error:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Google sync failed' });
  }
});
