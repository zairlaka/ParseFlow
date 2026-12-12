import { errors } from '../../common/errors.js';
import type { Principal } from './principal.js';

/** Central authorization rules. Services call these; controllers never inline role checks. */
export const AccessPolicy = {
  canReadProject(_p: Principal): boolean {
    return true; // Demo: every caller can see every project. Scope by membership when auth is added.
  },
  canWriteProject(p: Principal): boolean {
    return p.role === 'ADMIN' || p.role === 'REVIEWER';
  },
  canReview(p: Principal): boolean {
    return p.role === 'ADMIN' || p.role === 'REVIEWER';
  },
  canManageSettings(p: Principal): boolean {
    return p.role === 'ADMIN';
  },
  assertCanWrite(p: Principal): void {
    if (!AccessPolicy.canWriteProject(p)) throw errors.forbidden();
  },
  assertCanRead(p: Principal): void {
    if (!AccessPolicy.canReadProject(p)) throw errors.forbidden();
  },
  assertCanReview(p: Principal): void {
    if (!AccessPolicy.canReview(p)) throw errors.forbidden();
  },
  assertCanManageSettings(p: Principal): void {
    if (!AccessPolicy.canManageSettings(p)) throw errors.forbidden('Administrator access is required to change settings');
  },
};
