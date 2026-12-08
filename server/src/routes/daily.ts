import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/sqlite';
import type { AuthenticatedRequest } from '../middleware/auth';
import { resolveGeminiApiKey } from '../services/secrets';
import { DailyActivity, DailyEntry, DailyStats, MoodLevel } from '../types';
import { generateId } from '../utils/crypto';

export const dailyRouter = Router();

interface DailyActivityRow {
  id: string;
  owner_id: string;
  name: string;
  icon: string;
  category: string;
  is_default: number;
}

interface DailyEntryRow {
  id: string;
  owner_id: string;
  entry_date: string;
  entry_time: string;
  mood: number;
  activities_json: string;
  sleep_hours: number;
  primary_goal: string;
  note: string;
  created_at: string;
  updated_at: string;
}

export function mapActivityRow(row: DailyActivityRow): DailyActivity {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    icon: row.icon,
    category: row.category,
    isDefault: row.is_default === 1,
  };
}

export function mapDailyEntryRow(row: DailyEntryRow): DailyEntry {
  let activities: string[] = [];
  try {
    activities = JSON.parse(row.activities_json) as string[];
  } catch {
    activities = [];
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    entryDate: row.entry_date,
    entryTime: row.entry_time,
    mood: Math.min(5, Math.max(1, row.mood)) as MoodLevel,
    activities,
    sleepHours: row.sleep_hours,
    primaryGoal: row.primary_goal,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeDailyStats(allEntries: DailyEntry[]): DailyStats {
  const uniqueDates = Array.from(new Set(allEntries.map((e) => e.entryDate))).sort();
  const dateSet = new Set(uniqueDates);

  // Current streak: consecutive days ending today (or yesterday if today isn't logged yet)
  let currentStreak = 0;
  const cursor = new Date();
  const todayStr = toDateStr(cursor);
  if (!dateSet.has(todayStr)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dateSet.has(toDateStr(cursor))) {
    currentStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Longest streak
  let longestStreak = 0;
  let running = 0;
  let prevTime: number | null = null;
  for (const ds of uniqueDates) {
    const [y, m, d] = ds.split('-').map(Number);
    const t = Date.UTC(y, m - 1, d);
    if (prevTime !== null && t - prevTime === 86_400_000) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > longestStreak) longestStreak = running;
    prevTime = t;
  }

  const moodCounts: Record<MoodLevel, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };

  const actStats = new Map<string, { count: number; moodSum: number }>();

  for (const entry of allEntries) {
    moodCounts[entry.mood] = (moodCounts[entry.mood] || 0) + 1;
    for (const act of entry.activities) {
      const prev = actStats.get(act) || { count: 0, moodSum: 0 };
      prev.count += 1;
      prev.moodSum += entry.mood;
      actStats.set(act, prev);
    }
  }

  const topActivities = Array.from(actStats.entries())
    .map(([name, val]) => ({
      name,
      count: val.count,
      avgMood: Number((val.moodSum / val.count).toFixed(2)),
    }))
    .sort((a, b) => b.count - a.count || b.avgMood - a.avgMood)
    .slice(0, 8);

  return {
    currentStreak,
    longestStreak,
    totalEntries: allEntries.length,
    moodCounts,
    topActivities,
  };
}

dailyRouter.get('/api/daily', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const month = typeof req.query.month === 'string' ? req.query.month.trim() : '';

  const allRows = db
    .prepare('SELECT * FROM daily_entries WHERE owner_id = ? ORDER BY entry_date DESC, entry_time DESC')
    .all<DailyEntryRow>(ownerId);
  const allEntries = allRows.map(mapDailyEntryRow);

  const entries = month
    ? allEntries.filter((e) => e.entryDate.startsWith(month))
    : allEntries;

  const activityRows = db
    .prepare('SELECT * FROM daily_activities WHERE owner_id = ? ORDER BY is_default DESC, name ASC')
    .all<DailyActivityRow>(ownerId);

  const stats = computeDailyStats(allEntries);

  res.json({
    entries,
    activities: activityRows.map(mapActivityRow),
    stats,
  });
});

const createDailySchema = z.object({
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  entryTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  mood: z.number().int().min(1).max(5),
  activities: z.array(z.string()).default([]),
  sleepHours: z.number().min(0).max(24).default(7.5),
  primaryGoal: z.string().max(300).default(''),
  note: z.string().max(4000).default(''),
});

