import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import webpush from 'web-push';
import { config, vapidPath } from '../config';
import { db } from '../db/sqlite';
import {
  NotificationCategory,
  NotificationItem,
  NotificationSound,
  RepeatRule,
} from '../types';
import { generateId } from '../utils/crypto';

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

let cachedVapidKeys: VapidKeys | null = null;
let vapidConfigured = false;

export function ensureVapidKeys(): VapidKeys {
  if (cachedVapidKeys) return cachedVapidKeys;

  if (config.vapidPublicKey && config.vapidPrivateKey) {
    cachedVapidKeys = {
      publicKey: config.vapidPublicKey,
      privateKey: config.vapidPrivateKey,
    };
  } else if (fs.existsSync(vapidPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(vapidPath, 'utf8')) as VapidKeys;
      if (parsed.publicKey && parsed.privateKey) {
        cachedVapidKeys = parsed;
      }
    } catch {
      // Regenerate below
    }
  }

  if (!cachedVapidKeys) {
    const generated = webpush.generateVAPIDKeys();
    cachedVapidKeys = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
    };
    fs.mkdirSync(path.dirname(vapidPath), { recursive: true });
    fs.writeFileSync(vapidPath, JSON.stringify(cachedVapidKeys, null, 2), 'utf8');
  }

  if (!vapidConfigured) {
    webpush.setVapidDetails(
      config.vapidSubject,
      cachedVapidKeys.publicKey,
      cachedVapidKeys.privateKey
    );
    vapidConfigured = true;
  }

  return cachedVapidKeys;
}

export function getVapidPublicKey(): string {
  return ensureVapidKeys().publicKey;
}

interface NotificationRow {
  id: string;
  owner_id: string;
  category: string;
  sound: string;
  title: string;
  message: string;
  deep_link: string;
  read: number;
  scheduled_for: string | null;
  repeat_rule: string | null;
  delivered: number;
  created_at: string;
}

export function mapNotificationRow(row: NotificationRow): NotificationItem {
  return {
    id: row.id,
    ownerId: row.owner_id,
    category: row.category as NotificationCategory,
    sound: row.sound as NotificationSound,
    title: row.title,
    message: row.message,
    deepLink: row.deep_link,
    read: row.read === 1,
    scheduledFor: row.scheduled_for,
    repeatRule: (row.repeat_rule as RepeatRule | null) ?? null,
    delivered: row.delivered === 1,
    createdAt: row.created_at,
  };
}

// SSE Clients Registry keyed by ownerId
const sseClients = new Map<string, Set<Response>>();

export function addSseClient(ownerId: string, res: Response): () => void {
  let set = sseClients.get(ownerId);
  if (!set) {
    set = new Set();
    sseClients.set(ownerId, set);
  }
  set.add(res);
  return () => {
    const current = sseClients.get(ownerId);
    if (current) {
      current.delete(res);
      if (current.size === 0) {
        sseClients.delete(ownerId);
      }
    }
  };
}

export function emitSseNotification(ownerId: string, item: NotificationItem): void {
  const clients = sseClients.get(ownerId);
  if (!clients || clients.size === 0) return;
  const payload = `event: notification\ndata: ${JSON.stringify(item)}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

interface PushSubRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export async function sendWebPushToOwner(
  ownerId: string,
  item: NotificationItem
): Promise<number> {
  const userRow = db
    .prepare('SELECT notifications_enabled FROM users WHERE id = ?')
    .get<{ notifications_enabled: number }>(ownerId);
  if (userRow && userRow.notifications_enabled === 0) {
    return 0;
  }

  ensureVapidKeys();
  const subs = db
    .prepare('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE owner_id = ?')
    .all<PushSubRow>(ownerId);

  if (subs.length === 0) return 0;

  const pushPayload = JSON.stringify({
    id: item.id,
    title: item.title,
    body: item.message,
    category: item.category,
    sound: item.sound,
    deepLink: item.deepLink,
  });

  let sent = 0;
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          pushPayload
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
        }
      }
    })
  );

  return sent;
}

export interface CreateNotificationInput {
  ownerId: string;
  category: NotificationCategory;
  sound: NotificationSound;
  title: string;
  message: string;
  deepLink: string;
  scheduledFor?: string | null;
  repeatRule?: RepeatRule | null;
}

export async function createAndEmitNotification(
  input: CreateNotificationInput
): Promise<NotificationItem> {
  const now = new Date();
  const nowIso = now.toISOString();
  const id = generateId('notif');

  const isImmediate =
    !input.scheduledFor || new Date(input.scheduledFor).getTime() <= now.getTime();

  db.prepare(
    `INSERT INTO notifications (id, owner_id, category, sound, title, message, deep_link, read, scheduled_for, repeat_rule, delivered, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
  ).run(
    id,
    input.ownerId,
    input.category,
    input.sound,
    input.title,
    input.message,
    input.deepLink,
    input.scheduledFor ?? null,
    input.repeatRule ?? null,
    isImmediate ? 1 : 0,
    nowIso
  );

  const row = db.prepare('SELECT * FROM notifications WHERE id = ?').get<NotificationRow>(id);
  const item = mapNotificationRow(row!);

  if (isImmediate) {
    emitSseNotification(input.ownerId, item);
    await sendWebPushToOwner(input.ownerId, item);
  }

  return item;
}

function getLocalDateAndHHMM(date: Date): { dateStr: string; hhmm: string } {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return { dateStr: `${y}-${m}-${d}`, hhmm: `${hh}:${mm}` };
}

