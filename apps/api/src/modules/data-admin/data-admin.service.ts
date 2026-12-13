import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DATA_RESET_PHRASE, DATA_SEED_PHRASE, type DataAdminStatus } from '@parseflow/shared';
import { errors } from '../../common/errors.js';
import type { Logger } from '../../common/logger.js';
import type { Db } from '../../db/client.js';
import { AccessPolicy } from '../access/policy.js';
import type { Principal } from '../access/principal.js';
import type { DocumentsService, UploadedTempFile, UploadItemResult } from '../documents/documents.service.js';
import type { ProjectsService } from '../projects/projects.service.js';
import type { DocumentStorageProvider } from '../storage/storage.types.js';

/** The sample project, as the samples README describes it. */
export const SAMPLE_PROJECT = {
  name: 'Harbourview Commercial Tower',
  projectNumber: 'HCT-2026-014',
  location: 'Harbourview, Bristol',
} as const;

const SAMPLE_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

export interface ResetResult {
  projectsDeleted: number;
  documentsDeleted: number;
  filesDeleted: number;
  filesFailed: number;
}

export interface SeedResult {
  projectId: string;
  uploaded: number;
  duplicates: number;
  rejected: number;
}

export interface DataAdminDeps {
  db: Db;
  storage: DocumentStorageProvider;
  projects: ProjectsService;
  documents: DocumentsService;
  maxFiles: number;
  enabled: boolean;
  samplesPath: string;
  logger: Logger;
}

export interface DataAdminService {
  status(p: Principal): Promise<DataAdminStatus>;
  reset(p: Principal, confirm: string): Promise<ResetResult>;
  seed(p: Principal, confirm: string): Promise<SeedResult>;
}

export function createDataAdminService(deps: DataAdminDeps): DataAdminService {
  const { db, storage, projects, documents, logger } = deps;

  function assertEnabled(): void {
    if (!deps.enabled) {
      throw errors.forbidden('Data reset and sample loading are off on this server. Set ALLOW_DATA_ADMIN=true to turn them on.');
    }
  }

  function requirePhrase(confirm: string, phrase: string): void {
    if (confirm !== phrase) {
      throw errors.validation(`Type ${phrase} exactly to confirm.`);
    }
  }

  async function sampleFiles(): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(deps.samplesPath);
    } catch {
      return [];
    }
    return names.filter((n) => path.extname(n).toLowerCase() in SAMPLE_MIME).sort();
  }

  return {
    async status(p) {
      AccessPolicy.assertCanRead(p);
      const [projectCount, documentCount, names, sample] = await Promise.all([
        db.project.count(),
        db.document.count(),
        sampleFiles(),
        db.project.findFirst({ where: { name: SAMPLE_PROJECT.name }, select: { id: true } }),
      ]);
      return {
        enabled: deps.enabled,
        projects: projectCount,
        documents: documentCount,
        sampleFiles: names.length,
        sampleProjectExists: sample !== null,
      };
    },

    async reset(p, confirm) {
      AccessPolicy.assertCanWrite(p);
      assertEnabled();
      requirePhrase(confirm, DATA_RESET_PHRASE);

      // Stored files first, then the rows. Deleting a project cascades to its documents, values,
      // findings, notes and audit events. Audit rows that belong to no project are kept.
      const stored = await db.document.findMany({ select: { storageKey: true } });
      let filesDeleted = 0;
      let filesFailed = 0;
      for (const d of stored) {
        try {
          await storage.delete(d.storageKey);
          filesDeleted += 1;
        } catch {
          filesFailed += 1;
        }
      }
      const removed = await db.project.deleteMany({});
      const result = { projectsDeleted: removed.count, documentsDeleted: stored.length, filesDeleted, filesFailed };
      logger.info('data_reset', result);
      return result;
    },

    async seed(p, confirm) {
      AccessPolicy.assertCanWrite(p);
      assertEnabled();
      requirePhrase(confirm, DATA_SEED_PHRASE);

      const existing = await db.project.findFirst({ where: { name: SAMPLE_PROJECT.name }, select: { id: true } });
      if (existing) {
        throw errors.conflict('The sample project already exists. Reset the database first to load it again.');
      }
      const names = await sampleFiles();
      if (names.length === 0) {
        throw errors.conflict(`No sample files were found at ${deps.samplesPath}. Set SAMPLES_PATH to the samples/documents folder.`);
      }

      const project = await projects.create(p, { ...SAMPLE_PROJECT });
      const tmp = await mkdtemp(path.join(tmpdir(), 'parseflow-seed-'));
      const results: UploadItemResult[] = [];
      try {
        // The upload service deletes the files it is given, so each sample is copied first and the originals stay put.
        const staged: UploadedTempFile[] = [];
        for (const n of names) {
          const target = path.join(tmp, n);
          await copyFile(path.join(deps.samplesPath, n), target);
          staged.push({ originalName: n, path: target, declaredMime: SAMPLE_MIME[path.extname(n).toLowerCase()] ?? 'application/octet-stream' });
        }
        for (let i = 0; i < staged.length; i += deps.maxFiles) {
          results.push(...(await documents.upload(p, project.id, staged.slice(i, i + deps.maxFiles))));
        }
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }

      const summary = {
        projectId: project.id,
        uploaded: results.filter((r) => r.status === 'accepted').length,
        duplicates: results.filter((r) => r.status === 'duplicate').length,
        rejected: results.filter((r) => r.status === 'rejected').length,
      };
      logger.info('data_seeded', summary);
      return summary;
    },
  };
}
