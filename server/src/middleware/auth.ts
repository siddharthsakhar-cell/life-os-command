import type { NextFunction, Request, Response } from 'express';
import { DEMO_OWNER_ID, SESSION_COOKIE_NAME } from '../config';
import { db } from '../db/sqlite';
import { verifySessionToken } from '../utils/crypto';

declare global {
  namespace Express {
    interface Request {
      ownerId: string;
      isAuthenticatedUser: boolean;
    }
  }
}

export type AuthenticatedRequest = Request;

export function resolveOwnerFromCookie(req: Request): {
  ownerId: string;
  isAuthenticatedUser: boolean;
} {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (rawToken) {
    const userId = verifySessionToken(rawToken);
    if (userId) {
      const exists = db
        .prepare('SELECT id, is_demo FROM users WHERE id = ?')
        .get<{ id: string; is_demo: number }>(userId);
      if (exists) {
        return {
          ownerId: exists.id,
          isAuthenticatedUser: exists.is_demo === 0,
        };
      }
    }
  }
  return {
    ownerId: DEMO_OWNER_ID,
    isAuthenticatedUser: false,
  };
}

export function sessionMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const { ownerId, isAuthenticatedUser } = resolveOwnerFromCookie(req);
  req.ownerId = ownerId;
  req.isAuthenticatedUser = isAuthenticatedUser;
  next();
}
