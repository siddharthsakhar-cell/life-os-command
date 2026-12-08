import { db } from '../db/sqlite';
import { CalendarEventItem } from '../types';
import { generateId } from '../utils/crypto';
import { createOrderRecord, parseOrderEmailContent } from './orders';
import {
  getOAuthTokens,
  getUserSecret,
  resolveGoogleCredentials,
  setOAuthTokens,
  setUserSecret,
} from './secrets';

const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/gmail.readonly',
];

export function buildGoogleAuthUrl(
  ownerId: string,
  state: string,
  requestOrigin?: string
): string | null {
  const { clientId, redirectUri } = resolveGoogleCredentials(ownerId, requestOrigin);
  if (!clientId) return null;

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('state', state);
  return url.toString();
}

export async function exchangeGoogleCode(
  ownerId: string,
  code: string,
  requestOrigin?: string
): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  scope?: string;
}> {
  const { clientId, clientSecret, redirectUri } = resolveGoogleCredentials(ownerId, requestOrigin);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google token exchange failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: data.expires_in || 3600,
    scope: data.scope,
  };
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<{
  sub: string;
  email: string;
  name: string;
  picture?: string;
}> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Google userinfo (${res.status})`);
  }
  return (await res.json()) as {
    sub: string;
    email: string;
    name: string;
    picture?: string;
  };
}

export async function getValidGoogleAccessToken(ownerId: string): Promise<string | null> {
  const bundle = getOAuthTokens(ownerId, 'google');
  if (!bundle) return null;

  const isExpired = bundle.expiresAt ? Date.now() >= bundle.expiresAt - 60_000 : false;
  if (!isExpired && bundle.accessToken) {
    return bundle.accessToken;
  }

  if (!bundle.refreshToken) {
    return bundle.accessToken || null;
  }

  const { clientId, clientSecret } = resolveGoogleCredentials(ownerId);
  if (!clientId || !clientSecret) return bundle.accessToken || null;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: bundle.refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (!res.ok) {
    return bundle.accessToken || null;
  }

  const refreshed = (await res.json()) as {
    access_token: string;
    expires_in?: number;
  };

  setOAuthTokens(ownerId, 'google', {
    ...bundle,
    accessToken: refreshed.access_token,
    expiresAt: Date.now() + (refreshed.expires_in || 3600) * 1000,
  });

  return refreshed.access_token;
}

export interface CalendarEventRow {
  id: string;
  owner_id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: number;
  location: string | null;
  source: string;
  created_at: string;
}

export function listCalendarEventsForOwner(ownerId: string): CalendarEventItem[] {
  const rows = db
    .prepare('SELECT * FROM calendar_events WHERE owner_id = ? ORDER BY start_at ASC')
    .all<CalendarEventRow>(ownerId);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    start: r.start_at,
    end: r.end_at,
    allDay: r.all_day === 1,
    location: r.location,
    source: (r.source === 'google' ? 'google' : 'local') as 'google' | 'local',
  }));
}

export async function syncGoogleCalendarAndTasks(ownerId: string): Promise<{
  syncedTasks: number;
  calendarEvents: CalendarEventItem[];
  message: string;
}> {
  const accessToken = await getValidGoogleAccessToken(ownerId);
  if (!accessToken) {
    return {
      syncedTasks: 0,
      calendarEvents: listCalendarEventsForOwner(ownerId),
      message: 'Preview mode: connect Google OAuth in Settings for live sync.',
    };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const timeMin = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const timeMax = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7).toISOString();

  // 1. Sync Google Calendar primary events
  const calUrl = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
  calUrl.searchParams.set('singleEvents', 'true');
  calUrl.searchParams.set('orderBy', 'startTime');
  calUrl.searchParams.set('timeMin', timeMin);
  calUrl.searchParams.set('timeMax', timeMax);
  calUrl.searchParams.set('maxResults', '25');

  const calRes = await fetch(calUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (calRes.ok) {
    const calData = (await calRes.json()) as {
      items?: Array<{
        id: string;
        summary?: string;
        location?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
      }>;
    };

    db.transaction(() => {
      db.prepare("DELETE FROM calendar_events WHERE owner_id = ? AND source = 'google'").run(ownerId);
      const insertEvt = db.prepare(
        `INSERT INTO calendar_events (id, owner_id, title, start_at, end_at, all_day, location, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'google', ?)`
      );
      for (const item of calData.items || []) {
        const start = item.start?.dateTime || item.start?.date;
        const end = item.end?.dateTime || item.end?.date || start;
        if (!start || !end) continue;
        insertEvt.run(
          `gcal_${item.id}`,
          ownerId,
          item.summary || '(Untitled Event)',
          start,
          end,
          item.start?.date ? 1 : 0,
          item.location ?? null,
          nowIso
        );
      }
    });
  }

  // 2. Sync Google Tasks lists + tasks
  let syncedTasks = 0;
  const listsRes = await fetch('https://tasks.googleapis.com/tasks/v1/users/@me/lists', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (listsRes.ok) {
    const listsData = (await listsRes.json()) as {
      items?: Array<{ id: string; title: string }>;
    };

    for (const gList of listsData.items || []) {
      let localList = db
        .prepare('SELECT id FROM task_lists WHERE owner_id = ? AND google_task_list_id = ?')
        .get<{ id: string }>(ownerId, gList.id);

      if (!localList) {
        const existingByName = db
          .prepare('SELECT id FROM task_lists WHERE owner_id = ? AND lower(name) = lower(?)')
          .get<{ id: string }>(ownerId, gList.title);
        if (existingByName) {
          db.prepare('UPDATE task_lists SET google_task_list_id = ? WHERE id = ?').run(
            gList.id,
            existingByName.id
          );
          localList = existingByName;
        } else {
          const newListId = generateId('list');
          const countRow = db
            .prepare('SELECT COUNT(*) as cnt FROM task_lists WHERE owner_id = ?')
            .get<{ cnt: number }>(ownerId);
          db.prepare(
            `INSERT INTO task_lists (id, owner_id, name, color, icon, google_task_list_id, sort_order, created_at)
             VALUES (?, ?, ?, '#A8C7FA', 'check-circle', ?, ?, ?)`
          ).run(newListId, ownerId, gList.title, gList.id, countRow?.cnt ?? 0, nowIso);
          localList = { id: newListId };
        }
      }

      const tasksUrl = new URL(
        `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(gList.id)}/tasks`
      );
      tasksUrl.searchParams.set('showCompleted', 'true');
      tasksUrl.searchParams.set('maxResults', '50');
      const tasksRes = await fetch(tasksUrl.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!tasksRes.ok) continue;

      const tasksData = (await tasksRes.json()) as {
        items?: Array<{
          id: string;
          title?: string;
          notes?: string;
          due?: string;
          status?: string;
          completed?: string;
        }>;
      };

      for (const gTask of tasksData.items || []) {
        if (!gTask.title) continue;
        const dueDate = gTask.due ? gTask.due.slice(0, 10) : null;
        const completed = gTask.status === 'completed' ? 1 : 0;
        const existingTask = db
          .prepare('SELECT id FROM tasks WHERE owner_id = ? AND google_task_id = ?')
          .get<{ id: string }>(ownerId, gTask.id);

        if (existingTask) {
          db.prepare(
            `UPDATE tasks SET title = ?, notes = ?, due_date = ?, completed = ?, completed_at = ?, updated_at = ?
             WHERE id = ?`
          ).run(
            gTask.title,
            gTask.notes || '',
            dueDate,
            completed,
            gTask.completed ?? null,
            nowIso,
            existingTask.id
          );
        } else {
          db.prepare(
            `INSERT INTO tasks (id, owner_id, list_id, title, notes, subtasks_json, priority, due_date, reminder_time, repeat_rule, repeat_days_json, is_complete_day, completed, completed_at, google_task_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, '[]', 'medium', ?, NULL, 'none', '[]', 0, ?, ?, ?, ?, ?)`
          ).run(
            generateId('task'),
            ownerId,
            localList.id,
            gTask.title,
            gTask.notes || '',
            dueDate,
            completed,
            gTask.completed ?? null,
            gTask.id,
            nowIso,
            nowIso
          );
        }
        syncedTasks += 1;
      }
    }
  }

  setUserSecret(ownerId, 'last_google_sync', nowIso);

  return {
    syncedTasks,
    calendarEvents: listCalendarEventsForOwner(ownerId),
    message: `Synced ${syncedTasks} Google Tasks and refreshed Calendar events.`,
  };
}

function decodeBase64Url(str: string): string {
  try {
    return Buffer.from(str, 'base64url').toString('utf8');
  } catch {
    return '';
  }
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
}

function extractPlainTextFromPayload(payload?: GmailPayloadPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (payload.parts) {
    for (const part of payload.parts) {
      const text = extractPlainTextFromPayload(part);
      if (text) return text;
    }
  }
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  return '';
}

export async function scanGmailForOrders(ownerId: string): Promise<{
  scanned: number;
  createdCount: number;
  message: string;
}> {
  const accessToken = await getValidGoogleAccessToken(ownerId);
  if (!accessToken) {
    return {
      scanned: 0,
      createdCount: 0,
      message: 'Gmail not connected. Connect Google OAuth in Settings to scan Fiverr/Osdire emails.',
    };
  }

  const filter =
    getUserSecret(ownerId, 'gmail_order_filter') ||
    '(from:noreply@fiverr.com OR from:osdire OR subject:"new order")';

  const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
  listUrl.searchParams.set('q', filter);
  listUrl.searchParams.set('maxResults', '15');

  const listRes = await fetch(listUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!listRes.ok) {
    return {
      scanned: 0,
      createdCount: 0,
      message: `Gmail search returned status ${listRes.status}. Ensure gmail.readonly scope is granted.`,
    };
  }

  const listData = (await listRes.json()) as {
    messages?: Array<{ id: string }>;
  };

  const messages = listData.messages || [];
  let createdCount = 0;

  for (const msg of messages) {
    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(msg.id)}?format=full`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!msgRes.ok) continue;

    const msgData = (await msgRes.json()) as {
      id: string;
      snippet?: string;
      payload?: GmailPayloadPart & {
        headers?: Array<{ name: string; value: string }>;
      };
    };

    const headers = msgData.payload?.headers || [];
    const getHeader = (name: string) =>
      headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

    const from = getHeader('From');
    const subject = getHeader('Subject');
    const body = extractPlainTextFromPayload(msgData.payload) || msgData.snippet || '';

    const parsed = parseOrderEmailContent({
      from,
      subject,
      body,
      messageId: msgData.id,
    });
    if (!parsed) continue;

    const result = await createOrderRecord({
      ownerId,
      category: parsed.category,
      source: parsed.source,
      clientName: parsed.clientName,
      contact: parsed.contact,
      title: parsed.title,
      packageOrSiteType: parsed.source === 'fiverr' ? 'Fiverr Order' : 'Osdire Order',
      details: parsed.details,
      price: parsed.price,
      externalRef: parsed.externalRef,
      notify: true,
    });

    if (result.created) {
      createdCount += 1;
    }
  }

  return {
    scanned: messages.length,
    createdCount,
    message:
      createdCount > 0
        ? `Scanned ${messages.length} email(s) and imported ${createdCount} new order(s).`
        : `Scanned ${messages.length} email(s). No new orders found.`,
  };
}

