import type { Db } from '../../db/client.js';
import { errors } from '../../common/errors.js';
import type { ProjectCreate, Project } from '@parseflow/shared';
import type { Principal } from '../access/principal.js';
import { AccessPolicy } from '../access/policy.js';
import type { AuditService } from '../audit/audit.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

type ProjectRow = Prisma.ProjectGetPayload<Record<string, never>>;

export function toProjectDto(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    projectNumber: row.projectNumber,
    location: row.location,
    description: row.description,
    aiMode: (row.aiMode as Project['aiMode']) ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface ProjectsService {
  list(p: Principal): Promise<Project[]>;
  create(p: Principal, input: ProjectCreate): Promise<Project>;
  get(p: Principal, id: string): Promise<Project>;
  setAiMode(p: Principal, id: string, aiMode: 'disabled' | 'fallback' | 'enhanced' | null): Promise<Project>;
}

export function createProjectsService(deps: { db: Db; audit: AuditService }): ProjectsService {
  const { db, audit } = deps;

  async function loadOrThrow(id: string): Promise<ProjectRow> {
    const row = await db.project.findUnique({ where: { id } });
    if (!row) throw errors.notFound('Project');
    return row;
  }

  return {
    async list(p) {
      if (!AccessPolicy.canReadProject(p)) throw errors.forbidden();
      const rows = await db.project.findMany({ orderBy: { createdAt: 'desc' } });
      return rows.map(toProjectDto);
    },

    async create(p, input) {
      AccessPolicy.assertCanWrite(p);
      const row = await db.project.create({
        data: {
          name: input.name,
          projectNumber: input.projectNumber ?? null,
          location: input.location ?? null,
          description: input.description ?? null,
          createdById: p.userId,
        },
      });
      await audit.record({ projectId: row.id, principal: p, action: 'project.created', entityType: 'project', entityId: row.id });
      return toProjectDto(row);
    },

    async get(p, id) {
      if (!AccessPolicy.canReadProject(p)) throw errors.forbidden();
      return toProjectDto(await loadOrThrow(id));
    },

    async setAiMode(p, id, aiMode) {
      AccessPolicy.assertCanWrite(p);
      await loadOrThrow(id);
      const row = await db.project.update({ where: { id }, data: { aiMode } });
      await audit.record({ projectId: id, principal: p, action: 'project.ai_mode_changed', entityType: 'project', entityId: id, metadata: { aiMode } });
      return toProjectDto(row);
    },
  };
}
