import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Db } from '../../db/client.js';
import { ANONYMOUS_REVIEWER, type Principal } from './principal.js';

declare module 'express-serve-static-core' {
  interface Request {
    principal?: Principal;
  }
}

function constantTimeEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Resolves req.principal from the admin bearer token or a demo user header. Never rejects; policies decide. */
export function principalMiddleware(deps: { db: Db; adminToken?: string }) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const auth = req.header('authorization');
      if (auth?.startsWith('Bearer ') && deps.adminToken && constantTimeEquals(auth.slice(7), deps.adminToken)) {
        req.principal = { userId: null, role: 'ADMIN', label: 'admin-token' };
        next();
        return;
      }
      const email = req.header('x-user-email')?.trim().toLowerCase();
      if (email) {
        const user = await deps.db.user.findUnique({ where: { email } });
        if (user) {
          req.principal = { userId: user.id, role: user.role, label: `user:${user.id}` };
          next();
          return;
        }
      }
      req.principal = ANONYMOUS_REVIEWER;
      next();
    } catch (err) {
      next(err);
    }
  };
}
