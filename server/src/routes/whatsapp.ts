import { Router, type Request } from 'express';
import { z } from 'zod';
import { config, DEMO_OWNER_ID } from '../config';
import { db } from '../db/sqlite';
import type { AuthenticatedRequest } from '../middleware/auth';
import {
  processWhatsAppCommand,
  sendWhatsAppReply,
  verifyWhatsAppSignature,
} from '../services/whatsapp';

export const whatsappRouter = Router();

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

// Meta WhatsApp Cloud API Webhook Verification
whatsappRouter.get('/api/whatsapp/webhook', (req, res) => {
  const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
  const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
  const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

  if (mode === 'subscribe' && token && token === config.whatsappVerifyToken) {
    res.status(200).send(challenge);
    return;
  }
  res.status(403).json({ error: 'WhatsApp verification failed' });
});

// Meta / Twilio / Generic Incoming WhatsApp Message Handler
whatsappRouter.post('/api/whatsapp/webhook', async (req, res) => {
  try {
    const rawReq = req as RawBodyRequest;
    const sig = typeof req.headers['x-hub-signature-256'] === 'string'
      ? req.headers['x-hub-signature-256']
      : undefined;

    if (config.whatsappAppSecret && !verifyWhatsAppSignature(rawReq.rawBody, sig)) {
      res.status(401).json({ error: 'Invalid X-Hub-Signature-256' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const incoming: Array<{ from: string; text: string; messageId?: string }> = [];

    // 1. Meta Cloud API format
    if (body && Array.isArray(body.entry)) {
      for (const entry of body.entry as Array<Record<string, unknown>>) {
        const changes = Array.isArray(entry.changes) ? (entry.changes as Array<Record<string, unknown>>) : [];
        for (const ch of changes) {
          const val = (ch.value ?? {}) as Record<string, unknown>;
          const msgs = Array.isArray(val.messages) ? (val.messages as Array<Record<string, unknown>>) : [];
          for (const m of msgs) {
            const textObj = (m.text ?? {}) as Record<string, unknown>;
            const text = typeof textObj.body === 'string' ? textObj.body : '';
            const from = typeof m.from === 'string' ? m.from : '';
            const messageId = typeof m.id === 'string' ? m.id : undefined;
            if (text.trim()) incoming.push({ from, text, messageId });
          }
        }
      }
    }
    // 2. Twilio / Generic webhook format ({ from / From, body / Body / text, messageId / MessageSid })
    else if (body) {
      const text =
        (typeof body.body === 'string' ? body.body : '') ||
        (typeof body.Body === 'string' ? body.Body : '') ||
        (typeof body.text === 'string' ? body.text : '') ||
        (typeof body.message === 'string' ? body.message : '');
      const from =
        (typeof body.from === 'string' ? body.from : '') ||
        (typeof body.From === 'string' ? body.From : '') ||
        'webhook-sender';
      const messageId =
        (typeof body.messageId === 'string' ? body.messageId : undefined) ||
        (typeof body.MessageSid === 'string' ? body.MessageSid : undefined);
      if (text.trim()) incoming.push({ from, text, messageId });
    }

    if (incoming.length === 0) {
      res.status(200).json({ ok: true, processed: 0, note: 'No text messages in payload' });
      return;
    }

    const ownerId = (req as AuthenticatedRequest).ownerId || DEMO_OWNER_ID;
    const results = [];
    for (const msg of incoming) {
      if (
        config.whatsappAllowedNumbers.length > 0 &&
        !config.whatsappAllowedNumbers.includes(msg.from)
      ) {
        results.push({ skipped: true, reason: 'Sender not in WHATSAPP_ALLOWED_NUMBERS', from: msg.from });
        continue;
      }
      const result = await processWhatsAppCommand(ownerId, msg);
      if (!result.duplicate) {
        await sendWhatsAppReply(msg.from, result.reply);
      }
      results.push(result);
    }

    res.status(200).json({ ok: true, processed: results.length, results });
  } catch (err) {
    console.error('[whatsapp/webhook] error:', err);
    res.status(500).json({ error: 'WhatsApp webhook failed' });
  }
});

const localTestSchema = z.object({
  message: z.string().min(1).max(2000),
  from: z.string().default('local-test-user'),
  messageId: z.string().optional(),
});

// Clean Local Test Endpoint (run commands without Meta/public tunnel)
whatsappRouter.post('/api/whatsapp/test', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const parsed = localTestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Message text is required', details: parsed.error.flatten() });
      return;
    }
    const result = await processWhatsAppCommand(ownerId, {
      from: parsed.data.from,
      text: parsed.data.message,
      messageId: parsed.data.messageId,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('[whatsapp/test] error:', err);
    res.status(500).json({ error: 'WhatsApp test command failed' });
  }
});

whatsappRouter.get('/api/whatsapp/logs', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const rows = db
    .prepare(
      'SELECT id, message_id, sender, incoming_text, intent, reply_text, created_at FROM whatsapp_messages WHERE owner_id = ? ORDER BY created_at DESC LIMIT 30'
    )
    .all(ownerId);
  res.json({ logs: rows });
});
