import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/sqlite';
import type { AuthenticatedRequest } from '../middleware/auth';
import { mapApprovalRow, resolveApprovalAction } from '../services/approvals';
import {
  GeminiPlan,
  GeminiPlanChecklistItem,
  MemoryCategory,
  MemoryItem,
  VideoMetadataSave,
} from '../types';
import { generateId } from '../utils/crypto';

export const homeRouter = Router();

// --- Memories ---
interface MemoryRow {
  id: string;
  owner_id: string;
  category: string;
  title: string;
  content: string;
  tags_json: string;
  gimico_synced: number;
  created_at: string;
  updated_at: string;
}

export function mapMemoryRow(row: MemoryRow): MemoryItem {
  let tags: string[] = [];
  try {
    tags = JSON.parse(row.tags_json) as string[];
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    category: row.category as MemoryCategory,
    title: row.title,
    content: row.content,
    tags,
    gimicoSynced: row.gimico_synced === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const memoryCategories = [
  'Archery Technique',
  'Daily Routine & Sleep',
  'Digital Skills',
  'Studies',
  'Business Goals',
  'General',
] as const;

homeRouter.get('/api/memories', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

  const rows = db
    .prepare('SELECT * FROM memories WHERE owner_id = ? ORDER BY updated_at DESC')
    .all<MemoryRow>(ownerId);

  let memories = rows.map(mapMemoryRow);
  if (category) {
    memories = memories.filter((m) => m.category === category);
  }
  if (q) {
    memories = memories.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
    );
  }

  res.json({ memories });
});

const createMemorySchema = z.object({
  category: z.enum(memoryCategories).default('General'),
  title: z.string().min(1).max(200),
  content: z.string().min(1),
  tags: z.array(z.string()).default([]),
  gimicoSynced: z.boolean().default(false),
});

homeRouter.post('/api/memories', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createMemorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid memory payload', details: parsed.error.flatten() });
    return;
  }

  const now = new Date().toISOString();
  const id = generateId('mem');
  db.prepare(
    `INSERT INTO memories (id, owner_id, category, title, content, tags_json, gimico_synced, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerId,
    parsed.data.category,
    parsed.data.title.trim(),
    parsed.data.content,
    JSON.stringify(parsed.data.tags),
    parsed.data.gimicoSynced ? 1 : 0,
    now,
    now
  );

  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get<MemoryRow>(id);
  res.status(201).json({ memory: mapMemoryRow(row!) });
});

homeRouter.patch('/api/memories/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createMemorySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid memory update', details: parsed.error.flatten() });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM memories WHERE id = ? AND owner_id = ?')
    .get<MemoryRow>(req.params.id, ownerId);
  if (!existing) {
    res.status(404).json({ error: 'Memory not found' });
    return;
  }

  const d = parsed.data;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE memories SET category = ?, title = ?, content = ?, tags_json = ?, gimico_synced = ?, updated_at = ?
     WHERE id = ? AND owner_id = ?`
  ).run(
    d.category ?? existing.category,
    d.title !== undefined ? d.title.trim() : existing.title,
    d.content ?? existing.content,
    d.tags !== undefined ? JSON.stringify(d.tags) : existing.tags_json,
    d.gimicoSynced !== undefined ? (d.gimicoSynced ? 1 : 0) : existing.gimico_synced,
    now,
    existing.id,
    ownerId
  );

  const updated = db.prepare('SELECT * FROM memories WHERE id = ?').get<MemoryRow>(existing.id);
  res.json({ memory: mapMemoryRow(updated!) });
});

homeRouter.delete('/api/memories/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const result = db
    .prepare('DELETE FROM memories WHERE id = ? AND owner_id = ?')
    .run(req.params.id, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Memory not found' });
    return;
  }
  res.json({ ok: true });
});

// --- Gemini Plans ---
interface GeminiPlanRow {
  id: string;
  owner_id: string;
  title: string;
  plan_date: string;
  plan_time: string;
  category: string;
  content: string;
  checklist_json: string;
  source: string;
  created_at: string;
  updated_at: string;
}

