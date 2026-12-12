// Authentication-ready principal model.
//
// This demo does not implement user login. Instead:
//  - `Authorization: Bearer <ADMIN_API_TOKEN>` identifies an administrator (needed for global settings).
//  - `X-User-Email` selects a seeded user (reviewer role unless the row says otherwise).
//  - Otherwise the caller is an anonymous demo reviewer.
// Every authorization decision goes through AccessPolicy, so replacing this with
// real authentication (JWT, Supabase Auth, SSO) only touches resolvePrincipal.

import type { UserRole } from '../../generated/prisma/enums.js';

export interface Principal {
  /** Database user id when the caller maps to a user row. */
  userId: string | null;
  role: UserRole;
  /** Non-secret label used in audit events, e.g. "user:<uuid>", "admin-token", "demo-reviewer". */
  label: string;
}

export const ANONYMOUS_REVIEWER: Principal = { userId: null, role: 'REVIEWER', label: 'demo-reviewer' };

/** Actor for changes made by the system itself (processing, automatic closure). */
export const SYSTEM_PRINCIPAL: Principal = { userId: null, role: 'ADMIN', label: 'system' };
