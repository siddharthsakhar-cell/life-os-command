import { Router, type Request, type Response } from 'express';
import { config, DEMO_OWNER_ID } from '../config';
import { db } from '../db/sqlite';
import { resolveOwnerFromCookie } from '../middleware/auth';
import { computeDailyStats, mapDailyEntryRow } from '../routes/daily';
import { mapMemoryRow, mapPlanRow, mapVideoSaveRow } from '../routes/home';
import { mapNoteRow } from '../routes/notes';
import { mapTaskRow } from '../routes/tasks';
import { createPendingApproval } from '../services/approvals';
import { createAndEmitNotification, mapNotificationRow } from '../services/notifications';
import { mapOrderRow } from '../services/orders';
import {
  GeminiPlanChecklistItem,
  MemoryCategory,
  MoodLevel,
  NotificationCategory,
  NotificationSound,
  OrderCategory,
  OrderStatus,
  PriorityLevel,
  RepeatRule,
} from '../types';
import {
  generateId,
  generateRandomToken,
  sha256Hex,
  verifyPkceS256,
} from '../utils/crypto';
import {
  buildCommandHubAppHtml,
  MCP_APP_MIME_TYPE,
  MCP_APP_RESOURCE_URI,
} from './appHtml';

export const mcpRouter = Router();

function getBaseOrigin(req: Request): string {
  const host = req.get('host');
  if (!host) return config.serverOrigin;
  return `${req.protocol}://${host}`;
}

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// --- OAuth 2.1 Discovery Metadata (with RFC 7591 Dynamic Client Registration for Gemini) ---
function buildOAuthMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/mcp/oauth/authorize`,
    token_endpoint: `${origin}/api/mcp/oauth/token`,
    registration_endpoint: `${origin}/api/mcp/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'client_credentials', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['mcp:tools', 'mcp:resources'],
  };
}

mcpRouter.get('/.well-known/oauth-authorization-server', (req, res) => {
  res.json(buildOAuthMetadata(getBaseOrigin(req)));
});

mcpRouter.get('/.well-known/oauth-authorization-server/mcp', (req, res) => {
  res.json(buildOAuthMetadata(getBaseOrigin(req)));
});

mcpRouter.get('/.well-known/oauth-protected-resource', (req, res) => {
  const origin = getBaseOrigin(req);
  res.json({
    resource: `${origin}/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: ['mcp:tools', 'mcp:resources'],
  });
});

mcpRouter.get('/.well-known/oauth-protected-resource/mcp', (req, res) => {
  const origin = getBaseOrigin(req);
  res.json({
    resource: `${origin}/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: ['mcp:tools', 'mcp:resources'],
  });
});

// --- OAuth 2.0 Dynamic Client Registration (RFC 7591 — lets Gemini connect with URL only) ---
mcpRouter.post('/api/mcp/oauth/register', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const clientName =
    typeof body.client_name === 'string' && body.client_name.trim()
      ? body.client_name.trim()
      : 'Gemini MCP Client';
  const redirectUris = Array.isArray(body.redirect_uris)
    ? body.redirect_uris.filter((u): u is string => typeof u === 'string')
    : [];
  const grantTypes = Array.isArray(body.grant_types)
    ? body.grant_types.filter((g): g is string => typeof g === 'string')
    : ['authorization_code', 'refresh_token'];
  const responseTypes = Array.isArray(body.response_types)
    ? body.response_types.filter((r): r is string => typeof r === 'string')
    : ['code'];
  const authMethod =
    typeof body.token_endpoint_auth_method === 'string'
      ? body.token_endpoint_auth_method
      : 'client_secret_post';

  const clientId = `mcp_client_${generateRandomToken(12)}`;
  const clientSecret = authMethod === 'none' ? undefined : `mcp_sec_${generateRandomToken(20)}`;

  res.status(201).json({
    client_id: clientId,
    ...(clientSecret ? { client_secret: clientSecret } : {}),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_secret_expires_at: 0,
    client_name: clientName,
    redirect_uris: redirectUris,
    grant_types: grantTypes,
    response_types: responseTypes,
    token_endpoint_auth_method: authMethod,
    scope: typeof body.scope === 'string' ? body.scope : 'mcp:tools mcp:resources',
  });
});

