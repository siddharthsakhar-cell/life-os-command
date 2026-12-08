import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/sqlite';
import type { AuthenticatedRequest } from '../middleware/auth';
import { NoteItem, NoteSource } from '../types';
import { generateId } from '../utils/crypto';

export const notesRouter = Router();

interface NoteRow {
  id: string;
  owner_id: string;
  title: string;
  content: string;
  tags_json: string;
  color_tag: string;
  pinned: number;
  archived: number;
  source: string;
  created_at: string;
  updated_at: string;
}

export function mapNoteRow(row: NoteRow): NoteItem {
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
    content: row.content,
    tags,
    colorTag: row.color_tag,
    pinned: row.pinned === 1,
    archived: row.archived === 1,
    source: (row.source === 'gemini' ? 'gemini' : 'manual') as NoteSource,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

notesRouter.get('/api/notes', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const archivedParam = req.query.archived;
  const showArchived = archivedParam === 'true' || archivedParam === '1';

  const rows = db
    .prepare(
      'SELECT * FROM notes WHERE owner_id = ? AND archived = ? ORDER BY pinned DESC, updated_at DESC'
    )
    .all<NoteRow>(ownerId, showArchived ? 1 : 0);

  let notes = rows.map(mapNoteRow);
  if (q) {
    notes = notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
    );
  }

  res.json({ notes });
});

const createNoteSchema = z.object({
  title: z.string().min(1).max(200),
  content: z.string().default(''),
  tags: z.array(z.string()).default([]),
  colorTag: z.string().default('#A8C7FA'),
  pinned: z.boolean().default(false),
  archived: z.boolean().default(false),
  source: z.enum(['manual', 'gemini']).default('manual'),
});

notesRouter.post('/api/notes', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid note payload', details: parsed.error.flatten() });
    return;
  }

  const now = new Date().toISOString();
  const id = generateId('note');
  db.prepare(
    `INSERT INTO notes (id, owner_id, title, content, tags_json, color_tag, pinned, archived, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerId,
    parsed.data.title.trim(),
    parsed.data.content,
    JSON.stringify(parsed.data.tags),
    parsed.data.colorTag,
    parsed.data.pinned ? 1 : 0,
    parsed.data.archived ? 1 : 0,
    parsed.data.source,
    now,
    now
  );

  const row = db.prepare('SELECT * FROM notes WHERE id = ?').get<NoteRow>(id);
  res.status(201).json({ note: mapNoteRow(row!) });
});

const updateNoteSchema = createNoteSchema.partial();

notesRouter.patch('/api/notes/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = updateNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid note update', details: parsed.error.flatten() });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM notes WHERE id = ? AND owner_id = ?')
    .get<NoteRow>(req.params.id, ownerId);
  if (!existing) {
    res.status(404).json({ error: 'Note not found' });
    return;
  }

  const d = parsed.data;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE notes
     SET title = ?, content = ?, tags_json = ?, color_tag = ?, pinned = ?, archived = ?, source = ?, updated_at = ?
     WHERE id = ? AND owner_id = ?`
  ).run(
    d.title !== undefined ? d.title.trim() : existing.title,
    d.content ?? existing.content,
    d.tags !== undefined ? JSON.stringify(d.tags) : existing.tags_json,
    d.colorTag ?? existing.color_tag,
    d.pinned !== undefined ? (d.pinned ? 1 : 0) : existing.pinned,
    d.archived !== undefined ? (d.archived ? 1 : 0) : existing.archived,
    d.source ?? existing.source,
    now,
    existing.id,
    ownerId
  );

  const row = db.prepare('SELECT * FROM notes WHERE id = ?').get<NoteRow>(existing.id);
  res.json({ note: mapNoteRow(row!) });
});

notesRouter.delete('/api/notes/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const result = db
    .prepare('DELETE FROM notes WHERE id = ? AND owner_id = ?')
    .run(req.params.id, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Note not found' });
    return;
  }
  res.json({ ok: true });
});
