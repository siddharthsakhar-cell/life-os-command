import { Router } from 'express';
import { z } from 'zod';
import { config, DEMO_OWNER_ID } from '../config';
import { db } from '../db/sqlite';
import type { AuthenticatedRequest } from '../middleware/auth';
import { buildDropboxAuthUrl, exchangeDropboxCode, runDropboxBackup } from '../services/dropbox';
import { syncWithGimico } from '../services/gimico';
import { scanGmailForOrders, syncGoogleCalendarAndTasks } from '../services/google';
import { getIntegrationSettings, setUserSecret } from '../services/secrets';
import {
  generateId,
  generateRandomToken,
  sha256Hex,
  signStateToken,
  verifyStateToken,
} from '../utils/crypto';

export const integrationsRouter = Router();

function getRequestOrigin(req: { protocol: string; get: (name: string) => string | undefined }): string {
  const xfHost = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const xfProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const host = xfHost || req.get('host');
  const proto = xfProto || req.protocol;
  if (!host) return config.serverOrigin;
  return `${proto}://${host}`;
}

integrationsRouter.get('/api/integrations', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const settings = getIntegrationSettings(ownerId, getRequestOrigin(req));
  res.json({ settings });
});

const patchIntegrationsSchema = z.object({
  gimicoUrl: z.string().optional(),
  gimicoToken: z.string().optional(),
  videoWebhookUrl: z.string().optional(),
  webWebhookUrl: z.string().optional(),
  webhookSecret: z.string().optional(),
  gmailOrderFilter: z.string().optional(),
  googleClientId: z.string().optional(),
  googleClientSecret: z.string().optional(),
  googleRedirectUri: z.string().optional(),
  dropboxAppKey: z.string().optional(),
  dropboxAppSecret: z.string().optional(),
  geminiApiKey: z.string().optional(),
});

integrationsRouter.patch('/api/integrations', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const parsed = patchIntegrationsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid integration settings', details: parsed.error.flatten() });
    return;
  }

  const d = parsed.data;
  if (d.gimicoUrl !== undefined) setUserSecret(ownerId, 'gimico_url', d.gimicoUrl.trim());
  if (d.gimicoToken !== undefined) setUserSecret(ownerId, 'gimico_token', d.gimicoToken.trim());
  if (d.videoWebhookUrl !== undefined) setUserSecret(ownerId, 'video_webhook_url', d.videoWebhookUrl.trim());
  if (d.webWebhookUrl !== undefined) setUserSecret(ownerId, 'web_webhook_url', d.webWebhookUrl.trim());
  if (d.webhookSecret !== undefined) setUserSecret(ownerId, 'webhook_secret', d.webhookSecret.trim());
  if (d.gmailOrderFilter !== undefined) setUserSecret(ownerId, 'gmail_order_filter', d.gmailOrderFilter.trim());
  if (d.googleClientId !== undefined) setUserSecret(ownerId, 'google_client_id', d.googleClientId.trim());
  if (d.googleClientSecret !== undefined) setUserSecret(ownerId, 'google_client_secret', d.googleClientSecret.trim());
  if (d.googleRedirectUri !== undefined) setUserSecret(ownerId, 'google_redirect_uri', d.googleRedirectUri.trim());
  if (d.dropboxAppKey !== undefined) setUserSecret(ownerId, 'dropbox_app_key', d.dropboxAppKey.trim());
  if (d.dropboxAppSecret !== undefined) setUserSecret(ownerId, 'dropbox_app_secret', d.dropboxAppSecret.trim());
  if (d.geminiApiKey !== undefined) setUserSecret(ownerId, 'gemini_api_key', d.geminiApiKey.trim());

  const settings = getIntegrationSettings(ownerId, getRequestOrigin(req));
  res.json({ settings });
});

integrationsRouter.post('/api/integrations/mcp/token', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const label =
    typeof req.body?.label === 'string' && req.body.label.trim()
      ? req.body.label.trim()
      : 'Gemini MCP Client';

  const rawToken = `pco_mcp_${generateRandomToken(28)}`;
  const tokenHash = sha256Hex(rawToken);
  const tokenPreview = `${rawToken.slice(0, 12)}...${rawToken.slice(-4)}`;
  const now = new Date().toISOString();

  db.transaction(() => {
    db.prepare('UPDATE mcp_tokens SET revoked_at = ? WHERE owner_id = ? AND revoked_at IS NULL').run(
      now,
      ownerId
    );
    db.prepare(
      `INSERT INTO mcp_tokens (id, owner_id, token_hash, token_preview, label, created_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`
    ).run(generateId('mcptok'), ownerId, tokenHash, tokenPreview, label, now);
  });

  res.status(201).json({
    token: rawToken,
    preview: tokenPreview,
    settings: getIntegrationSettings(ownerId, getRequestOrigin(req)),
  });
});

