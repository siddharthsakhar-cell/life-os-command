import crypto from 'node:crypto';
import { config } from '../config';
import { db } from '../db/sqlite';
import { MemoryCategory } from '../types';
import { generateId } from '../utils/crypto';
import { createAndEmitNotification } from './notifications';
import { hasOAuthTokens, resolveGeminiApiKey } from './secrets';

const MEMORY_CATEGORIES: MemoryCategory[] = [
  'Archery Technique',
  'Daily Routine & Sleep',
  'Digital Skills',
  'Studies',
  'Business Goals',
  'General',
];

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function tomorrowISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseDueAndTime(raw: string): {
  cleaned: string;
  dueDate: string | null;
  reminderTime: string | null;
} {
  let cleaned = raw;
  let dueDate: string | null = null;
  let reminderTime: string | null = null;

  const explicitDate = cleaned.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (explicitDate) {
    dueDate = explicitDate[1];
    cleaned = cleaned.replace(explicitDate[0], '').trim();
  } else if (/\btomorrow\b/i.test(cleaned)) {
    dueDate = tomorrowISO();
    cleaned = cleaned.replace(/\btomorrow\b/i, '').trim();
  } else if (/\btoday\b/i.test(cleaned)) {
    dueDate = todayISO();
    cleaned = cleaned.replace(/\btoday\b/i, '').trim();
  }

  const timeMatch = cleaned.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (timeMatch) {
    const rawHour = Number(timeMatch[1]);
    const mins = timeMatch[2] ? Number(timeMatch[2]) : 0;
    const meridiem = timeMatch[3]?.toLowerCase();
    // Only treat as time if it has :mm, am/pm, or an explicit "at HH"
    if (timeMatch[2] || meridiem || /\bat\s+\d{1,2}\b/i.test(timeMatch[0])) {
      let hour = rawHour;
      if (meridiem === 'pm' && hour < 12) hour += 12;
      if (meridiem === 'am' && hour === 12) hour = 0;
      if (hour >= 0 && hour <= 23 && mins >= 0 && mins <= 59) {
        reminderTime = `${String(hour).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
        cleaned = cleaned.replace(timeMatch[0], '').trim();
      }
    }
  }

  cleaned = cleaned
    .replace(/\b(?:due|on|by)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { cleaned, dueDate, reminderTime };
}

function resolveMemoryCategory(hint: string, text: string): MemoryCategory {
  const combined = `${hint} ${text}`.toLowerCase();
  for (const cat of MEMORY_CATEGORIES) {
    if (hint.toLowerCase().includes(cat.toLowerCase())) return cat;
  }
  if (/archery|bow|anchor|release|arrow|sight/.test(combined)) return 'Archery Technique';
  if (/sleep|routine|wake|bed|habit|morning|9:30/.test(combined)) return 'Daily Routine & Sleep';
  if (/resolve|after effects|premiere|react|typescript|editing|motion|coding|skill/.test(combined)) {
    return 'Digital Skills';
  }
  if (/ca\b|b\.?com|exam|study|accounting|tax|audit/.test(combined)) return 'Studies';
  if (/client|order|revenue|fiverr|osdire|business|goal|agency/.test(combined)) return 'Business Goals';
  return 'General';
}

export function verifyWhatsAppSignature(rawBody: Buffer | undefined, signatureHeader: string | undefined): boolean {
  if (!config.whatsappAppSecret) return true;
  if (!rawBody || !signatureHeader) return false;
  const expected = `sha256=${crypto
    .createHmac('sha256', config.whatsappAppSecret)
    .update(rawBody)
    .digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function sendWhatsAppReply(to: string, body: string): Promise<boolean> {
  if (!config.whatsappAccessToken || !config.whatsappPhoneNumberId || !to) {
    return false;
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.whatsappAccessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { body: body.slice(0, 4000) },
        }),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export interface WhatsAppCommandResult {
  duplicate: boolean;
  messageId: string;
  intent: string;
  reply: string;
  data?: Record<string, unknown>;
}

export async function processWhatsAppCommand(
  ownerId: string,
  params: { from: string; text: string; messageId?: string }
): Promise<WhatsAppCommandResult> {
  const messageId = params.messageId?.trim() || generateId('wamsg');
  const existing = db
    .prepare('SELECT intent, reply_text, result_json FROM whatsapp_messages WHERE owner_id = ? AND message_id = ?')
    .get<{ intent: string; reply_text: string; result_json: string }>(ownerId, messageId);

  if (existing) {
    return {
      duplicate: true,
      messageId,
      intent: existing.intent,
      reply: existing.reply_text,
      data: JSON.parse(existing.result_json || '{}') as Record<string, unknown>,
    };
  }

  const rawText = params.text.trim();
  const lower = rawText.toLowerCase();
  const now = new Date().toISOString();

  let intent = 'query';
  let reply = '';
  let data: Record<string, unknown> = {};

  // 1. ADD TASK
  const taskMatch = rawText.match(/^(?:add\s+task|task|todo|remind\s+me\s+to)\s*[:\-]?\s+(.+)$/i);
  if (taskMatch) {
    intent = 'task_create';
    const body = taskMatch[1].trim();
    const [headPart, ...detailParts] = body.split('|');
    const details = detailParts.join('|').trim();
    const parsed = parseDueAndTime(headPart.trim());
    const title = parsed.cleaned || headPart.trim();

    const listRow =
      db
        .prepare("SELECT id, name FROM task_lists WHERE owner_id = ? AND lower(name) = 'today' LIMIT 1")
        .get<{ id: string; name: string }>(ownerId) ||
      db
        .prepare('SELECT id, name FROM task_lists WHERE owner_id = ? ORDER BY sort_order ASC LIMIT 1')
        .get<{ id: string; name: string }>(ownerId);

    const listId = listRow?.id || generateId('list');
    if (!listRow) {
      db.prepare(
        'INSERT INTO task_lists (id, owner_id, name, color, icon, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
      ).run(listId, ownerId, 'Today', '#A8C7FA', 'sun', now);
    }

    const taskId = generateId('tsk');
    db.prepare(
      `INSERT INTO tasks (
        id, owner_id, list_id, title, notes, subtasks_json, priority,
        due_date, reminder_time, repeat_rule, repeat_days_json,
        is_complete_day, completed, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, '[]', 'medium', ?, ?, 'none', '[]', 0, 0, ?, ?)`
    ).run(taskId, ownerId, listId, title, details, parsed.dueDate ?? todayISO(), parsed.reminderTime, now, now);

    await createAndEmitNotification({
      ownerId,
      category: 'tasks',
      sound: 'task-chime',
      title: `WhatsApp Task Added: ${title}`,
      message: `${parsed.dueDate ?? todayISO()}${parsed.reminderTime ? ` at ${parsed.reminderTime}` : ''}`,
      deepLink: `/tasks?id=${encodeURIComponent(taskId)}`,
    });

    reply = [
      `Task added to *${listRow?.name || 'Today'}*:`,
      `• Title: ${title}`,
      `• Due: ${parsed.dueDate ?? todayISO()}${parsed.reminderTime ? ` at ${parsed.reminderTime}` : ''}`,
      details ? `• Details: ${details}` : null,
    ]
      .filter(Boolean)
      .join('\n');
    data = { taskId, title, dueDate: parsed.dueDate ?? todayISO(), reminderTime: parsed.reminderTime };
  }
  // 2. ADD OR UPDATE NOTE
  else if (/^(?:update\s+note|add\s+note|note)\s*[:\-]?\s+/i.test(rawText)) {
    const isUpdate = /^update\s+note/i.test(rawText);
    const body = rawText.replace(/^(?:update\s+note|add\s+note|note)\s*[:\-]?\s+/i, '').trim();
    const parts = body.includes('|') ? body.split('|') : body.split(/\n+/);
    const title = (parts[0] || 'WhatsApp Note').trim();
    const content = parts.slice(1).join('\n').trim() || title;

    const existingNote = db
      .prepare('SELECT id, title, content FROM notes WHERE owner_id = ? AND lower(title) = lower(?) AND archived = 0 LIMIT 1')
      .get<{ id: string; title: string; content: string }>(ownerId, title);

    if (existingNote && (isUpdate || parts.length > 1)) {
      intent = 'note_update';
      const nextContent = isUpdate && existingNote.content ? `${existingNote.content}\n${content}` : content;
      db.prepare('UPDATE notes SET content = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(
        nextContent,
        now,
        existingNote.id,
        ownerId
      );
      reply = `Note updated:\n*${existingNote.title}*\n${nextContent}`;
      data = { noteId: existingNote.id, title: existingNote.title, updated: true };
    } else {
      intent = 'note_create';
      const noteId = generateId('note');
      db.prepare(
        `INSERT INTO notes (id, owner_id, title, content, tags_json, color_tag, pinned, archived, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, '["whatsapp"]', '#A8C7FA', 0, 0, 'manual', ?, ?)`
      ).run(noteId, ownerId, title, content, now, now);
      reply = `Note saved:\n*${title}*\n${content}`;
      data = { noteId, title, updated: false };
    }
  }
  // 3A. RETRIEVE FROM 5-YEAR AI MEMORY VAULT
  else if (/^(?:get\s+memory|recall\s+memory|recall|find\s+memory|memories)\b/i.test(rawText)) {
    intent = 'memory_retrieve';
    const q = rawText
      .replace(/^(?:get\s+memory|recall\s+memory|recall|find\s+memory|memories)\s*[:\-]?\s*/i, '')
      .trim();
    const rows = q
      ? db
          .prepare(
            `SELECT id, category, title, content, updated_at FROM memories
             WHERE owner_id = ? AND (lower(category) LIKE ? OR lower(title) LIKE ? OR lower(content) LIKE ? OR lower(tags_json) LIKE ?)
             ORDER BY updated_at DESC LIMIT 6`
          )
          .all<{ id: string; category: string; title: string; content: string; updated_at: string }>(
            ownerId,
            `%${q.toLowerCase()}%`,
            `%${q.toLowerCase()}%`,
            `%${q.toLowerCase()}%`,
            `%${q.toLowerCase()}%`
          )
      : db
          .prepare(
            'SELECT id, category, title, content, updated_at FROM memories WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 6'
          )
          .all<{ id: string; category: string; title: string; content: string; updated_at: string }>(ownerId);

    if (rows.length === 0) {
      reply = `No memories found in 5-Year AI Memory Vault for "${q}".`;
    } else {
      reply =
        `*5-Year Memory Vault (${rows.length} match${rows.length === 1 ? '' : 'es'})*\n` +
        rows.map((m) => `• *[${m.category}] ${m.title}*\n  ${m.content}`).join('\n\n');
    }
    data = { query: q, count: rows.length, memories: rows };
  }
  // 3B. SAVE INTO 5-YEAR AI MEMORY VAULT
  else if (/^(?:save\s+memory|memory|remember)\b/i.test(rawText)) {
    intent = 'memory_save';
    let body = rawText.replace(/^(?:save\s+memory|memory|remember)\s*[:\-]?\s*/i, '').trim();
    let categoryHint = '';
    const bracketCat = body.match(/^\[([^\]]+)\]\s*[:\-]?\s*(.+)$/);
    if (bracketCat) {
      categoryHint = bracketCat[1];
      body = bracketCat[2].trim();
    }
    const [headPart, ...rest] = body.includes('|') ? body.split('|') : body.split(':');
    const title = (headPart || 'Saved Memory').trim().slice(0, 120);
    const content = (rest.length > 0 ? rest.join(':').trim() : body).trim();
    const category = resolveMemoryCategory(categoryHint, `${title} ${content}`);

    const memId = generateId('mem');
    db.prepare(
      `INSERT INTO memories (id, owner_id, category, title, content, tags_json, gimico_synced, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '["whatsapp"]', 0, ?, ?)`
    ).run(memId, ownerId, category, title, content, now, now);

    reply = `Saved to *5-Year Memory Vault*:\n• Category: ${category}\n• Heading: ${title}\n• Memory: ${content}`;
    data = { memoryId: memId, category, title, content };
  }
  // 4. QUERY / PULL DATA ACROSS LIFE OS
  else {
    intent = 'query_lifeos';
    const tasks = db
      .prepare('SELECT id, title, due_date, reminder_time, completed, priority FROM tasks WHERE owner_id = ? ORDER BY completed ASC, created_at DESC LIMIT 12')
      .all<{ id: string; title: string; due_date: string | null; reminder_time: string | null; completed: number; priority: string }>(ownerId);
    const daily = db
      .prepare('SELECT entry_date, mood, sleep_hours, primary_goal, note FROM daily_entries WHERE owner_id = ? ORDER BY entry_date DESC LIMIT 5')
      .all<{ entry_date: string; mood: number; sleep_hours: number; primary_goal: string; note: string }>(ownerId);
    const notes = db
      .prepare('SELECT title, content, pinned FROM notes WHERE owner_id = ? AND archived = 0 ORDER BY pinned DESC, updated_at DESC LIMIT 5')
      .all<{ title: string; content: string; pinned: number }>(ownerId);
    const orders = db
      .prepare('SELECT category, client_name, title, price, status FROM orders WHERE owner_id = ? ORDER BY created_at DESC LIMIT 8')
      .all<{ category: string; client_name: string; title: string; price: string; status: string }>(ownerId);
    const plans = db
      .prepare('SELECT title, plan_date, plan_time, category FROM gemini_plans WHERE owner_id = ? ORDER BY plan_date DESC LIMIT 5')
      .all<{ title: string; plan_date: string; plan_time: string; category: string }>(ownerId);
    const memories = db
      .prepare('SELECT category, title, content FROM memories WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 6')
      .all<{ category: string; title: string; content: string }>(ownerId);

    if (lower === 'help' || lower === 'commands') {
      reply = [
        '*Life OS WhatsApp Commands*',
        '• `task: Edit reel tomorrow at 5pm | Use LUT`',
        '• `note: Shoot Checklist | ND filter, mic`',
        '• `update note Shoot Checklist | Spare battery`',
        '• `memory [Archery Technique]: Anchor | Keep elbow 90°`',
        '• `get memory Archery` (or `recall anchor`)',
        '• `status` / `tasks` / `daily` / `orders` / `notes` / `plans`',
      ].join('\n');
    } else if (/tasks?\b/.test(lower) && !/status|summary|all/.test(lower)) {
      const open = tasks.filter((t) => t.completed === 0);
      reply =
        `*Open Tasks (${open.length})*\n` +
        (open.length
          ? open
              .map(
                (t) =>
                  `• [${t.priority}] ${t.title}${t.due_date ? ` (${t.due_date}${t.reminder_time ? ` ${t.reminder_time}` : ''})` : ''}`
              )
              .join('\n')
          : 'All tasks completed!');
    } else if (/daily|mood|sleep/.test(lower)) {
      reply =
        '*Recent Daily Check-ins*\n' +
        (daily.length
          ? daily
              .map(
                (d) =>
                  `• ${d.entry_date}: Mood ${d.mood}/5, Sleep ${d.sleep_hours}h${d.primary_goal ? ` — Goal: ${d.primary_goal}` : ''}`
              )
              .join('\n')
          : 'No daily entries logged yet.');
    } else if (/orders?\b/.test(lower)) {
      reply =
        `*Orders Snapshot (${orders.length} local SQLite)*\n` +
        (orders.length
          ? orders
              .map((o) => `• [${o.category.toUpperCase()}] ${o.title} (${o.client_name}) — ${o.price || 'TBD'} [${o.status}]`)
              .join('\n')
          : 'No local orders.') +
        '\n_(Video Studio orders sync live via Firebase in the Video tab)_';
    } else if (/notes?\b/.test(lower)) {
      reply =
        `*Recent Notes (${notes.length})*\n` +
        (notes.length
          ? notes.map((n) => `• *${n.title}*: ${n.content.slice(0, 120)}`).join('\n')
          : 'No notes saved.');
    } else if (/plans?\b/.test(lower)) {
      reply =
        `*Gemini Dated Plans (${plans.length})*\n` +
        (plans.length
          ? plans.map((p) => `• ${p.plan_date} ${p.plan_time} — *${p.title}* (${p.category})`).join('\n')
          : 'No plans yet.');
    } else {
      // Full Life OS + connected apps summary (and Gemini synthesis if key is configured and query looks like a question)
      const openCount = tasks.filter((t) => t.completed === 0).length;
      const latestDaily = daily[0];
      const baseSummary = [
        '*Life OS Command Summary*',
        `• Connections: Google ${hasOAuthTokens(ownerId, 'google') ? 'Connected' : 'Not linked'} | Dropbox ${hasOAuthTokens(ownerId, 'dropbox') ? 'Connected' : 'Not linked'}`,
        `• Open Tasks: ${openCount} (${tasks.filter((t) => t.completed === 0).slice(0, 3).map((t) => t.title).join(', ') || 'None'})`,
        latestDaily
          ? `• Latest Daily (${latestDaily.entry_date}): Mood ${latestDaily.mood}/5, Sleep ${latestDaily.sleep_hours}h, Goal: ${latestDaily.primary_goal || '—'}`
          : '• Latest Daily: None yet',
        `• Notes: ${notes.length} recent | Memories: ${memories.length} recent | Local Orders: ${orders.length}`,
      ].join('\n');

      const geminiKey = resolveGeminiApiKey(ownerId);
      if (geminiKey && rawText.length > 6 && !/^(status|summary|all)$/i.test(lower)) {
        try {
          const gRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.gimicoGeminiModel)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: `Answer concisely for WhatsApp using ONLY this Life OS data.\nQuestion: ${rawText}\n\nData:\n${JSON.stringify({ tasks, daily, notes, orders, plans, memories })}`,
                      },
                    ],
                  },
                ],
              }),
            }
          );
          if (gRes.ok) {
            const gJson = (await gRes.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            const aiText = gJson.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
            if (aiText) {
              reply = aiText;
            }
          }
        } catch {
          // fall back to deterministic summary
        }
      }
      if (!reply) reply = baseSummary;
    }

    data = {
      openTasksCount: tasks.filter((t) => t.completed === 0).length,
      dailyCount: daily.length,
      notesCount: notes.length,
      ordersCount: orders.length,
      memoriesCount: memories.length,
    };
  }

  db.prepare(
    `INSERT INTO whatsapp_messages (id, owner_id, message_id, sender, incoming_text, intent, reply_text, result_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    generateId('wa'),
    ownerId,
    messageId,
    params.from || 'local-tester',
    rawText,
    intent,
    reply,
    JSON.stringify(data),
    now
  );

  return { duplicate: false, messageId, intent, reply, data };
}
