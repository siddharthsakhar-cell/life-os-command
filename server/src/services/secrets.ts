import { config, DEMO_OWNER_ID } from '../config';
import { db } from '../db/sqlite';
import { IntegrationSettings, ThemeMode, UserProfile } from '../types';
import { decryptSecret, encryptSecret } from '../utils/crypto';
import { getVapidPublicKey } from './notifications';

export type SecretKeyName =
  | 'gimico_url'
  | 'gimico_token'
  | 'video_webhook_url'
  | 'web_webhook_url'
  | 'webhook_secret'
  | 'gmail_order_filter'
  | 'google_client_id'
  | 'google_client_secret'
  | 'google_redirect_uri'
  | 'dropbox_app_key'
  | 'dropbox_app_secret'
  | 'gemini_api_key'
  | 'last_google_sync'
  | 'last_dropbox_backup'
  | 'last_gimico_sync';

export interface OAuthTokenBundle {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  scope?: string;
  accountEmail?: string;
}

export function setUserSecret(ownerId: string, keyName: SecretKeyName, value: string): void {
  const now = new Date().toISOString();
  if (!value) {
    db.prepare('DELETE FROM user_secrets WHERE owner_id = ? AND key_name = ?').run(ownerId, keyName);
    return;
  }
  const encrypted = encryptSecret(value);
  db.prepare(
    `INSERT INTO user_secrets (owner_id, key_name, encrypted_value, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(owner_id, key_name) DO UPDATE SET encrypted_value = excluded.encrypted_value, updated_at = excluded.updated_at`
  ).run(ownerId, keyName, encrypted, now);
}

export function getUserSecret(ownerId: string, keyName: SecretKeyName): string | null {
  const row = db
    .prepare('SELECT encrypted_value FROM user_secrets WHERE owner_id = ? AND key_name = ?')
    .get<{ encrypted_value: string }>(ownerId, keyName);
  if (!row) return null;
  try {
    return decryptSecret(row.encrypted_value);
  } catch {
    return null;
  }
}

export function setOAuthTokens(
  ownerId: string,
  provider: 'google' | 'dropbox',
  bundle: OAuthTokenBundle
): void {
  const now = new Date().toISOString();
  const encrypted = encryptSecret(JSON.stringify(bundle));
  db.prepare(
    `INSERT INTO oauth_tokens (owner_id, provider, encrypted_blob, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(owner_id, provider) DO UPDATE SET encrypted_blob = excluded.encrypted_blob, updated_at = excluded.updated_at`
  ).run(ownerId, provider, encrypted, now);
}

export function getOAuthTokens(
  ownerId: string,
  provider: 'google' | 'dropbox'
): OAuthTokenBundle | null {
  const row = db
    .prepare('SELECT encrypted_blob FROM oauth_tokens WHERE owner_id = ? AND provider = ?')
    .get<{ encrypted_blob: string }>(ownerId, provider);
  if (!row) return null;
  try {
    return JSON.parse(decryptSecret(row.encrypted_blob)) as OAuthTokenBundle;
  } catch {
    return null;
  }
}

export function hasOAuthTokens(ownerId: string, provider: 'google' | 'dropbox'): boolean {
  const row = db
    .prepare('SELECT 1 as ok FROM oauth_tokens WHERE owner_id = ? AND provider = ?')
    .get<{ ok: number }>(ownerId, provider);
  return Boolean(row);
}

export function resolveGoogleCredentials(
  ownerId: string,
  requestOrigin?: string
): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} {
  const clientId = getUserSecret(ownerId, 'google_client_id') || config.googleClientId;
  const clientSecret = getUserSecret(ownerId, 'google_client_secret') || config.googleClientSecret;
  const envRedirect = process.env.GOOGLE_REDIRECT_URI?.trim();
  const savedRedirect = getUserSecret(ownerId, 'google_redirect_uri');
  const dynamicRedirect = requestOrigin
    ? `${requestOrigin.replace(/\/+$/, '')}/api/auth/google/callback`
    : '';
  return {
    clientId,
    clientSecret,
    redirectUri: savedRedirect || envRedirect || dynamicRedirect || config.googleRedirectUri,
  };
}

