import type { Db } from '../../db/client.js';
import type { Principal } from '../access/principal.js';

export interface AuditInput {
  projectId?: string | null;
  principal: Principal;
  action: string;
  entityType: string;
  entityId?: string | null;
  /** Must never contain document text, secrets, or API keys. */
  metadata?: Record<string, string | number | boolean | null>;
}

export interface AuditService {
  record(input: AuditInput): Promise<void>;
}

/** Append-only audit trail backed by the AuditEvent table. */
export function createAuditService(db: Db): AuditService {
  return {
    async record(input) {
      await db.auditEvent.create({
        data: {
          projectId: input.projectId ?? null,
          actorId: input.principal.userId,
          actorLabel: input.principal.label,
          action: input.action,
          entityType: input.entityType,
          entityId: input.entityId ?? null,
          metadata: input.metadata ?? undefined,
        },
      });
    },
  };
}