export async function createCalendarEventWithGoogle(
  ownerId: string,
  input: {
    title: string;
    date: string;
    startTime?: string;
    endTime?: string;
    allDay?: boolean;
    location?: string | null;
  }
): Promise<{ event: CalendarEventItem; syncedToGoogle: boolean }> {
  const now = new Date().toISOString();
  const id = generateId('evt');
  const allDay = Boolean(input.allDay || !input.startTime);
  const startAt = allDay ? input.date : `${input.date}T${input.startTime || '09:00'}:00`;
  const endAt = allDay ? input.date : `${input.date}T${input.endTime || input.startTime || '10:00'}:00`;

  let source: 'google' | 'local' = 'local';
  let syncedToGoogle = false;

  const accessToken = await getValidGoogleAccessToken(ownerId);
  if (accessToken) {
    try {
      const gBody = allDay
        ? {
            summary: input.title,
            location: input.location || undefined,
            start: { date: input.date },
            end: { date: input.date },
          }
        : {
            summary: input.title,
            location: input.location || undefined,
            start: { dateTime: new Date(startAt).toISOString() },
            end: { dateTime: new Date(endAt).toISOString() },
          };

      const gRes = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(gBody),
      });
      if (gRes.ok) {
        source = 'google';
        syncedToGoogle = true;
      }
    } catch {
      // keep local event if Google API unreachable
    }
  }

  db.prepare(
    `INSERT INTO calendar_events (id, owner_id, title, start_at, end_at, all_day, location, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, ownerId, input.title, startAt, endAt, allDay ? 1 : 0, input.location ?? null, source, now);

  return {
    event: {
      id,
      title: input.title,
      start: startAt,
      end: endAt,
      allDay,
      location: input.location ?? null,
      source,
    },
    syncedToGoogle,
  };
}