integrationsRouter.delete('/api/integrations/mcp/token', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const now = new Date().toISOString();
  db.prepare('UPDATE mcp_tokens SET revoked_at = ? WHERE owner_id = ? AND revoked_at IS NULL').run(
    now,
    ownerId
  );
  res.json({ ok: true, settings: getIntegrationSettings(ownerId, getRequestOrigin(req)) });
});

integrationsRouter.get('/api/integrations/dropbox/connect', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const state = signStateToken({ ownerId, ts: Date.now() });
  const authUrl = buildDropboxAuthUrl(ownerId, state);
  if (!authUrl) {
    res.redirect(`${config.appOrigin}/settings?dropbox_oauth=unconfigured`);
    return;
  }
  res.redirect(authUrl);
});

integrationsRouter.get('/api/integrations/dropbox/callback', async (req, res) => {
  try {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code) {
      res.redirect(`${config.appOrigin}/settings?dropbox_oauth=cancelled`);
      return;
    }
    const parsedState = verifyStateToken<{ ownerId?: string }>(stateRaw);
    const ownerId = parsedState?.ownerId || DEMO_OWNER_ID;
    await exchangeDropboxCode(ownerId, code);
    res.redirect(`${config.appOrigin}/settings?dropbox_oauth=connected`);
  } catch (err) {
    console.error('[dropbox/callback] error:', err);
    res.redirect(`${config.appOrigin}/settings?dropbox_oauth=error`);
  }
});

integrationsRouter.post('/api/integrations/dropbox/backup', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const result = await runDropboxBackup(ownerId);
    res.json(result);
  } catch (err) {
    console.error('[dropbox/backup] error:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Dropbox backup failed' });
  }
});

integrationsRouter.post('/api/integrations/gimico/sync', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const result = await syncWithGimico(ownerId);
    res.json(result);
  } catch (err) {
    console.error('[gimico/sync] error:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gimico sync failed' });
  }
});

integrationsRouter.post('/api/integrations/sync-all', async (req, res) => {
  try {
    const { ownerId } = req as AuthenticatedRequest;
    const [googleRes, gmailRes, gimicoRes] = await Promise.all([
      syncGoogleCalendarAndTasks(ownerId).catch((err: unknown) => ({
        syncedTasks: 0,
        calendarEvents: [],
        message: err instanceof Error ? err.message : 'Google sync skipped',
      })),
      scanGmailForOrders(ownerId).catch((err: unknown) => ({
        scanned: 0,
        createdCount: 0,
        message: err instanceof Error ? err.message : 'Gmail scan skipped',
      })),
      syncWithGimico(ownerId).catch((err: unknown) => ({
        ok: false,
        importedMemories: 0,
        importedVideos: 0,
        message: err instanceof Error ? err.message : 'Gimico sync skipped',
      })),
    ]);

    const gmailOrdersDetected = gmailRes.createdCount;
    const gimicoSynced = gimicoRes.importedMemories + gimicoRes.importedVideos;

    res.json({
      ok: true,
      googleSyncedTasks: googleRes.syncedTasks,
      gmailOrdersDetected,
      gimicoSynced,
      settings: getIntegrationSettings(ownerId, getRequestOrigin(req)),
      message: `Synced ${googleRes.syncedTasks} Google tasks, ${gmailOrdersDetected} Gmail orders, ${gimicoSynced} Gimico items.`,
    });
  } catch (err) {
    console.error('[integrations/sync-all] error:', err);
    res.status(500).json({ error: 'Sync all failed' });
  }
});

integrationsRouter.get('/api/integrations/export', (req, res) => {
  const { ownerId } = req as AuthenticatedRequest;
  const payload = {
    exportedAt: new Date().toISOString(),
    ownerId,
    taskLists: db.prepare('SELECT * FROM task_lists WHERE owner_id = ?').all(ownerId),
    tasks: db.prepare('SELECT * FROM tasks WHERE owner_id = ?').all(ownerId),
    dailyEntries: db.prepare('SELECT * FROM daily_entries WHERE owner_id = ? ORDER BY entry_date DESC').all(ownerId),
    notes: db.prepare('SELECT * FROM notes WHERE owner_id = ?').all(ownerId),
    orders: db.prepare('SELECT * FROM orders WHERE owner_id = ?').all(ownerId),
    memories: db.prepare('SELECT * FROM memories WHERE owner_id = ?').all(ownerId),
    geminiPlans: db.prepare('SELECT * FROM gemini_plans WHERE owner_id = ?').all(ownerId),
    videoSaves: db.prepare('SELECT * FROM video_saves WHERE owner_id = ?').all(ownerId),
  };
  res.json(payload);
});
