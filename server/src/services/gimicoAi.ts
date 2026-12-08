import { config } from '../config';
import { db } from '../db/sqlite';
import { MemoryCategory } from '../types';
import { generateId } from '../utils/crypto';
import { resolveGeminiApiKey } from './secrets';

export interface GimicoChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GimicoAiChatResult {
  reply: string;
  provider: 'local-ollama' | 'gemini-api' | 'unavailable';
  model: string;
  savedMemoryId?: string;
  fallbackReason?: string;
}

export async function checkLocalAiAvailable(localUrl?: string): Promise<{
  available: boolean;
  url: string;
  models: string[];
}> {
  const targetUrl = (localUrl || config.gimicoLocalAiUrl).trim();
  const baseUrl = targetUrl.replace(/\/api\/chat\/?$/, '');
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    const res = await fetch(`${baseUrl}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return { available: false, url: targetUrl, models: [] };
    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = (data.models || []).map((m) => m.name || '').filter(Boolean);
    return { available: true, url: targetUrl, models };
  } catch {
    return { available: false, url: targetUrl, models: [] };
  }
}

export async function runGimicoAiChat(
  ownerId: string,
  params: {
    messages: GimicoChatMessage[];
    model?: string;
    localUrl?: string;
    saveToMemory?: boolean;
    memoryCategory?: MemoryCategory;
    memoryTitle?: string;
  }
): Promise<GimicoAiChatResult> {
  const localEndpoint = (params.localUrl || config.gimicoLocalAiUrl).trim();
  const localModel = params.model || config.gimicoLocalAiModel;
  let fallbackReason: string | undefined;

  // 1. Try Free Local AI Endpoint First (e.g., Ollama /api/chat)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const localRes = await fetch(localEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: localModel,
        messages: params.messages,
        stream: false,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (localRes.ok) {
      const data = (await localRes.json()) as {
        message?: { content?: string };
        response?: string;
      };
      const reply = (data.message?.content || data.response || '').trim();
      if (reply) {
        const savedMemoryId = maybeSaveExplicitMemory(ownerId, reply, params);
        return {
          reply,
          provider: 'local-ollama',
          model: localModel,
          savedMemoryId,
        };
      }
      fallbackReason = 'Local AI returned an empty reply';
    } else {
      fallbackReason = `Local AI HTTP ${localRes.status}`;
    }
  } catch (err) {
    fallbackReason = err instanceof Error ? err.message : 'Local AI unreachable';
  }

  // 2. Fall Back to Gemini API (GEMINI_API_KEY)
  const geminiKey = resolveGeminiApiKey(ownerId);
  if (geminiKey) {
    try {
      const systemParts = params.messages
        .filter((m) => m.role === 'system')
        .map((m) => ({ text: m.content }));
      const contents = params.messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        }));

      const gRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.gimicoGeminiModel)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(systemParts.length > 0 ? { systemInstruction: { parts: systemParts } } : {}),
            contents,
          }),
        }
      );

      if (gRes.ok) {
        const gJson = (await gRes.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const reply = (gJson.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
        if (reply) {
          const savedMemoryId = maybeSaveExplicitMemory(ownerId, reply, params);
          return {
            reply,
            provider: 'gemini-api',
            model: config.gimicoGeminiModel,
            savedMemoryId,
            fallbackReason,
          };
        }
      }
      fallbackReason = `${fallbackReason || 'Local AI unavailable'}; Gemini API HTTP ${gRes.status}`;
    } catch (err) {
      fallbackReason = `${fallbackReason || 'Local AI unavailable'}; Gemini error: ${
        err instanceof Error ? err.message : 'unknown'
      }`;
    }
  } else {
    fallbackReason = `${fallbackReason || 'Local AI unavailable'}; GEMINI_API_KEY not configured`;
  }

  return {
    reply: `Gimico AI is currently offline (${fallbackReason}). Start Ollama at ${localEndpoint} or set GEMINI_API_KEY in .env / Settings.`,
    provider: 'unavailable',
    model: 'none',
    fallbackReason,
  };
}

function maybeSaveExplicitMemory(
  ownerId: string,
  reply: string,
  params: {
    saveToMemory?: boolean;
    memoryCategory?: MemoryCategory;
    memoryTitle?: string;
    messages: GimicoChatMessage[];
  }
): string | undefined {
  // Never dump general chat into Life OS Memory unless explicitly requested
  if (params.saveToMemory !== true) return undefined;

  const id = generateId('mem');
  const now = new Date().toISOString();
  const lastUser = [...params.messages].reverse().find((m) => m.role === 'user')?.content || '';
  const title = (params.memoryTitle || lastUser.slice(0, 80) || 'Gimico AI Note').trim();
  const category: MemoryCategory = params.memoryCategory || 'General';

  db.prepare(
    `INSERT INTO memories (id, owner_id, category, title, content, tags_json, gimico_synced, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, '["gimico-ai"]', 1, ?, ?)`
  ).run(id, ownerId, category, title, reply.slice(0, 2000), now, now);

  return id;
}
