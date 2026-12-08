import { db } from '../db/sqlite';
import { OrderCategory, OrderItem, OrderSource, OrderStatus } from '../types';
import { generateId } from '../utils/crypto';
import { createAndEmitNotification } from './notifications';

interface OrderRow {
  id: string;
  owner_id: string;
  category: string;
  source: string;
  client_name: string;
  business_name: string | null;
  contact: string;
  title: string;
  package_or_site_type: string;
  details: string;
  raw_footage_link: string | null;
  deadline: string | null;
  price: string;
  status: string;
  external_ref: string | null;
  created_at: string;
  updated_at: string;
}

export function mapOrderRow(row: OrderRow): OrderItem {
  return {
    id: row.id,
    ownerId: row.owner_id,
    category: row.category as OrderCategory,
    source: row.source as OrderSource,
    clientName: row.client_name,
    businessName: row.business_name,
    contact: row.contact,
    title: row.title,
    packageOrSiteType: row.package_or_site_type,
    details: row.details,
    rawFootageLink: row.raw_footage_link,
    deadline: row.deadline,
    price: row.price,
    status: row.status as OrderStatus,
    externalRef: row.external_ref,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateOrderInput {
  ownerId: string;
  category: OrderCategory;
  source: OrderSource;
  clientName: string;
  businessName?: string | null;
  contact?: string;
  title: string;
  packageOrSiteType?: string;
  details?: string;
  rawFootageLink?: string | null;
  deadline?: string | null;
  price?: string;
  status?: OrderStatus;
  externalRef?: string | null;
  notify?: boolean;
}

export async function createOrderRecord(
  input: CreateOrderInput
): Promise<{ order: OrderItem; created: boolean }> {
  if (input.externalRef) {
    const existing = db
      .prepare('SELECT * FROM orders WHERE owner_id = ? AND external_ref = ? LIMIT 1')
      .get<OrderRow>(input.ownerId, input.externalRef);
    if (existing) {
      return { order: mapOrderRow(existing), created: false };
    }
  }

  const now = new Date().toISOString();
  const id = generateId('ord');
  db.prepare(
    `INSERT INTO orders (
      id, owner_id, category, source, client_name, business_name, contact,
      title, package_or_site_type, details, raw_footage_link, deadline, price,
      status, external_ref, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.ownerId,
    input.category,
    input.source,
    input.clientName,
    input.businessName ?? null,
    input.contact ?? '',
    input.title,
    input.packageOrSiteType ?? '',
    input.details ?? '',
    input.rawFootageLink ?? null,
    input.deadline ?? null,
    input.price ?? '',
    input.status ?? 'new',
    input.externalRef ?? null,
    now,
    now
  );

  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get<OrderRow>(id);
  const order = mapOrderRow(row!);

  if (input.notify !== false) {
    const sourceLabel =
      order.source === 'fiverr'
        ? 'Fiverr'
        : order.source === 'osdire'
          ? 'Osdire'
          : order.source === 'website'
            ? 'Portfolio Website'
            : 'Manual';
    await createAndEmitNotification({
      ownerId: input.ownerId,
      category: 'orders',
      sound: 'order-alert',
      title: `New ${sourceLabel} Order: ${order.price || order.title}`,
      message: `${order.clientName} — ${order.title}`,
      deepLink: `/orders?tab=${order.category}&id=${encodeURIComponent(order.id)}`,
    });
  }

  return { order, created: true };
}

export interface ParsedEmailOrder {
  source: OrderSource;
  category: OrderCategory;
  clientName: string;
  title: string;
  price: string;
  externalRef: string | null;
  details: string;
  contact: string;
}

export function parseOrderEmailContent(params: {
  from: string;
  subject: string;
  body: string;
  messageId?: string;
}): ParsedEmailOrder | null {
  const fromLower = params.from.toLowerCase();
  const combined = `${params.subject}\n${params.body}`;
  const combinedLower = combined.toLowerCase();

  let source: OrderSource = 'manual';
  if (fromLower.includes('fiverr') || combinedLower.includes('fiverr')) {
    source = 'fiverr';
  } else if (fromLower.includes('osdire') || combinedLower.includes('osdire')) {
    source = 'osdire';
  } else if (
    combinedLower.includes('new order') ||
    combinedLower.includes('order received') ||
    combinedLower.includes('you have an order')
  ) {
    source = 'website';
  } else {
    return null;
  }

  // Determine category: video vs web
  const webKeywords = /\b(web|website|landing page|react|next\.?js|axis|shopify|wordpress|ui\/ux|domain|funnel)\b/i;
  const videoKeywords = /\b(video|edit|editing|reel|shorts|youtube|motion|after effects|premiere|footage|color grade|thumbnail)\b/i;

  let category: OrderCategory = 'video';
  if (webKeywords.test(combined) && !videoKeywords.test(combined)) {
    category = 'web';
  } else if (webKeywords.test(params.subject)) {
    category = 'web';
  }

  // Extract price ($ or ₹ or INR or USD)
  const priceMatch = combined.match(/(?:\$|₹|USD\s*|INR\s*)([0-9,]+(?:\.[0-9]{1,2})?)/i);
  const price = priceMatch
    ? combined.slice(priceMatch.index ?? 0, (priceMatch.index ?? 0) + priceMatch[0].length).trim()
    : '';

  // Extract buyer/client name
  const buyerMatch =
    combined.match(/(?:buyer|client|from|ordered by)\s*[:\-]\s*([^\n\r,;]+)/i) ||
    params.subject.match(/order from\s+([^\n\r\-|]+)/i);
  const clientName = buyerMatch?.[1]?.trim() || (source === 'fiverr' ? 'Fiverr Buyer' : 'Osdire Client');

  // Extract order ref
  const refMatch = combined.match(/(?:#|order\s*(?:id|#|number)?\s*[:#]?\s*)([A-Z0-9\-]{5,24})/i);
  const externalRef =
    refMatch?.[1]?.toUpperCase() ||
    (params.messageId ? `GMAIL-${params.messageId}` : null);

  // Clean title
  const title =
    params.subject
      .replace(/^(re:|fwd:)\s*/i, '')
      .replace(/^you['’]ve received a new order[:\s\-]*/i, '')
      .trim() || `${source.toUpperCase()} Order from ${clientName}`;

  return {
    source,
    category,
    clientName,
    title,
    price,
    externalRef,
    details: params.body.slice(0, 1200).trim(),
    contact: params.from.trim(),
  };
}