export function mapPlanRow(row: GeminiPlanRow): GeminiPlan {
  let checklist: GeminiPlanChecklistItem[] = [];
  try {
    checklist = JSON.parse(row.checklist_json) as GeminiPlanChecklistItem[];
  } catch {
    checklist = [];
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    planDate: row.plan_date,
    planTime: row.plan_time,
    category: row.category,
    content: row.content,
    checklist,
    source: (row.source === 'manual' ? 'manual' : 'gemini') as 'gemini' | 'manual',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

homeRouter.get('/api/gemini-plans', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const rows = db
    .prepare('SELECT * FROM gemini_plans WHERE owner_id = ? ORDER BY plan_date DESC, plan_time DESC')
    .all<GeminiPlanRow>(ownerId);
  res.json({ plans: rows.map(mapPlanRow) });
});

const checklistItemSchema = z.object({
  id: z.string(),
  text: z.string(),
  done: z.boolean(),
});

const createPlanSchema = z.object({
  title: z.string().min(1).max(200),
  planDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  planTime: z.string().regex(/^\d{2}:\d{2}$/).default('09:00'),
  category: z.string().default('General'),
  content: z.string().default(''),
  checklist: z.array(checklistItemSchema).default([]),
  source: z.enum(['gemini', 'manual']).default('manual'),
});

homeRouter.post('/api/gemini-plans', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createPlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid plan payload', details: parsed.error.flatten() });
    return;
  }

  const now = new Date().toISOString();
  const id = generateId('plan');
  db.prepare(
    `INSERT INTO gemini_plans (id, owner_id, title, plan_date, plan_time, category, content, checklist_json, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerId,
    parsed.data.title.trim(),
    parsed.data.planDate,
    parsed.data.planTime,
    parsed.data.category,
    parsed.data.content,
    JSON.stringify(parsed.data.checklist),
    parsed.data.source,
    now,
    now
  );

  const row = db.prepare('SELECT * FROM gemini_plans WHERE id = ?').get<GeminiPlanRow>(id);
  res.status(201).json({ plan: mapPlanRow(row!) });
});

homeRouter.patch('/api/gemini-plans/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createPlanSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid plan update', details: parsed.error.flatten() });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM gemini_plans WHERE id = ? AND owner_id = ?')
    .get<GeminiPlanRow>(req.params.id, ownerId);
  if (!existing) {
    res.status(404).json({ error: 'Gemini plan not found' });
    return;
  }

  const d = parsed.data;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE gemini_plans SET title = ?, plan_date = ?, plan_time = ?, category = ?, content = ?, checklist_json = ?, source = ?, updated_at = ?
     WHERE id = ? AND owner_id = ?`
  ).run(
    d.title !== undefined ? d.title.trim() : existing.title,
    d.planDate ?? existing.plan_date,
    d.planTime ?? existing.plan_time,
    d.category ?? existing.category,
    d.content ?? existing.content,
    d.checklist !== undefined ? JSON.stringify(d.checklist) : existing.checklist_json,
    d.source ?? existing.source,
    now,
    existing.id,
    ownerId
  );

  const updated = db.prepare('SELECT * FROM gemini_plans WHERE id = ?').get<GeminiPlanRow>(existing.id);
  res.json({ plan: mapPlanRow(updated!) });
});

homeRouter.delete('/api/gemini-plans/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const result = db
    .prepare('DELETE FROM gemini_plans WHERE id = ? AND owner_id = ?')
    .run(req.params.id, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Gemini plan not found' });
    return;
  }
  res.json({ ok: true });
});

// --- Video Metadata Saves ---
interface VideoSaveRow {
  id: string;
  owner_id: string;
  title: string;
  source: string;
  gimico_media_id: string | null;
  timestamps: string;
  pacing_notes: string;
  color_notes: string;
  sfx_notes: string;
  tags_json: string;
  created_at: string;
  updated_at: string;
}

