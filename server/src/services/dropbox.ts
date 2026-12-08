import { db } from '../db/sqlite';
import {
  getOAuthTokens,
  resolveDropboxCredentials,
  setOAuthTokens,
  setUserSecret,
} from './secrets';

export function buildDropboxAuthUrl(ownerId: string, state: string): string | null {
  const { appKey, redirectUri } = resolveDropboxCredentials(ownerId);
  if (!appKey) return null;

  const url = new URL('https://www.dropbox.com/oauth2/authorize');
  url.searchParams.set('client_id', appKey);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('token_access_type', 'offline');
  url.searchParams.set('state', state);
  return url.toString();
}

export async function exchangeDropboxCode(
  ownerId: string,
  code: string
): Promise<void> {
  const { appKey, appSecret, redirectUri } = resolveDropboxCredentials(ownerId);
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      grant_type: 'authorization_code',
      client_id: appKey,
      client_secret: appSecret,
      redirect_uri: redirectUri,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Dropbox token exchange failed (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  };
  setOAuthTokens(ownerId, 'dropbox', {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
  });
}

async function getValidDropboxAccessToken(ownerId: string): Promise<string | null> {
  const bundle = getOAuthTokens(ownerId, 'dropbox');
  if (!bundle) return null;

  const isExpired = bundle.expiresAt ? Date.now() >= bundle.expiresAt - 60_000 : false;
  if (!isExpired && bundle.accessToken) return bundle.accessToken;
  if (!bundle.refreshToken) return bundle.accessToken || null;

  const { appKey, appSecret } = resolveDropboxCredentials(ownerId);
  if (!appKey || !appSecret) return bundle.accessToken || null;

  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: bundle.refreshToken,
      client_id: appKey,
      client_secret: appSecret,
    }),
  });
  if (!res.ok) return bundle.accessToken || null;

  const refreshed = (await res.json()) as {
    access_token: string;
    expires_in?: number;
  };
  setOAuthTokens(ownerId, 'dropbox', {
    ...bundle,
    accessToken: refreshed.access_token,
    expiresAt: refreshed.expires_in ? Date.now() + refreshed.expires_in * 1000 : bundle.expiresAt,
  });
  return refreshed.access_token;
}

export async function runDropboxBackup(ownerId: string): Promise<{
  ok: boolean;
  path?: string;
  snapshotCounts: {
    tasks: number;
    dailyEntries: number;
    notes: number;
    orders: number;
    memories: number;
    geminiPlans: number;
  };
  message: string;
}> {
  const tasks = db.prepare('SELECT * FROM tasks WHERE owner_id = ?').all(ownerId);
  const dailyEntries = db.prepare('SELECT * FROM daily_entries WHERE owner_id = ?').all(ownerId);
  const notes = db.prepare('SELECT * FROM notes WHERE owner_id = ?').all(ownerId);
  const orders = db.prepare('SELECT * FROM orders WHERE owner_id = ?').all(ownerId);
  const memories = db.prepare('SELECT * FROM memories WHERE owner_id = ?').all(ownerId);
  const geminiPlans = db.prepare('SELECT * FROM gemini_plans WHERE owner_id = ?').all(ownerId);
  const videoSaves = db.prepare('SELECT * FROM video_saves WHERE owner_id = ?').all(ownerId);

  const snapshotCounts = {
    tasks: tasks.length,
    dailyEntries: dailyEntries.length,
    notes: notes.length,
    orders: orders.length,
    memories: memories.length,
    geminiPlans: geminiPlans.length,
  };

  const accessToken = await getValidDropboxAccessToken(ownerId);
  if (!accessToken) {
    return {
      ok: false,
      snapshotCounts,
      message: 'Dropbox not connected yet. Connect Dropbox OAuth in Settings to upload backups.',
    };
  }

  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const dropboxPath = `/command-os-backup-${stamp}.json`;

  const snapshot = JSON.stringify(
    {
      exportedAt: now.toISOString(),
      ownerId,
      tasks,
      dailyEntries,
      notes,
      orders,
      memories,
      geminiPlans,
      videoSaves,
    },
    null,
    2
  );

  const uploadRes = await fetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': JSON.stringify({
        path: dropboxPath,
        mode: 'add',
        autorename: true,
        mute: false,
      }),
    },
    body: snapshot,
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Dropbox upload failed (${uploadRes.status}): ${errText}`);
  }

  setUserSecret(ownerId, 'last_dropbox_backup', now.toISOString());

  return {
    ok: true,
    path: dropboxPath,
    snapshotCounts,
    message: `Uploaded backup snapshot to Dropbox at ${dropboxPath}`,
  };
}