dailyRouter.post('/api/daily', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createDailySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid daily entry payload', details: parsed.error.flatten() });
    return;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const id = generateId('daily');

  db.prepare(
    `INSERT INTO daily_entries (id, owner_id, entry_date, entry_time, mood, activities_json, sleep_hours, primary_goal, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerId,
    parsed.data.entryDate,
    parsed.data.entryTime || hhmm,
    parsed.data.mood,
    JSON.stringify(parsed.data.activities),
    parsed.data.sleepHours,
    parsed.data.primaryGoal,
    parsed.data.note,
    nowIso,
    nowIso
  );

  const row = db.prepare('SELECT * FROM daily_entries WHERE id = ?').get<DailyEntryRow>(id);
  res.status(201).json({ entry: mapDailyEntryRow(row!) });
});

const updateDailySchema = createDailySchema.partial();

dailyRouter.patch('/api/daily/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = updateDailySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid daily entry update', details: parsed.error.flatten() });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM daily_entries WHERE id = ? AND owner_id = ?')
    .get<DailyEntryRow>(req.params.id, ownerId);
  if (!existing) {
    res.status(404).json({ error: 'Daily entry not found' });
    return;
  }

  const data = parsed.data;
  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE daily_entries
     SET entry_date = ?, entry_time = ?, mood = ?, activities_json = ?, sleep_hours = ?, primary_goal = ?, note = ?, updated_at = ?
     WHERE id = ? AND owner_id = ?`
  ).run(
    data.entryDate ?? existing.entry_date,
    data.entryTime ?? existing.entry_time,
    data.mood ?? existing.mood,
    data.activities !== undefined ? JSON.stringify(data.activities) : existing.activities_json,
    data.sleepHours ?? existing.sleep_hours,
    data.primaryGoal ?? existing.primary_goal,
    data.note ?? existing.note,
    nowIso,
    existing.id,
    ownerId
  );

  const updated = db.prepare('SELECT * FROM daily_entries WHERE id = ?').get<DailyEntryRow>(existing.id);
  res.json({ entry: mapDailyEntryRow(updated!) });
});

dailyRouter.delete('/api/daily/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const result = db
    .prepare('DELETE FROM daily_entries WHERE id = ? AND owner_id = ?')
    .run(req.params.id, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Daily entry not found' });
    return;
  }
  res.json({ ok: true });
});

const createActivitySchema = z.object({
  name: z.string().min(1).max(60),
  icon: z.string().min(1).max(40).default('star'),
  category: z.string().min(1).max(40).default('Custom'),
});

dailyRouter.post('/api/daily/activities', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = createActivitySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid activity payload', details: parsed.error.flatten() });
    return;
  }

  const id = generateId('act');
  db.prepare(
    `INSERT INTO daily_activities (id, owner_id, name, icon, category, is_default)
     VALUES (?, ?, ?, ?, ?, 0)`
  ).run(id, ownerId, parsed.data.name.trim(), parsed.data.icon, parsed.data.category);

  const row = db.prepare('SELECT * FROM daily_activities WHERE id = ?').get<DailyActivityRow>(id);
  res.status(201).json({ activity: mapActivityRow(row!) });
});

dailyRouter.delete('/api/daily/activities/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const result = db
    .prepare('DELETE FROM daily_activities WHERE id = ? AND owner_id = ?')
    .run(req.params.id, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Activity not found' });
    return;
  }
  res.json({ ok: true });
});

const aiPromptSchema = z.object({
  mood: z.number().int().min(1).max(5).optional(),
  activities: z.array(z.string()).optional(),
  sleepHours: z.number().optional(),
  primaryGoal: z.string().optional(),
});

dailyRouter.post('/api/daily/ai-prompt', async (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = aiPromptSchema.safeParse(req.body ?? {});
  const mood = parsed.success ? parsed.data.mood ?? 4 : 4;
  const activities = parsed.success ? parsed.data.activities ?? [] : [];
  const sleepHours = parsed.success ? parsed.data.sleepHours ?? 7.5 : 7.5;

  const apiKey = resolveGeminiApiKey(ownerId);
  if (apiKey) {
    try {
      const promptText = `Give one short, grounded 1-2 sentence daily reflection question for someone whose mood today is ${mood}/5, slept ${sleepHours} hours, and did activities: ${activities.join(', ') || 'general work/study'}. Keep it tactile, practical, and encouraging.`;
      const apiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: promptText }] }],
          }),
        }
      );
      if (apiRes.ok) {
        const data = (await apiRes.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) {
          res.json({ prompt: text });
          return;
        }
      }
    } catch {
      // Fall back cleanly to contextual local prompt
    }
  }

  let fallback = 'What single habit or win moved your momentum forward today, and what is your clearest #1 focus for tomorrow?';
  if (mood <= 2) {
    fallback = `Energy felt heavier today (${mood}/5, ${sleepHours}h sleep). What drained you most, and what is one small 15-minute reset tonight?`;
  } else if (activities.includes('Archery Practice')) {
    fallback = 'How steady did your shot cycle and anchor feel today, and what mental cue do you want to carry into the next session?';
  } else if (activities.includes('Video Editing') || activities.includes('Motion Graphics')) {
    fallback = 'Which creative cut or motion detail clicked fastest today, and what would make tomorrow’s timeline effortless?';
  } else if (activities.includes('CA Study') || activities.includes('B.Com Study')) {
    fallback = 'Which concept did you lock down during study today, and what single topic deserves first priority tomorrow morning?';
  }

  res.json({ prompt: fallback });
});
