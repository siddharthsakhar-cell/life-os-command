import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/sqlite';
import type { AuthenticatedRequest } from '../middleware/auth';
import {
  addSseClient,
  createAndEmitNotification,
  getVapidPublicKey,
  mapNotificationRow,
} from '../services/notifications';
import { generateId } from '../utils/crypto';

export const notificationsRouter = Router();

notificationsRouter.get('/api/notifications', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const rows = db
    .prepare('SELECT * FROM notifications WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100')
    .all<Parameters<typeof mapNotificationRow>[0]>(ownerId);
  const notifications = rows.map(mapNotificationRow);
  const unreadCount = notifications.filter((n) => !n.read && n.delivered).length;
  res.json({ notifications, unreadCount });
});

const createCustomNotificationSchema = z.object({
  title: z.string().min(1).max(160),
  message: z.string().min(1).max(600),
  category: z.enum(['tasks', 'daily', 'orders', 'gemini', 'custom']).default('custom'),
  sound: z.enum(['task-chime', 'daily-bell', 'order-alert', 'gemini-ping']).default('gemini-ping'),
  deepLink: z.string().default('/notifications'),
  scheduledFor: z.string().nullable().optional(),
  repeatRule: z.enum(['none', 'daily', 'weekdays', 'weekly', 'custom']).nullable().optional(),
});

notificationsRouter.post('/api/notifications/custom', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const parsed = createCustomNotificationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid notification payload', details: parsed.error.flatten() });
      return;
    }

    const item = await createAndEmitNotification({
      ownerId,
      category: parsed.data.category,
      sound: parsed.data.sound,
      title: parsed.data.title.trim(),
      message: parsed.data.message.trim(),
      deepLink: parsed.data.deepLink,
      scheduledFor: parsed.data.scheduledFor ?? null,
      repeatRule: parsed.data.repeatRule ?? null,
    });

    res.status(201).json({ notification: item });
  } catch (err) {
    console.error('[notifications/custom] error:', err);
    res.status(500).json({ error: 'Failed to create notification' });
  }
});

notificationsRouter.patch('/api/notifications/:id/read', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const result = db
    .prepare('UPDATE notifications SET read = 1 WHERE id = ? AND owner_id = ?')
    .run(req.params.id, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }
  res.json({ ok: true });
});

notificationsRouter.post('/api/notifications/read-all', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  db.prepare('UPDATE notifications SET read = 1 WHERE owner_id = ?').run(ownerId);
  res.json({ ok: true });
});

notificationsRouter.delete('/api/notifications/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const result = db
    .prepare('DELETE FROM notifications WHERE id = ? AND owner_id = ?')
    .run(req.params.id, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }
  res.json({ ok: true });
});

notificationsRouter.get('/api/notifications/stream', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ownerId })}\n\n`);

  const removeClient = addSseClient(ownerId, res);
  const heartbeat = setInterval(() => {
    try {
      res.write(': keep-alive\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    removeClient();
  });
});

notificationsRouter.get('/api/push/vapid-key', (_req, res) => {
  res.json({ publicKey: getVapidPublicKey() });
});

const subscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

notificationsRouter.post('/api/push/subscribe', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = subscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid push subscription', details: parsed.error.flatten() });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO push_subscriptions (id, owner_id, endpoint, p256dh, auth, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(owner_id, endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`
  ).run(
    generateId('sub'),
    ownerId,
    parsed.data.endpoint,
    parsed.data.keys.p256dh,
    parsed.data.keys.auth,
    now
  );

  res.status(201).json({ ok: true });
});

const testPushSchema = z.object({
  sound: z.enum(['task-chime', 'daily-bell', 'order-alert', 'gemini-ping']).default('order-alert'),
  title: z.string().optional(),
  message: z.string().optional(),
});

notificationsRouter.post('/api/push/test', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const parsed = testPushSchema.safeParse(req.body ?? {});
    const sound = parsed.success ? parsed.data.sound : 'order-alert';

    const categoryMap = {
      'task-chime': 'tasks',
      'daily-bell': 'daily',
      'order-alert': 'orders',
      'gemini-ping': 'gemini',
    } as const;

    const deepLinkMap = {
      'task-chime': '/tasks',
      'daily-bell': '/daily',
      'order-alert': '/orders?tab=video',
      'gemini-ping': '/home/approvals',
    } as const;

    const item = await createAndEmitNotification({
      ownerId,
      category: categoryMap[sound],
      sound,
      title: parsed.success && parsed.data.title ? parsed.data.title : `Test Alert (${sound})`,
      message:
        parsed.success && parsed.data.message
          ? parsed.data.message
          : 'Web Push & SSE sound routing verified on Personal Command OS.',
      deepLink: deepLinkMap[sound],
    });

    res.json({ ok: true, notification: item });
  } catch (err) {
    console.error('[push/test] error:', err);
    res.status(500).json({ error: 'Test push failed' });
  }
});
