import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/sqlite';
import type { AuthenticatedRequest } from '../middleware/auth';
import { scanGmailForOrders } from '../services/google';
import {
  createOrderRecord,
  mapOrderRow,
  parseOrderEmailContent,
} from '../services/orders';
import { resolveWebhookSecret } from '../services/secrets';

export const ordersRouter = Router();

ordersRouter.get('/api/orders', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const category =
    req.query.category === 'video' || req.query.category === 'web'
      ? req.query.category
      : null;

  const rows = category
    ? db
        .prepare(
          'SELECT * FROM orders WHERE owner_id = ? AND category = ? ORDER BY created_at DESC'
        )
        .all<Parameters<typeof mapOrderRow>[0]>(ownerId, category)
    : db
        .prepare('SELECT * FROM orders WHERE owner_id = ? ORDER BY created_at DESC')
        .all<Parameters<typeof mapOrderRow>[0]>(ownerId);

  res.json({ orders: rows.map(mapOrderRow) });
});

const createOrderSchema = z.object({
  category: z.enum(['video', 'web']),
  source: z.enum(['website', 'fiverr', 'osdire', 'manual']).default('manual'),
  clientName: z.string().min(1).max(160),
  businessName: z.string().nullable().optional(),
  contact: z.string().default(''),
  title: z.string().min(1).max(240),
  packageOrSiteType: z.string().default(''),
  details: z.string().default(''),
  rawFootageLink: z.string().nullable().optional(),
  deadline: z.string().nullable().optional(),
  price: z.string().default(''),
  status: z.enum(['new', 'in_progress', 'review', 'delivered']).default('new'),
  externalRef: z.string().nullable().optional(),
});

ordersRouter.post('/api/orders', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid order payload', details: parsed.error.flatten() });
      return;
    }

    const result = await createOrderRecord({
      ownerId,
      ...parsed.data,
      notify: true,
    });
    res.status(result.created ? 201 : 200).json({ order: result.order });
  } catch (err) {
    console.error('[orders/create] error:', err);
    res.status(500).json({ error: 'Failed to create order' });
  }
});

const updateOrderSchema = createOrderSchema.partial();