export function mapVideoSaveRow(row: VideoSaveRow): VideoMetadataSave {
  let tags: string[] = [];
  try {
    tags = JSON.parse(row.tags_json) as string[];
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    source: row.source,
    gimicoMediaId: row.gimico_media_id,
    timestamps: row.timestamps,
    pacingNotes: row.pacing_notes,
    colorNotes: row.color_notes,
    sfxNotes: row.sfx_notes,
    tags,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

homeRouter.get('/api/video-saves', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const rows = db
    .prepare('SELECT * FROM video_saves WHERE owner_id = ? ORDER BY updated_at DESC')
    .all<VideoSaveRow>(ownerId);
  res.json({ videoSaves: rows.map(mapVideoSaveRow) });
});

const createVideoSaveSchema = z.object({
  title: z.string().min(1).max(200),
  source: z.string().default('YouTube'),
  gimicoMediaId: z.string().nullable().optional(),
  timestamps: z.string().default(''),
  pacingNotes: z.string().default(''),
  colorNotes: z.string().default(''),
  sfxNotes: z.string().default(''),
  tags: z.array(z.string()).default([]),
});

homeRouter.post('/api/video-saves', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createVideoSaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid video metadata payload', details: parsed.error.flatten() });
    return;
  }

  const now = new Date().toISOString();
  const id = generateId('vid');
  db.prepare(
    `INSERT INTO video_saves (id, owner_id, title, source, gimico_media_id, timestamps, pacing_notes, color_notes, sfx_notes, tags_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerId,
    parsed.data.title.trim(),
    parsed.data.source,
    parsed.data.gimicoMediaId ?? null,
    parsed.data.timestamps,
    parsed.data.pacingNotes,
    parsed.data.colorNotes,
    parsed.data.sfxNotes,
    JSON.stringify(parsed.data.tags),
    now,
    now
  );

  const row = db.prepare('SELECT * FROM video_saves WHERE id = ?').get<VideoSaveRow>(id);
  res.status(201).json({ videoSave: mapVideoSaveRow(row!) });
});

homeRouter.patch('/api/video-saves/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createVideoSaveSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid video save update', details: parsed.error.flatten() });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM video_saves WHERE id = ? AND owner_id = ?')
    .get<VideoSaveRow>(req.params.id, ownerId);
  if (!existing) {
    res.status(404).json({ error: 'Video save not found' });
    return;
  }

  const d = parsed.data;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE video_saves SET title = ?, source = ?, gimico_media_id = ?, timestamps = ?, pacing_notes = ?, color_notes = ?, sfx_notes = ?, tags_json = ?, updated_at = ?
     WHERE id = ? AND owner_id = ?`
  ).run(
    d.title !== undefined ? d.title.trim() : existing.title,
    d.source ?? existing.source,
    d.gimicoMediaId !== undefined ? d.gimicoMediaId : existing.gimico_media_id,
    d.timestamps ?? existing.timestamps,
    d.pacingNotes ?? existing.pacing_notes,
    d.colorNotes ?? existing.color_notes,
    d.sfxNotes ?? existing.sfx_notes,
    d.tags !== undefined ? JSON.stringify(d.tags) : existing.tags_json,
    now,
    existing.id,
    ownerId
  );

  const updated = db.prepare('SELECT * FROM video_saves WHERE id = ?').get<VideoSaveRow>(existing.id);
  res.json({ videoSave: mapVideoSaveRow(updated!) });
});

homeRouter.delete('/api/video-saves/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const result = db
    .prepare('DELETE FROM video_saves WHERE id = ? AND owner_id = ?')
    .run(req.params.id, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Video save not found' });
    return;
  }
  res.json({ ok: true });
});

// --- Pending Approvals ---
homeRouter.get('/api/approvals', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const rows = db
    .prepare(
      `SELECT * FROM pending_approvals WHERE owner_id = ?
       ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC`
    )
    .all<Parameters<typeof mapApprovalRow>[0]>(ownerId);
  res.json({ approvals: rows.map(mapApprovalRow) });
});

const resolveApprovalSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
});

homeRouter.post('/api/approvals/:id/resolve', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = resolveApprovalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid approval decision' });
    return;
  }

  try {
    const result = resolveApprovalAction(ownerId, req.params.id, parsed.data.decision);
    res.json(result);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Approval not found' });
  }
});
