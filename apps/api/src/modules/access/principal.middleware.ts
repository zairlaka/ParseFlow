import type { NextFunction, Request, Response } from 'express';
import type { Db } from '../../db/client.js';
import { ANONYMOUS_REVIEWER, type Principal } from './principal.js';

declare module 'express-serve-static-core' {
  interface Request {
    principal?: Principal;
  }
}

/** Resolves req.principal from the demo user header. Never rejects; policies decide. */
export function principalMiddleware(deps: { db: Db }) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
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