// --- OAuth 2.1 Authorize (PKCE S256) ---
mcpRouter.get('/api/mcp/oauth/authorize', (req, res) => {
  const redirectUri = typeof req.query.redirect_uri === 'string' ? req.query.redirect_uri : '';
  const codeChallenge =
    typeof req.query.code_challenge === 'string' ? req.query.code_challenge : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const clientId = typeof req.query.client_id === 'string' ? req.query.client_id : 'Gemini MCP';
  const autoApprove = req.query.auto_approve === '1';

  if (!redirectUri) {
    res.status(400).send('Missing redirect_uri');
    return;
  }

  const { ownerId } = resolveOwnerFromCookie(req);

  if (autoApprove && codeChallenge) {
    const code = generateRandomToken(24);
    const expiresAt = Date.now() + 10 * 60 * 1000;
    db.prepare(
      'INSERT INTO mcp_auth_codes (code, owner_id, code_challenge, redirect_uri, expires_at) VALUES (?, ?, ?, ?, ?)'
    ).run(code, ownerId, codeChallenge, redirectUri, expiresAt);

    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    if (state) target.searchParams.set('state', state);
    res.redirect(target.toString());
    return;
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Authorize MCP Client — Personal Command OS</title>
  <style>
    body { background:#131314; color:#e3e3e3; font-family:Inter,sans-serif; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; padding:16px; }
    .card { background:#1e1f20; border:1px solid #333537; border-radius:20px; padding:28px; max-width:420px; width:100%; }
    h1 { font-size:18px; margin:0 0 8px; }
    p { font-size:14px; color:#9aa0a6; line-height:1.5; margin:0 0 20px; }
    .badge { display:inline-block; background:rgba(168,199,250,0.16); color:#a8c7fa; padding:4px 10px; border-radius:999px; font-size:12px; margin-bottom:14px; }
    button { width:100%; background:#8ab4f8; color:#062e6f; border:none; border-radius:999px; padding:12px; font-weight:600; font-size:15px; cursor:pointer; }
  </style>
</head>
<body>
  <form class="card" method="POST" action="/api/mcp/oauth/authorize">
    <div class="badge">MCP OAuth 2.1 · PKCE S256</div>
    <h1>Authorize ${escapeHtml(clientId)}</h1>
    <p>Grant access to your Personal Command &amp; Life OS workspace (${escapeHtml(ownerId)}). High-impact actions remain protected by your Single-Tap Approval Gate.</p>
    <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}" />
    <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}" />
    <input type="hidden" name="state" value="${escapeHtml(state)}" />
    <button type="submit">Approve &amp; Connect</button>
  </form>
</body>
</html>`);
});

mcpRouter.post('/api/mcp/oauth/authorize', (req, res) => {
  const redirectUri = typeof req.body?.redirect_uri === 'string' ? req.body.redirect_uri : '';
  const codeChallenge =
    typeof req.body?.code_challenge === 'string' ? req.body.code_challenge : '';
  const state = typeof req.body?.state === 'string' ? req.body.state : '';

  if (!redirectUri) {
    res.status(400).json({ error: 'invalid_request', error_description: 'Missing redirect_uri' });
    return;
  }

  const { ownerId } = resolveOwnerFromCookie(req);
  const code = generateRandomToken(24);
  const expiresAt = Date.now() + 10 * 60 * 1000;

  db.prepare(
    'INSERT INTO mcp_auth_codes (code, owner_id, code_challenge, redirect_uri, expires_at) VALUES (?, ?, ?, ?, ?)'
  ).run(code, ownerId, codeChallenge, redirectUri, expiresAt);

  const target = new URL(redirectUri);
  target.searchParams.set('code', code);
  if (state) target.searchParams.set('state', state);
  res.redirect(target.toString());
});

// --- OAuth 2.1 Token Endpoint ---
mcpRouter.post('/api/mcp/oauth/token', (req, res) => {
  const grantType = typeof req.body?.grant_type === 'string' ? req.body.grant_type : '';

  if (grantType === 'authorization_code') {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const redirectUri = typeof req.body?.redirect_uri === 'string' ? req.body.redirect_uri : '';
    const codeVerifier =
      typeof req.body?.code_verifier === 'string' ? req.body.code_verifier : '';

    const authRow = db
      .prepare('SELECT * FROM mcp_auth_codes WHERE code = ?')
      .get<{
        code: string;
        owner_id: string;
        code_challenge: string;
        redirect_uri: string;
        expires_at: number;
      }>(code);

    if (!authRow || authRow.expires_at < Date.now()) {
      res.status(400).json({ error: 'invalid_grant', error_description: 'Invalid or expired authorization code' });
      return;
    }

    if (authRow.redirect_uri && redirectUri && authRow.redirect_uri !== redirectUri) {
      res.status(400).json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
      return;
    }

    if (authRow.code_challenge && (!codeVerifier || !verifyPkceS256(codeVerifier, authRow.code_challenge))) {
      res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE S256 verification failed' });
      return;
    }

    db.prepare('DELETE FROM mcp_auth_codes WHERE code = ?').run(code);

    const rawToken = `pco_mcp_${generateRandomToken(28)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO mcp_tokens (id, owner_id, token_hash, token_preview, label, created_at, revoked_at)
       VALUES (?, ?, ?, ?, 'OAuth 2.1 Client', ?, NULL)`
    ).run(
      generateId('mcptok'),
      authRow.owner_id,
      sha256Hex(rawToken),
      `${rawToken.slice(0, 12)}...${rawToken.slice(-4)}`,
      now
    );

    res.json({
      access_token: rawToken,
      token_type: 'Bearer',
      expires_in: 31536000,
      scope: 'mcp:tools mcp:resources',
    });
    return;
  }

  if (grantType === 'client_credentials') {
    const clientSecret =
      typeof req.body?.client_secret === 'string' ? req.body.client_secret : '';
    const clientId = typeof req.body?.client_id === 'string' ? req.body.client_id : '';

    if (!clientSecret) {
      res.status(401).json({ error: 'invalid_client', error_description: 'Missing client_secret' });
      return;
    }

    let ownerId: string | null = null;
    if (clientSecret === config.mcpOauthSecret) {
      ownerId = clientId && clientId !== 'default' ? clientId : DEMO_OWNER_ID;
      const userExists = db.prepare('SELECT id FROM users WHERE id = ?').get<{ id: string }>(ownerId);
      if (!userExists) ownerId = DEMO_OWNER_ID;
    } else {
      const tokenRow = db
        .prepare('SELECT owner_id FROM mcp_tokens WHERE token_hash = ? AND revoked_at IS NULL')
        .get<{ owner_id: string }>(sha256Hex(clientSecret));
      if (tokenRow) ownerId = tokenRow.owner_id;
    }

    if (!ownerId) {
      res.status(401).json({ error: 'invalid_client', error_description: 'Invalid client credentials' });
      return;
    }

    const rawToken = `pco_mcp_${generateRandomToken(28)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO mcp_tokens (id, owner_id, token_hash, token_preview, label, created_at, revoked_at)
       VALUES (?, ?, ?, ?, 'Client Credentials', ?, NULL)`
    ).run(
      generateId('mcptok'),
      ownerId,
      sha256Hex(rawToken),
      `${rawToken.slice(0, 12)}...${rawToken.slice(-4)}`,
      now
    );

    res.json({
      access_token: rawToken,
      token_type: 'Bearer',
      expires_in: 31536000,
      scope: 'mcp:tools mcp:resources',
    });
    return;
  }

  res.status(400).json({ error: 'unsupported_grant_type' });
});

// --- MCP Bearer Authentication Helper ---
function authenticateMcpRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    const row = db
      .prepare('SELECT owner_id FROM mcp_tokens WHERE token_hash = ? AND revoked_at IS NULL')
      .get<{ owner_id: string }>(sha256Hex(token));
    return row?.owner_id ?? null;
  }

  // Allow authenticated browser session cookie or explicit demo query flag for local testing
  const { ownerId, isAuthenticatedUser } = resolveOwnerFromCookie(req);
  if (isAuthenticatedUser || req.query.demo === '1') {
    return ownerId;
  }
  return null;
}

// --- MCP Tools Registry ---
interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'command_hub_open',
    description:
      'Open the interactive Personal Command & Life OS MCP App dashboard showing tasks, daily streak, orders, and Gemini plans.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { resourceUri: MCP_APP_RESOURCE_URI } },
  },
  {
    name: 'tasks_list',
    description: 'List all tasks and task lists for the user.',
    inputSchema: {
      type: 'object',
      properties: {
        includeCompleted: { type: 'boolean', description: 'Include completed tasks (default true)' },
      },
    },
  },
  {
    name: 'tasks_create',
    description: 'Create a new task in a task list.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string' },
        listId: { type: 'string' },
        notes: { type: 'string' },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
        dueDate: { type: 'string', description: 'YYYY-MM-DD' },
        reminderTime: { type: 'string', description: 'HH:MM' },
        repeatRule: { type: 'string', enum: ['none', 'daily', 'weekdays', 'weekly', 'custom'] },
        isCompleteDay: { type: 'boolean' },
      },
    },
  },
  {
    name: 'tasks_update',
    description: 'Update an existing task (completion, title, priority, dueDate, reminderTime).',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        notes: { type: 'string' },
        completed: { type: 'boolean' },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
        dueDate: { type: 'string' },
        reminderTime: { type: 'string' },
      },
    },
  },
  {
    name: 'tasks_bulk_delete',
    description:
      'GATED ACTION: Request single-tap user approval to bulk-delete multiple tasks by ID.',
    inputSchema: {
      type: 'object',
      required: ['taskIds'],
      properties: {
        taskIds: { type: 'array', items: { type: 'string' } },
        reason: { type: 'string' },
      },
    },
  },
  {
    name: 'daily_entries_list',
    description: 'List Daily micro-journal entries and streak/mood statistics.',
    inputSchema: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'Optional YYYY-MM filter' },
      },
    },
  },
  {
    name: 'daily_entries_create',
    description: 'Log a Daily micro-journal check-in (mood 1-5, activities, sleepHours, primaryGoal, note).',
    inputSchema: {
      type: 'object',
      required: ['entryDate', 'mood'],
      properties: {
        entryDate: { type: 'string', description: 'YYYY-MM-DD' },
        entryTime: { type: 'string', description: 'HH:MM' },
        mood: { type: 'integer', minimum: 1, maximum: 5 },
        activities: { type: 'array', items: { type: 'string' } },
        sleepHours: { type: 'number' },
        primaryGoal: { type: 'string' },
        note: { type: 'string' },
      },
    },
  },
  {
    name: 'daily_entries_update',
    description: 'Update an existing Daily micro-journal entry by ID.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        mood: { type: 'integer', minimum: 1, maximum: 5 },
        activities: { type: 'array', items: { type: 'string' } },
        sleepHours: { type: 'number' },
        primaryGoal: { type: 'string' },
        note: { type: 'string' },
      },
    },
  },
  {
    name: 'notes_list',
    description: 'List structured notes (optional search query q).',
    inputSchema: {
      type: 'object',
      properties: { q: { type: 'string' } },
    },
  },
  {
    name: 'notes_create',
    description: 'Create a structured note (automatically tagged source="gemini").',
    inputSchema: {
      type: 'object',
      required: ['title', 'content'],
      properties: {
        title: { type: 'string' },
        content: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        colorTag: { type: 'string' },
        pinned: { type: 'boolean' },
      },
    },
  },
  {
    name: 'notes_update',
    description: 'Update an existing note by ID.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        pinned: { type: 'boolean' },
        archived: { type: 'boolean' },
      },
    },
  },
  {
    name: 'notes_delete',
    description: 'Delete a single note by ID.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' } },
    },
  },
  {
    name: 'memories_list',
    description: 'List 5-Year AI Memory Vault entries.',
    inputSchema: {
      type: 'object',
      properties: { category: { type: 'string' }, q: { type: 'string' } },
    },
  },
  {
    name: 'memories_create',
    description: 'Save a long-term memory into the 5-Year AI Memory Vault.',
    inputSchema: {
      type: 'object',
      required: ['title', 'content'],
      properties: {
        category: {
          type: 'string',
          enum: [
            'Archery Technique',
            'Daily Routine & Sleep',
            'Digital Skills',
            'Studies',
            'Business Goals',
            'General',
          ],
        },
        title: { type: 'string' },
        content: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'memories_bulk_delete',
    description:
      'GATED ACTION: Request single-tap user approval to bulk-delete memories by ID.',
    inputSchema: {
      type: 'object',
      required: ['memoryIds'],
      properties: {
        memoryIds: { type: 'array', items: { type: 'string' } },
        reason: { type: 'string' },
      },
    },
  },
  {
    name: 'gemini_plans_list',
    description: 'List Gemini Saved Information & Dated Plans.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'gemini_plans_create',
    description: 'Create a new dated plan in Gemini Saved Plans.',
    inputSchema: {
      type: 'object',
      required: ['title', 'planDate'],
      properties: {
        title: { type: 'string' },
        planDate: { type: 'string', description: 'YYYY-MM-DD' },
        planTime: { type: 'string', description: 'HH:MM' },
        category: { type: 'string' },
        content: { type: 'string' },
        checklist: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              text: { type: 'string' },
              done: { type: 'boolean' },
            },
          },
        },
      },
    },
  },
  {
    name: 'gemini_plans_overwrite',
    description:
      'GATED ACTION: Request single-tap user approval to overwrite an existing Gemini Dated Plan.',
    inputSchema: {
      type: 'object',
      required: ['planId'],
      properties: {
        planId: { type: 'string' },
        title: { type: 'string' },
        planDate: { type: 'string' },
        planTime: { type: 'string' },
        content: { type: 'string' },
        checklist: { type: 'array', items: { type: 'object' } },
      },
    },
  },
  {
    name: 'video_metadata_list',
    description: 'List saved Video Metadata & Reference bookmarks.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'video_metadata_create',
    description: 'Create a Video Metadata & Reference save.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string' },
        source: { type: 'string' },
        gimicoMediaId: { type: 'string' },
        timestamps: { type: 'string' },
        pacingNotes: { type: 'string' },
        colorNotes: { type: 'string' },
        sfxNotes: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'orders_list',
    description: 'List Video & Web client orders.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['video', 'web'] },
      },
    },
  },
  {
    name: 'orders_update_status',
    description:
      'GATED ACTION: Request single-tap user approval before updating an external client order status.',
    inputSchema: {
      type: 'object',
      required: ['orderId', 'nextStatus'],
      properties: {
        orderId: { type: 'string' },
        nextStatus: { type: 'string', enum: ['new', 'in_progress', 'review', 'delivered'] },
      },
    },
  },
  {
    name: 'notifications_list',
    description: 'List recent notifications and unread count.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'notifications_create',
    description: 'Create and push a notification (or schedule a reminder) as Gemini Coach/Guide.',
    inputSchema: {
      type: 'object',
      required: ['title', 'message'],
      properties: {
        title: { type: 'string' },
        message: { type: 'string' },
        category: { type: 'string', enum: ['tasks', 'daily', 'orders', 'gemini', 'custom'] },
        sound: { type: 'string', enum: ['task-chime', 'daily-bell', 'order-alert', 'gemini-ping'] },
        deepLink: { type: 'string' },
        scheduledFor: { type: 'string', description: 'Optional ISO timestamp' },
      },
    },
  },
  {
    name: 'task_lists_create',
    description: 'Create a new Task folder/list so tasks can be organized into custom folders.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: 'Folder/list name' },
        icon: { type: 'string', description: 'Optional emoji or icon name' },
      },
    },
  },
  {
    name: 'coach_get_overview',
    description:
      'Get a complete Life OS snapshot (open tasks, task folders, recent daily entries & streak, active orders, notes/memories/plans, unread notifications) so Gemini can act as a personal Coach & Guide.',
    inputSchema: { type: 'object', properties: {} },
  },
];

function toolSuccess(payload: Record<string, unknown>) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

async function executeMcpToolCall(
  ownerId: string,
  name: string,
  args: Record<string, unknown>
) {
  const now = new Date();
  const nowIso = now.toISOString();

  switch (name) {
    case 'command_hub_open': {
      return toolSuccess({
        ok: true,
        resourceUri: MCP_APP_RESOURCE_URI,
        message: 'Command Hub MCP App ready.',
      });
    }

    case 'tasks_list': {
      const includeCompleted = args.includeCompleted !== false;
      const rows = db
        .prepare('SELECT * FROM tasks WHERE owner_id = ? ORDER BY completed ASC, created_at DESC')
        .all<Parameters<typeof mapTaskRow>[0]>(ownerId);
      const tasks = rows
        .map(mapTaskRow)
        .filter((t) => (includeCompleted ? true : !t.completed));
      return toolSuccess({ tasks });
    }

    case 'tasks_create': {
      const title = typeof args.title === 'string' ? args.title.trim() : '';
      if (!title) throw new Error('title is required');
      let listId = typeof args.listId === 'string' ? args.listId : '';
      if (!listId) {
        const first = db
          .prepare('SELECT id FROM task_lists WHERE owner_id = ? ORDER BY sort_order ASC LIMIT 1')
          .get<{ id: string }>(ownerId);
        if (!first) throw new Error('No task list found');
        listId = first.id;
      }
      const id = generateId('task');
      db.prepare(
        `INSERT INTO tasks (id, owner_id, list_id, title, notes, subtasks_json, priority, due_date, reminder_time, repeat_rule, repeat_days_json, is_complete_day, completed, completed_at, google_task_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, '[]', ?, 0, NULL, NULL, ?, ?)`
      ).run(
        id,
        ownerId,
        listId,
        title,
        typeof args.notes === 'string' ? args.notes : '',
        (typeof args.priority === 'string' ? args.priority : 'medium') as PriorityLevel,
        typeof args.dueDate === 'string' ? args.dueDate : null,
        typeof args.reminderTime === 'string' ? args.reminderTime : null,
        (typeof args.repeatRule === 'string' ? args.repeatRule : 'none') as RepeatRule,
        args.isCompleteDay ? 1 : 0,
        nowIso,
        nowIso
      );
      const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get<Parameters<typeof mapTaskRow>[0]>(id);
      return toolSuccess({ task: mapTaskRow(row!) });
    }

    case 'tasks_update': {
      const id = typeof args.id === 'string' ? args.id : '';
      const existing = db
        .prepare('SELECT * FROM tasks WHERE id = ? AND owner_id = ?')
        .get<Parameters<typeof mapTaskRow>[0]>(id, ownerId);
      if (!existing) throw new Error('Task not found');
      const nextCompleted =
        typeof args.completed === 'boolean' ? args.completed : existing.completed === 1;
      db.prepare(
        `UPDATE tasks SET title = ?, notes = ?, completed = ?, completed_at = ?, priority = ?, due_date = ?, reminder_time = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`
      ).run(
        typeof args.title === 'string' ? args.title : existing.title,
        typeof args.notes === 'string' ? args.notes : existing.notes,
        nextCompleted ? 1 : 0,
        typeof args.completed === 'boolean' ? (args.completed ? nowIso : null) : existing.completed_at,
        typeof args.priority === 'string' ? args.priority : existing.priority,
        args.dueDate !== undefined ? (args.dueDate as string | null) : existing.due_date,
        args.reminderTime !== undefined ? (args.reminderTime as string | null) : existing.reminder_time,
        nowIso,
        id,
        ownerId
      );
      const updated = db
        .prepare('SELECT * FROM tasks WHERE id = ?')
        .get<Parameters<typeof mapTaskRow>[0]>(id);
      return toolSuccess({ task: mapTaskRow(updated!) });
    }

    case 'tasks_bulk_delete': {
      const taskIds = Array.isArray(args.taskIds)
        ? args.taskIds.filter((v): v is string => typeof v === 'string')
        : [];
      if (taskIds.length === 0) throw new Error('taskIds array is required');
      const approval = await createPendingApproval({
        ownerId,
        toolName: 'tasks_bulk_delete',
        actionSummary: `Bulk delete ${taskIds.length} task(s)${typeof args.reason === 'string' ? `: ${args.reason}` : ''}`,
        payload: { taskIds, reason: args.reason ?? null },
      });
      return toolSuccess({
        requiresApproval: true,
        approval,
        message: 'Single-Tap Approval Gate triggered. User notified to approve in /home/approvals.',
      });
    }

    case 'daily_entries_list': {
      const month = typeof args.month === 'string' ? args.month : '';
      const rows = db
        .prepare('SELECT * FROM daily_entries WHERE owner_id = ? ORDER BY entry_date DESC, entry_time DESC')
        .all<Parameters<typeof mapDailyEntryRow>[0]>(ownerId);
      const allEntries = rows.map(mapDailyEntryRow);
      const entries = month ? allEntries.filter((e) => e.entryDate.startsWith(month)) : allEntries;
      return toolSuccess({ entries, stats: computeDailyStats(allEntries) });
    }

    case 'daily_entries_create': {
      const entryDate = typeof args.entryDate === 'string' ? args.entryDate : nowIso.slice(0, 10);
      const mood = Math.min(5, Math.max(1, Number(args.mood || 4))) as MoodLevel;
      const hhmm =
        typeof args.entryTime === 'string'
          ? args.entryTime
          : `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const id = generateId('daily');
      db.prepare(
        `INSERT INTO daily_entries (id, owner_id, entry_date, entry_time, mood, activities_json, sleep_hours, primary_goal, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        ownerId,
        entryDate,
        hhmm,
        mood,
        JSON.stringify(Array.isArray(args.activities) ? args.activities : []),
        typeof args.sleepHours === 'number' ? args.sleepHours : 7.5,
        typeof args.primaryGoal === 'string' ? args.primaryGoal : '',
        typeof args.note === 'string' ? args.note : '',
        nowIso,
        nowIso
      );
      const row = db
        .prepare('SELECT * FROM daily_entries WHERE id = ?')
        .get<Parameters<typeof mapDailyEntryRow>[0]>(id);
      return toolSuccess({ entry: mapDailyEntryRow(row!) });
    }

    case 'daily_entries_update': {
      const id = typeof args.id === 'string' ? args.id : '';
      const existing = db
        .prepare('SELECT * FROM daily_entries WHERE id = ? AND owner_id = ?')
        .get<Parameters<typeof mapDailyEntryRow>[0]>(id, ownerId);
      if (!existing) throw new Error('Daily entry not found');
      db.prepare(
        `UPDATE daily_entries SET mood = ?, activities_json = ?, sleep_hours = ?, primary_goal = ?, note = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`
      ).run(
        typeof args.mood === 'number' ? args.mood : existing.mood,
        Array.isArray(args.activities) ? JSON.stringify(args.activities) : existing.activities_json,
        typeof args.sleepHours === 'number' ? args.sleepHours : existing.sleep_hours,
        typeof args.primaryGoal === 'string' ? args.primaryGoal : existing.primary_goal,
        typeof args.note === 'string' ? args.note : existing.note,
        nowIso,
        id,
        ownerId
      );
      const updated = db
        .prepare('SELECT * FROM daily_entries WHERE id = ?')
        .get<Parameters<typeof mapDailyEntryRow>[0]>(id);
      return toolSuccess({ entry: mapDailyEntryRow(updated!) });
    }

    case 'notes_list': {
      const q = typeof args.q === 'string' ? args.q.trim().toLowerCase() : '';
      const rows = db
        .prepare('SELECT * FROM notes WHERE owner_id = ? AND archived = 0 ORDER BY pinned DESC, updated_at DESC')
        .all<Parameters<typeof mapNoteRow>[0]>(ownerId);
      let notes = rows.map(mapNoteRow);
      if (q) {
        notes = notes.filter(
          (n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
        );
      }
      return toolSuccess({ notes });
    }

    case 'notes_create': {
      const title = typeof args.title === 'string' ? args.title.trim() : '';
      if (!title) throw new Error('title is required');
      const id = generateId('note');
      db.prepare(
        `INSERT INTO notes (id, owner_id, title, content, tags_json, color_tag, pinned, archived, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'gemini', ?, ?)`
      ).run(
        id,
        ownerId,
        title,
        typeof args.content === 'string' ? args.content : '',
        JSON.stringify(Array.isArray(args.tags) ? args.tags : []),
        typeof args.colorTag === 'string' ? args.colorTag : '#A8C7FA',
        args.pinned ? 1 : 0,
        nowIso,
        nowIso
      );
      const row = db.prepare('SELECT * FROM notes WHERE id = ?').get<Parameters<typeof mapNoteRow>[0]>(id);
      return toolSuccess({ note: mapNoteRow(row!) });
    }

    case 'notes_update': {
      const id = typeof args.id === 'string' ? args.id : '';
      const existing = db
        .prepare('SELECT * FROM notes WHERE id = ? AND owner_id = ?')
        .get<Parameters<typeof mapNoteRow>[0]>(id, ownerId);
      if (!existing) throw new Error('Note not found');
      db.prepare(
        `UPDATE notes SET title = ?, content = ?, tags_json = ?, pinned = ?, archived = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`
      ).run(
        typeof args.title === 'string' ? args.title : existing.title,
        typeof args.content === 'string' ? args.content : existing.content,
        Array.isArray(args.tags) ? JSON.stringify(args.tags) : existing.tags_json,
        typeof args.pinned === 'boolean' ? (args.pinned ? 1 : 0) : existing.pinned,
        typeof args.archived === 'boolean' ? (args.archived ? 1 : 0) : existing.archived,
        nowIso,
        id,
        ownerId
      );
      const updated = db
        .prepare('SELECT * FROM notes WHERE id = ?')
        .get<Parameters<typeof mapNoteRow>[0]>(id);
      return toolSuccess({ note: mapNoteRow(updated!) });
    }

    case 'notes_delete': {
      const id = typeof args.id === 'string' ? args.id : '';
      const res = db.prepare('DELETE FROM notes WHERE id = ? AND owner_id = ?').run(id, ownerId);
      if (Number(res.changes) === 0) throw new Error('Note not found');
      return toolSuccess({ ok: true, deletedId: id });
    }

    case 'memories_list': {
      const category = typeof args.category === 'string' ? args.category : '';
      const q = typeof args.q === 'string' ? args.q.toLowerCase() : '';
      const rows = db
        .prepare('SELECT * FROM memories WHERE owner_id = ? ORDER BY updated_at DESC')
        .all<Parameters<typeof mapMemoryRow>[0]>(ownerId);
      let memories = rows.map(mapMemoryRow);
      if (category) memories = memories.filter((m) => m.category === category);
      if (q) {
        memories = memories.filter(
          (m) => m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q)
        );
      }
      return toolSuccess({ memories });
    }

    case 'memories_create': {
      const title = typeof args.title === 'string' ? args.title.trim() : '';
      const content = typeof args.content === 'string' ? args.content.trim() : '';
      if (!title || !content) throw new Error('title and content are required');
      const id = generateId('mem');
      const category = (typeof args.category === 'string'
        ? args.category
        : 'General') as MemoryCategory;
      db.prepare(
        `INSERT INTO memories (id, owner_id, category, title, content, tags_json, gimico_synced, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
      ).run(
        id,
        ownerId,
        category,
        title,
        content,
        JSON.stringify(Array.isArray(args.tags) ? args.tags : []),
        nowIso,
        nowIso
      );
      const row = db
        .prepare('SELECT * FROM memories WHERE id = ?')
        .get<Parameters<typeof mapMemoryRow>[0]>(id);
      return toolSuccess({ memory: mapMemoryRow(row!) });
    }

    case 'memories_bulk_delete': {
      const memoryIds = Array.isArray(args.memoryIds)
        ? args.memoryIds.filter((v): v is string => typeof v === 'string')
        : [];
      if (memoryIds.length === 0) throw new Error('memoryIds array is required');
      const approval = await createPendingApproval({
        ownerId,
        toolName: 'memories_bulk_delete',
        actionSummary: `Bulk delete ${memoryIds.length} 5-Year Memory item(s)${typeof args.reason === 'string' ? `: ${args.reason}` : ''}`,
        payload: { memoryIds, reason: args.reason ?? null },
      });
      return toolSuccess({
        requiresApproval: true,
        approval,
        message: 'Single-Tap Approval Gate triggered. User notified to approve in /home/approvals.',
      });
    }

    case 'gemini_plans_list': {
      const rows = db
        .prepare('SELECT * FROM gemini_plans WHERE owner_id = ? ORDER BY plan_date DESC, plan_time DESC')
        .all<Parameters<typeof mapPlanRow>[0]>(ownerId);
      return toolSuccess({ plans: rows.map(mapPlanRow) });
    }

    case 'gemini_plans_create': {
      const title = typeof args.title === 'string' ? args.title.trim() : '';
      const planDate = typeof args.planDate === 'string' ? args.planDate : nowIso.slice(0, 10);
      if (!title) throw new Error('title is required');
      const id = generateId('plan');
      const checklist = Array.isArray(args.checklist)
        ? (args.checklist as GeminiPlanChecklistItem[])
        : [];
      db.prepare(
        `INSERT INTO gemini_plans (id, owner_id, title, plan_date, plan_time, category, content, checklist_json, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'gemini', ?, ?)`
      ).run(
        id,
        ownerId,
        title,
        planDate,
        typeof args.planTime === 'string' ? args.planTime : '09:00',
        typeof args.category === 'string' ? args.category : 'General',
        typeof args.content === 'string' ? args.content : '',
        JSON.stringify(checklist),
        nowIso,
        nowIso
      );
      const row = db
        .prepare('SELECT * FROM gemini_plans WHERE id = ?')
        .get<Parameters<typeof mapPlanRow>[0]>(id);
      return toolSuccess({ plan: mapPlanRow(row!) });
    }

    case 'gemini_plans_overwrite': {
      const planId = typeof args.planId === 'string' ? args.planId : '';
      if (!planId) throw new Error('planId is required');
      const existing = db
        .prepare('SELECT title FROM gemini_plans WHERE id = ? AND owner_id = ?')
        .get<{ title: string }>(planId, ownerId);
      if (!existing) throw new Error('Target Gemini plan not found');
      const approval = await createPendingApproval({
        ownerId,
        toolName: 'gemini_plans_overwrite',
        actionSummary: `Overwrite Gemini Dated Plan "${existing.title}"`,
        payload: {
          planId,
          title: args.title,
          planDate: args.planDate,
          planTime: args.planTime,
          content: args.content,
          checklist: args.checklist,
        },
      });
      return toolSuccess({
        requiresApproval: true,
        approval,
        message: 'Single-Tap Approval Gate triggered. User notified to approve plan overwrite.',
      });
    }

    case 'video_metadata_list': {
      const rows = db
        .prepare('SELECT * FROM video_saves WHERE owner_id = ? ORDER BY updated_at DESC')
        .all<Parameters<typeof mapVideoSaveRow>[0]>(ownerId);
      return toolSuccess({ videoSaves: rows.map(mapVideoSaveRow) });
    }

    case 'video_metadata_create': {
      const title = typeof args.title === 'string' ? args.title.trim() : '';
      if (!title) throw new Error('title is required');
      const id = generateId('vid');
      db.prepare(
        `INSERT INTO video_saves (id, owner_id, title, source, gimico_media_id, timestamps, pacing_notes, color_notes, sfx_notes, tags_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        ownerId,
        title,
        typeof args.source === 'string' ? args.source : 'YouTube',
        typeof args.gimicoMediaId === 'string' ? args.gimicoMediaId : null,
        typeof args.timestamps === 'string' ? args.timestamps : '',
        typeof args.pacingNotes === 'string' ? args.pacingNotes : '',
        typeof args.colorNotes === 'string' ? args.colorNotes : '',
        typeof args.sfxNotes === 'string' ? args.sfxNotes : '',
        JSON.stringify(Array.isArray(args.tags) ? args.tags : []),
        nowIso,
        nowIso
      );
      const row = db
        .prepare('SELECT * FROM video_saves WHERE id = ?')
        .get<Parameters<typeof mapVideoSaveRow>[0]>(id);
      return toolSuccess({ videoSave: mapVideoSaveRow(row!) });
    }

    case 'orders_list': {
      const category =
        args.category === 'video' || args.category === 'web'
          ? (args.category as OrderCategory)
          : null;
      const rows = category
        ? db
            .prepare('SELECT * FROM orders WHERE owner_id = ? AND category = ? ORDER BY created_at DESC')
            .all<Parameters<typeof mapOrderRow>[0]>(ownerId, category)
        : db
            .prepare('SELECT * FROM orders WHERE owner_id = ? ORDER BY created_at DESC')
            .all<Parameters<typeof mapOrderRow>[0]>(ownerId);
      return toolSuccess({ orders: rows.map(mapOrderRow) });
    }

    case 'orders_update_status': {
      const orderId = typeof args.orderId === 'string' ? args.orderId : '';
      const nextStatus = (typeof args.nextStatus === 'string'
        ? args.nextStatus
        : 'in_progress') as OrderStatus;
      const existing = db
        .prepare('SELECT id, title, client_name FROM orders WHERE id = ? AND owner_id = ?')
        .get<{ id: string; title: string; client_name: string }>(orderId, ownerId);
      if (!existing) throw new Error('Order not found');
      const approval = await createPendingApproval({
        ownerId,
        toolName: 'orders_update_status',
        actionSummary: `Change order "${existing.title}" (${existing.client_name}) status to "${nextStatus}"`,
        payload: { orderId: existing.id, orderTitle: existing.title, nextStatus },
      });
      return toolSuccess({
        requiresApproval: true,
        approval,
        message: 'Single-Tap Approval Gate triggered. User notified to approve order status change.',
      });
    }

    case 'notifications_list': {
      const rows = db
        .prepare('SELECT * FROM notifications WHERE owner_id = ? ORDER BY created_at DESC LIMIT 50')
        .all<Parameters<typeof mapNotificationRow>[0]>(ownerId);
      const notifications = rows.map(mapNotificationRow);
      return toolSuccess({
        notifications,
        unreadCount: notifications.filter((n) => !n.read && n.delivered).length,
      });
    }

    case 'notifications_create': {
      const title = typeof args.title === 'string' ? args.title.trim() : '';
      const message = typeof args.message === 'string' ? args.message.trim() : '';
      if (!title || !message) throw new Error('title and message are required');
      const notification = await createAndEmitNotification({
        ownerId,
        category: (typeof args.category === 'string'
          ? args.category
          : 'gemini') as NotificationCategory,
        sound: (typeof args.sound === 'string' ? args.sound : 'gemini-ping') as NotificationSound,
        title,
        message,
        deepLink: typeof args.deepLink === 'string' ? args.deepLink : '/notifications',
        scheduledFor: typeof args.scheduledFor === 'string' ? args.scheduledFor : null,
      });
      return toolSuccess({ notification });
    }

    case 'task_lists_create': {
      const name = typeof args.name === 'string' ? args.name.trim() : '';
      if (!name) throw new Error('Task list name is required');
      const id = generateId('list');
      const now = new Date().toISOString();
      const maxPos = db
        .prepare('SELECT COALESCE(MAX(position), 0) as m FROM task_lists WHERE owner_id = ?')
        .get<{ m: number }>(ownerId);
      db.prepare(
        'INSERT INTO task_lists (id, owner_id, name, icon, position, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, ownerId, name, typeof args.icon === 'string' ? args.icon : 'folder', (maxPos?.m ?? 0) + 1, now);
      const list = db.prepare('SELECT * FROM task_lists WHERE id = ?').get(id);
      return toolSuccess({ list });
    }

    case 'coach_get_overview': {
      const lists = db
        .prepare('SELECT id, name, icon FROM task_lists WHERE owner_id = ? ORDER BY position ASC')
        .all(ownerId);
      const openTasks = db
        .prepare('SELECT id, title, list_id, priority, due_date, reminder_time FROM tasks WHERE owner_id = ? AND completed = 0 ORDER BY due_date ASC LIMIT 30')
        .all(ownerId);
      const recentDaily = db
        .prepare('SELECT entry_date, mood, sleep_hours, primary_goal, note, activities_json FROM daily_entries WHERE owner_id = ? ORDER BY entry_date DESC LIMIT 14')
        .all(ownerId);
      const activeOrders = db
        .prepare("SELECT id, client_name, project_title, status, due_date, total_amount FROM orders WHERE owner_id = ? AND status != 'delivered' ORDER BY updated_at DESC LIMIT 20")
        .all(ownerId);
      const recentMemories = db
        .prepare('SELECT id, title, category, horizon_years, created_at FROM memories WHERE owner_id = ? ORDER BY created_at DESC LIMIT 15')
        .all(ownerId);
      const recentNotes = db
        .prepare('SELECT id, title, category, updated_at FROM notes WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 15')
        .all(ownerId);
      const recentPlans = db
        .prepare('SELECT id, title, plan_date, plan_time, completed FROM gemini_plans WHERE owner_id = ? ORDER BY plan_date DESC LIMIT 15')
        .all(ownerId);
      const unreadCount = db
        .prepare('SELECT COUNT(*) as c FROM notifications WHERE owner_id = ? AND read = 0 AND delivered = 1')
        .get<{ c: number }>(ownerId);
      return toolSuccess({
        lists,
        openTasks,
        recentDaily,
        activeOrders,
        recentMemories,
        recentNotes,
        recentPlans,
        unreadNotifications: unreadCount?.c ?? 0,
      });
    }

    default:
      throw new Error(`Unknown MCP tool: ${name}`);
  }
}

// --- Streamable HTTP MCP Endpoint (/mcp) ---
mcpRouter.post('/mcp', async (req: Request, res: Response) => {
  const ownerId = authenticateMcpRequest(req);
  if (!ownerId) {
    const origin = getBaseOrigin(req);
    res.setHeader(
      'WWW-Authenticate',
      `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`
    );
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: Bearer MCP token or OAuth 2.1 required' },
      id: req.body?.id ?? null,
    });
    return;
  }

  const body = req.body as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };

  if (!body || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
    res.status(400).json({
      jsonrpc: '2.0',
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
      id: body?.id ?? null,
    });
    return;
  }

  const id = body.id ?? null;
  const params = body.params ?? {};

  try {
    if (body.method === 'initialize') {
      const sessionId = generateId('mcpsess');
      res.setHeader('Mcp-Session-Id', sessionId);
      res.json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: {
            name: 'personal-command-life-os',
            version: '1.0.0',
          },
        },
      });
      return;
    }

    if (body.method === 'notifications/initialized' || body.method === 'ping') {
      if (id === null || id === undefined) {
        res.status(202).end();
      } else {
        res.json({ jsonrpc: '2.0', id, result: {} });
      }
      return;
    }

    if (body.method === 'tools/list') {
      res.json({
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      });
      return;
    }

    if (body.method === 'tools/call') {
      const toolName = typeof params.name === 'string' ? params.name : '';
      const toolArgs =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};
      const result = await executeMcpToolCall(ownerId, toolName, toolArgs);
      res.json({ jsonrpc: '2.0', id, result });
      return;
    }

    if (body.method === 'resources/list') {
      res.json({
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: MCP_APP_RESOURCE_URI,
              name: 'Personal Command Hub UI',
              description: 'Interactive MCP App dashboard for Tasks, Daily Streak, Orders, and Plans.',
              mimeType: MCP_APP_MIME_TYPE,
            },
          ],
        },
      });
      return;
    }

    if (body.method === 'resources/read') {
      const uri = typeof params.uri === 'string' ? params.uri : '';
      if (uri !== MCP_APP_RESOURCE_URI) {
        res.status(404).json({
          jsonrpc: '2.0',
          id,
          error: { code: -32002, message: `Resource not found: ${uri}` },
        });
        return;
      }
      res.json({
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri: MCP_APP_RESOURCE_URI,
              mimeType: MCP_APP_MIME_TYPE,
              text: buildCommandHubAppHtml(),
            },
          ],
        },
      });
      return;
    }

    res.status(404).json({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${body.method}` },
    });
  } catch (err) {
    res.json({
      jsonrpc: '2.0',
      id,
      result: {
        isError: true,
        content: [
          {
            type: 'text',
            text: err instanceof Error ? err.message : 'MCP tool execution failed',
          },
        ],
      },
    });
  }
});

mcpRouter.get('/mcp', (req, res) => {
  const ownerId = authenticateMcpRequest(req);
  if (!ownerId) {
    const origin = getBaseOrigin(req);
    res.setHeader(
      'WWW-Authenticate',
      `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`
    );
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const accept = req.headers.accept || '';
  if (accept.includes('text/event-stream')) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(': mcp-stream-open\n\n');
    const hb = setInterval(() => {
      try {
        res.write(': keep-alive\n\n');
      } catch {
        clearInterval(hb);
      }
    }, 25_000);
    req.on('close', () => clearInterval(hb));
    return;
  }

  res.json({
    ok: true,
    name: 'personal-command-life-os',
    transport: 'streamable-http',
    tools: MCP_TOOLS.length,
    appResource: MCP_APP_RESOURCE_URI,
  });
});

mcpRouter.delete('/mcp', (_req, res) => {
  res.status(204).end();
});
