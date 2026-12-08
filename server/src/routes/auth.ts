import { Router } from 'express';
import { z } from 'zod';
import { config, DEMO_OWNER_ID, SESSION_COOKIE_NAME } from '../config';
import { seedDefaultActivitiesAndLists } from '../db/seed';
import { db } from '../db/sqlite';
import type { AuthenticatedRequest } from '../middleware/auth';
import {
  buildGoogleAuthUrl,
  exchangeGoogleCode,
  fetchGoogleUserInfo,
} from '../services/google';
import { getOAuthTokens, getUserProfile, setOAuthTokens } from '../services/secrets';
import {
  generateId,
  signSessionToken,
  signStateToken,
  verifyStateToken,
} from '../utils/crypto';

export const authRouter = Router();

authRouter.get('/api/health', (req, res) => {
  const authReq = req as AuthenticatedRequest;
  res.json({
    ok: true,
    mode: authReq.isAuthenticatedUser ? 'authenticated' : 'demo',
  });
});

authRouter.get('/api/auth/session', (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const user = getUserProfile(authReq.ownerId);
  res.json({ user });
});

function getForwardedOrigin(req: {
  protocol: string;
  get: (name: string) => string | undefined;
}): string {
  const xfHost = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const xfProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const host = xfHost || req.get('host');
  const proto = xfProto || req.protocol;
  if (!host) return config.appOrigin;
  return `${proto}://${host}`;
}

authRouter.get('/api/auth/google', (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const reqOrigin = getForwardedOrigin(req);
  const state = signStateToken({
    ownerId: authReq.ownerId,
    origin: reqOrigin,
    ts: Date.now(),
  });
  const authUrl = buildGoogleAuthUrl(authReq.ownerId, state, reqOrigin);
  if (!authUrl) {
    res.redirect(`${reqOrigin}/settings?google_oauth=unconfigured`);
    return;
  }
  res.redirect(authUrl);
});

authRouter.get('/api/auth/google/callback', async (req, res) => {
  try {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
    const error = typeof req.query.error === 'string' ? req.query.error : '';
    const parsedState = verifyStateToken<{ ownerId?: string; origin?: string }>(stateRaw);
    const redirectBase = parsedState?.origin || getForwardedOrigin(req) || config.appOrigin;

    if (error || !code) {
      res.redirect(`${redirectBase}/settings?google_oauth=cancelled`);
      return;
    }

    const credentialOwnerId = parsedState?.ownerId || DEMO_OWNER_ID;

    const tokens = await exchangeGoogleCode(credentialOwnerId, code, redirectBase);
    const userInfo = await fetchGoogleUserInfo(tokens.accessToken);
    const now = new Date().toISOString();

    // Upsert authenticated user by email (or sub)
    let existingUser = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get<{ id: string }>(userInfo.email);

    let targetOwnerId: string;
    if (existingUser) {
      targetOwnerId = existingUser.id;
      db.prepare(
        'UPDATE users SET name = ?, avatar_url = ?, is_demo = 0 WHERE id = ?'
      ).run(userInfo.name || userInfo.email, userInfo.picture ?? null, targetOwnerId);
    } else {
      targetOwnerId = generateId('usr');
      db.prepare(
        `INSERT INTO users (id, email, name, avatar_url, is_demo, theme, notifications_enabled, sound_enabled, daily_reminder_time, created_at)
         VALUES (?, ?, ?, ?, 0, 'dark', 1, 1, '21:30', ?)`
      ).run(
        targetOwnerId,
        userInfo.email,
        userInfo.name || userInfo.email,
        userInfo.picture ?? null,
        now
      );
    }

    seedDefaultActivitiesAndLists(targetOwnerId);

    const existingTokens = getOAuthTokens(targetOwnerId, 'google');
    setOAuthTokens(targetOwnerId, 'google', {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || existingTokens?.refreshToken,
      expiresAt: Date.now() + tokens.expiresIn * 1000,
      scope: tokens.scope,
      accountEmail: userInfo.email,
    });

    const signedCookie = signSessionToken(targetOwnerId);
    res.cookie(SESSION_COOKIE_NAME, signedCookie, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.nodeEnv === 'production',
      maxAge: 30 * 24 * 60 * 60 * 1000,
      path: '/',
    });

    res.redirect(`${redirectBase}/daily`);
  } catch (err) {
    console.error('[auth/google/callback] error:', err);
    res.redirect(`${config.appOrigin}/settings?google_oauth=error`);
  }
});

authRouter.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

const preferencesSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']).optional(),
  notificationsEnabled: z.boolean().optional(),
  soundEnabled: z.boolean().optional(),
  dailyReminderTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  name: z.string().min(1).max(120).optional(),
});

authRouter.patch('/api/preferences', (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preferences payload', details: parsed.error.flatten() });
    return;
  }

  const data = parsed.data;
  const current = getUserProfile(authReq.ownerId);

  db.prepare(
    `UPDATE users
     SET theme = ?, notifications_enabled = ?, sound_enabled = ?, daily_reminder_time = ?, name = ?
     WHERE id = ?`
  ).run(
    data.theme ?? current.theme,
    data.notificationsEnabled !== undefined
      ? data.notificationsEnabled
        ? 1
        : 0
      : current.notificationsEnabled
        ? 1
        : 0,
    data.soundEnabled !== undefined
      ? data.soundEnabled
        ? 1
        : 0
      : current.soundEnabled
        ? 1
        : 0,
    data.dailyReminderTime ?? current.dailyReminderTime,
    data.name ?? current.name,
    current.id
  );

  res.json({ user: getUserProfile(current.id) });
});