function nextScheduleTimestamp(currentIso: string, rule: RepeatRule): string | null {
  const base = new Date(currentIso);
  if (Number.isNaN(base.getTime())) return null;
  if (rule === 'daily') {
    base.setDate(base.getDate() + 1);
    return base.toISOString();
  }
  if (rule === 'weekdays') {
    do {
      base.setDate(base.getDate() + 1);
    } while (base.getDay() === 0 || base.getDay() === 6);
    return base.toISOString();
  }
  if (rule === 'weekly') {
    base.setDate(base.getDate() + 7);
    return base.toISOString();
  }
  return null;
}

let schedulerInterval: NodeJS.Timeout | null = null;
const dailyReminderSentMap = new Map<string, string>(); // ownerId -> YYYY-MM-DD

export function startReminderScheduler(): void {
  if (schedulerInterval) return;

  ensureVapidKeys();

  const tick = async () => {
    const now = new Date();
    const nowIso = now.toISOString();
    const { dateStr, hhmm } = getLocalDateAndHHMM(now);

    try {
      // 1. Due scheduled custom notifications
      const dueScheduled = db
        .prepare(
          `SELECT * FROM notifications
           WHERE delivered = 0 AND scheduled_for IS NOT NULL AND scheduled_for <= ?`
        )
        .all<NotificationRow>(nowIso);

      for (const row of dueScheduled) {
        db.prepare('UPDATE notifications SET delivered = 1 WHERE id = ?').run(row.id);
        const item = mapNotificationRow({ ...row, delivered: 1 });
        emitSseNotification(row.owner_id, item);
        await sendWebPushToOwner(row.owner_id, item);

        if (row.repeat_rule && row.repeat_rule !== 'none' && row.scheduled_for) {
          const nextIso = nextScheduleTimestamp(row.scheduled_for, row.repeat_rule as RepeatRule);
          if (nextIso) {
            db.prepare(
              `INSERT INTO notifications (id, owner_id, category, sound, title, message, deep_link, read, scheduled_for, repeat_rule, delivered, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?)`
            ).run(
              generateId('notif'),
              row.owner_id,
              row.category,
              row.sound,
              row.title,
              row.message,
              row.deep_link,
              nextIso,
              row.repeat_rule,
              nowIso
            );
          }
        }
      }

      // 2. Due task reminders
      const dueTasks = db
        .prepare(
          `SELECT id, owner_id, title, due_date, reminder_time, last_reminded_date
           FROM tasks
           WHERE completed = 0
             AND reminder_time IS NOT NULL
             AND reminder_time != ''
             AND reminder_time <= ?
             AND (due_date IS NULL OR due_date = '' OR due_date <= ?)
             AND (last_reminded_date IS NULL OR last_reminded_date != ?)`
        )
        .all<{
          id: string;
          owner_id: string;
          title: string;
          due_date: string | null;
          reminder_time: string;
          last_reminded_date: string | null;
        }>(hhmm, dateStr, dateStr);

      for (const task of dueTasks) {
        db.prepare('UPDATE tasks SET last_reminded_date = ? WHERE id = ?').run(dateStr, task.id);
        await createAndEmitNotification({
          ownerId: task.owner_id,
          category: 'tasks',
          sound: 'task-chime',
          title: `Task Reminder: ${task.title}`,
          message: `Scheduled for ${task.reminder_time}. Tap to view in Tasks.`,
          deepLink: `/tasks?id=${encodeURIComponent(task.id)}`,
        });
      }

      // 3. Daily Reflection reminder (default 21:00) + Duolingo-style missed-days escalation
      const users = db
        .prepare(
          'SELECT id, daily_reminder_time, notifications_enabled FROM users WHERE notifications_enabled = 1'
        )
        .all<{ id: string; daily_reminder_time: string; notifications_enabled: number }>();

      for (const u of users) {
        const reminderTime = u.daily_reminder_time || '21:00';
        if (hhmm === reminderTime && dailyReminderSentMap.get(u.id) !== dateStr) {
          dailyReminderSentMap.set(u.id, dateStr);
          const alreadyLogged = db
            .prepare('SELECT id FROM daily_entries WHERE owner_id = ? AND entry_date = ? LIMIT 1')
            .get<{ id: string }>(u.id, dateStr);
          if (!alreadyLogged) {
            const latestRow = db
              .prepare('SELECT entry_date FROM daily_entries WHERE owner_id = ? ORDER BY entry_date DESC LIMIT 1')
              .get<{ entry_date: string }>(u.id);

            let daysMissed = 0;
            if (latestRow?.entry_date) {
              const diffMs = new Date(`${dateStr}T00:00:00`).getTime() - new Date(`${latestRow.entry_date}T00:00:00`).getTime();
              daysMissed = Math.max(0, Math.floor(diffMs / 86_400_000));
            }

            let title = '🌙 9:00 PM Daily Check-In';
            let message = 'Before sleep: pick your mood, log a quick note, and keep your streak alive.';
            if (daysMissed >= 10) {
              title = `🔥 ${daysMissed} Days Missed — Daily Check-In!`;
              message = `You haven't logged a Daily entry in ${daysMissed} days. Pick a mood & write 1 quick line now!`;
            } else if (daysMissed >= 3) {
              title = `⏰ ${daysMissed} Days Without a Daily Entry`;
              message = 'Don’t lose your momentum — tap to choose your mood and log today before sleep.';
            }

            await createAndEmitNotification({
              ownerId: u.id,
              category: 'daily',
              sound: 'daily-bell',
              title,
              message,
              deepLink: '/daily',
            });
          }
        }
      }
    } catch (err) {
      console.error('[scheduler] tick error:', err);
    }
  };

  schedulerInterval = setInterval(() => {
    void tick();
  }, 30_000);
}