export function resolveDropboxCredentials(ownerId: string): {
  appKey: string;
  appSecret: string;
  redirectUri: string;
} {
  const appKey = getUserSecret(ownerId, 'dropbox_app_key') || config.dropboxAppKey;
  const appSecret = getUserSecret(ownerId, 'dropbox_app_secret') || config.dropboxAppSecret;
  return {
    appKey,
    appSecret,
    redirectUri: config.dropboxRedirectUri,
  };
}

export function resolveGeminiApiKey(ownerId: string): string {
  return getUserSecret(ownerId, 'gemini_api_key') || config.geminiApiKey;
}

export function resolveWebhookSecret(ownerId: string): string {
  return getUserSecret(ownerId, 'webhook_secret') || config.orderWebhookSecret;
}

export interface UserRow {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
  is_demo: number;
  theme: string;
  notifications_enabled: number;
  sound_enabled: number;
  daily_reminder_time: string;
  created_at: string;
}

export function getUserProfile(ownerId: string): UserProfile {
  let row = db.prepare('SELECT * FROM users WHERE id = ?').get<UserRow>(ownerId);
  if (!row) {
    row = db.prepare('SELECT * FROM users WHERE id = ?').get<UserRow>(DEMO_OWNER_ID);
  }
  if (!row) {
    throw new Error('No user record found');
  }
  const gimicoUrl = getUserSecret(row.id, 'gimico_url') || config.gimicoDefaultUrl;
  const gimicoToken = getUserSecret(row.id, 'gimico_token');
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatar_url,
    isDemo: row.is_demo === 1,
    googleConnected: hasOAuthTokens(row.id, 'google'),
    dropboxConnected: hasOAuthTokens(row.id, 'dropbox'),
    gimicoConnected: Boolean(gimicoUrl && gimicoToken),
    theme: (row.theme as ThemeMode) || 'dark',
    notificationsEnabled: row.notifications_enabled === 1,
    soundEnabled: row.sound_enabled === 1,
    dailyReminderTime: row.daily_reminder_time || '21:30',
  };
}

export function getIntegrationSettings(ownerId: string, origin?: string): IntegrationSettings {
  const gimicoUrl = getUserSecret(ownerId, 'gimico_url') || config.gimicoDefaultUrl || '';
  const gimicoToken = getUserSecret(ownerId, 'gimico_token');
  const videoWebhookUrl = getUserSecret(ownerId, 'video_webhook_url') || '';
  const webWebhookUrl = getUserSecret(ownerId, 'web_webhook_url') || '';
  const webhookSecret = getUserSecret(ownerId, 'webhook_secret') || config.orderWebhookSecret;
  const gmailOrderFilter =
    getUserSecret(ownerId, 'gmail_order_filter') ||
    '(from:noreply@fiverr.com OR from:osdire OR subject:"new order")';
  const googleCreds = resolveGoogleCredentials(ownerId);
  const dropboxCreds = resolveDropboxCredentials(ownerId);

  const activeMcpToken = db
    .prepare(
      'SELECT token_preview FROM mcp_tokens WHERE owner_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1'
    )
    .get<{ token_preview: string }>(ownerId);

  const baseOrigin = (origin || config.serverOrigin).replace(/\/+$/, '');
  const resolvedGoogle = resolveGoogleCredentials(ownerId, baseOrigin);

  return {
    gimicoUrl,
    gimicoTokenSet: Boolean(gimicoToken),
    videoWebhookUrl,
    webWebhookUrl,
    webhookSecretSet: Boolean(webhookSecret),
    gmailOrderFilter,
    mcpEndpointUrl: `${baseOrigin}/mcp`,
    mcpTokenSet: Boolean(activeMcpToken),
    mcpActiveTokenPreview: activeMcpToken?.token_preview ?? null,
    vapidPublicKey: getVapidPublicKey(),
    googleConfigured: Boolean(googleCreds.clientId && googleCreds.clientSecret),
    googleRedirectUri: resolvedGoogle.redirectUri,
    dropboxConfigured: Boolean(dropboxCreds.appKey && dropboxCreds.appSecret),
    lastGoogleSync: getUserSecret(ownerId, 'last_google_sync'),
    lastDropboxBackup: getUserSecret(ownerId, 'last_dropbox_backup'),
    lastGimicoSync: getUserSecret(ownerId, 'last_gimico_sync'),
  };
}