ordersRouter.patch('/api/orders/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = updateOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid order update', details: parsed.error.flatten() });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM orders WHERE id = ? AND owner_id = ?')
    .get<Parameters<typeof mapOrderRow>[0]>(req.params.id, ownerId);

  if (!existing) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  const d = parsed.data;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE orders SET
      category = ?, source = ?, client_name = ?, business_name = ?, contact = ?,
      title = ?, package_or_site_type = ?, details = ?, raw_footage_link = ?,
      deadline = ?, price = ?, status = ?, external_ref = ?, updated_at = ?
     WHERE id = ? AND owner_id = ?`
  ).run(
    d.category ?? existing.category,
    d.source ?? existing.source,
    d.clientName ?? existing.client_name,
    d.businessName !== undefined ? d.businessName : existing.business_name,
    d.contact ?? existing.contact,
    d.title ?? existing.title,
    d.packageOrSiteType ?? existing.package_or_site_type,
    d.details ?? existing.details,
    d.rawFootageLink !== undefined ? d.rawFootageLink : existing.raw_footage_link,
    d.deadline !== undefined ? d.deadline : existing.deadline,
    d.price ?? existing.price,
    d.status ?? existing.status,
    d.externalRef !== undefined ? d.externalRef : existing.external_ref,
    now,
    existing.id,
    ownerId
  );

  const updated = db
    .prepare('SELECT * FROM orders WHERE id = ?')
    .get<Parameters<typeof mapOrderRow>[0]>(existing.id);
  res.json({ order: mapOrderRow(updated!) });
});

ordersRouter.delete('/api/orders/:id', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const result = db
    .prepare('DELETE FROM orders WHERE id = ? AND owner_id = ?')
    .run(req.params.id, ownerId);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  res.json({ ok: true });
});

const webhookOrderSchema = z.object({
  secret: z.string().optional(),
  testMode: z.boolean().optional(),
  orderId: z.string().optional(),
  category: z.enum(['video', 'web']).default('video'),
  source: z.enum(['website', 'fiverr', 'osdire', 'manual']).default('website'),
  clientName: z.string().min(1).default('Portfolio Client'),
  businessName: z.string().nullable().optional(),
  contact: z.string().default(''),
  title: z.string().min(1).default('New Portfolio Website Order'),
  packageOrSiteType: z.string().default('Standard Package'),
  details: z.string().default(''),
  rawFootageLink: z.string().nullable().optional(),
  deadline: z.string().nullable().optional(),
  price: z.string().default(''),
  priceLabel: z.string().optional(),
  externalRef: z.string().nullable().optional(),
});

ordersRouter.post('/api/webhooks/orders', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const parsed = webhookOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid webhook payload', details: parsed.error.flatten() });
      return;
    }

    const expectedSecret = resolveWebhookSecret(ownerId);
    const providedSecret =
      (typeof req.headers['x-webhook-secret'] === 'string'
        ? req.headers['x-webhook-secret']
        : '') || parsed.data.secret || '';

    if (!parsed.data.testMode && expectedSecret && providedSecret !== expectedSecret) {
      res.status(401).json({ error: 'Invalid webhook secret' });
      return;
    }

    const result = await createOrderRecord({
      ownerId,
      category: parsed.data.category,
      source: parsed.data.source,
      clientName: parsed.data.clientName,
      businessName: parsed.data.businessName ?? null,
      contact: parsed.data.contact,
      title: parsed.data.title,
      packageOrSiteType: parsed.data.packageOrSiteType,
      details: parsed.data.details,
      rawFootageLink: parsed.data.rawFootageLink ?? null,
      deadline: parsed.data.deadline ?? null,
      price: parsed.data.price || parsed.data.priceLabel || '',
      status: 'new',
      externalRef: parsed.data.externalRef ?? parsed.data.orderId ?? null,
      notify: true,
    });

    res.status(201).json({ ok: true, order: result.order, created: result.created });
  } catch (err) {
    console.error('[webhooks/orders] error:', err);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

const emailWebhookSchema = z.object({
  from: z.string().min(1),
  subject: z.string().min(1),
  body: z.string().default(''),
  secret: z.string().optional(),
  testMode: z.boolean().optional(),
});

ordersRouter.post('/api/webhooks/orders/email', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const parsed = emailWebhookSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid email order payload', details: parsed.error.flatten() });
      return;
    }

    const expectedSecret = resolveWebhookSecret(ownerId);
    const providedSecret =
      (typeof req.headers['x-webhook-secret'] === 'string'
        ? req.headers['x-webhook-secret']
        : '') || parsed.data.secret || '';

    if (!parsed.data.testMode && expectedSecret && providedSecret !== expectedSecret) {
      res.status(401).json({ error: 'Invalid webhook secret' });
      return;
    }

    const extracted = parseOrderEmailContent({
      from: parsed.data.from,
      subject: parsed.data.subject,
      body: parsed.data.body,
    });

    if (!extracted) {
      res.status(422).json({
        error: 'Email did not match Fiverr, Osdire, or New Order alert patterns.',
      });
      return;
    }

    const result = await createOrderRecord({
      ownerId,
      category: extracted.category,
      source: extracted.source,
      clientName: extracted.clientName,
      contact: extracted.contact,
      title: extracted.title,
      packageOrSiteType:
        extracted.source === 'fiverr'
          ? 'Fiverr Order'
          : extracted.source === 'osdire'
            ? 'Osdire Order'
            : 'Email Order',
      details: extracted.details,
      price: extracted.price,
      externalRef: extracted.externalRef,
      notify: true,
    });

    res.status(201).json({ ok: true, order: result.order, created: result.created });
  } catch (err) {
    console.error('[webhooks/orders/email] error:', err);
    res.status(500).json({ error: 'Email order parsing failed' });
  }
});

ordersRouter.post('/api/orders/scan-gmail', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const result = await scanGmailForOrders(ownerId);
    res.json(result);
  } catch (err) {
    console.error('[orders/scan-gmail] error:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gmail scan failed' });
  }
});

function extractYouTubeId(rawUrl: string): { id: string | null; isShorts: boolean } {
  const trimmed = rawUrl.trim();
  const isShorts = /youtube\.com\/shorts\//i.test(trimmed);
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /[?&]v=([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m?.[1]) return { id: m[1], isShorts };
  }
  return { id: null, isShorts };
}

ordersRouter.post('/api/studio/youtube-meta', async (req, res) => {
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!url) {
    res.status(400).json({ error: 'YouTube URL is required' });
    return;
  }

  const { id: youtubeId, isShorts } = extractYouTubeId(url);
  if (!youtubeId) {
    res.status(400).json({ error: 'Could not extract a valid 11-character YouTube video ID' });
    return;
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${youtubeId}`;
  const embedUrl = `https://www.youtube.com/embed/${youtubeId}`;
  let title = '';
  let description = '';
  let thumbnailUrl = `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
  let aspectRatio: '16:9' | '9:16' = isShorts ? '9:16' : '16:9';

  try {
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`
    );
    if (oembedRes.ok) {
      const data = (await oembedRes.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
        width?: number;
        height?: number;
      };
      if (data.title) title = data.title;
      if (data.author_name) description = `Edited for ${data.author_name}`;
      if (data.thumbnail_url) thumbnailUrl = data.thumbnail_url;
      if (data.width && data.height && data.height > data.width) {
        aspectRatio = '9:16';
      }
    }
  } catch {
    // Fallback to derived thumbnail/defaults
  }

  res.json({
    youtubeId,
    youtubeUrl: url,
    youtubeEmbedUrl: embedUrl,
    thumbnailUrl,
    title,
    description,
    aspectRatio,
  });
});
