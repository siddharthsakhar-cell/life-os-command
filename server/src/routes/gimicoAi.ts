import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth';
import { checkLocalAiAvailable, runGimicoAiChat } from '../services/gimicoAi';

export const gimicoAiRouter = Router();

gimicoAiRouter.get('/api/gimico/ai/status', async (req, res) => {
  const localUrl = typeof req.query.localUrl === 'string' ? req.query.localUrl : undefined;
  const status = await checkLocalAiAvailable(localUrl);
  res.json(status);
});

const chatSchema = z.object({
  message: z.string().min(1).max(4000).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.string().min(1).max(4000),
      })
    )
    .optional(),
  model: z.string().optional(),
  localUrl: z.string().optional(),
  saveToMemory: z.boolean().default(false),
  memoryCategory: z
    .enum([
      'Archery Technique',
      'Daily Routine & Sleep',
      'Digital Skills',
      'Studies',
      'Business Goals',
      'General',
    ])
    .optional(),
  memoryTitle: z.string().max(160).optional(),
});

gimicoAiRouter.post('/api/gimico/ai/chat', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const parsed = chatSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid chat payload', details: parsed.error.flatten() });
      return;
    }

    const messages =
      parsed.data.messages && parsed.data.messages.length > 0
        ? parsed.data.messages
        : parsed.data.message
          ? [{ role: 'user' as const, content: parsed.data.message }]
          : [];

    if (messages.length === 0) {
      res.status(400).json({ error: 'Provide either message or messages[]' });
      return;
    }

    const result = await runGimicoAiChat(ownerId, {
      messages,
      model: parsed.data.model,
      localUrl: parsed.data.localUrl,
      saveToMemory: parsed.data.saveToMemory,
      memoryCategory: parsed.data.memoryCategory,
      memoryTitle: parsed.data.memoryTitle,
    });

    res.json({ ok: result.provider !== 'unavailable', ...result });
  } catch (err) {
    console.error('[gimico/ai/chat] error:', err);
    res.status(500).json({ error: 'Gimico AI chat failed' });
  }
});
