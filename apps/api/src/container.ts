import type { AppConfig } from './config/env.js';
import { createDb, type Db } from './db/client.js';
import { createAuditService } from './modules/audit/audit.service.js';
import { createProjectsService } from './modules/projects/projects.service.js';
import { createSettingsService } from './modules/settings/settings.service.js';
import type { AppServices } from './app.js';

/** Composition root: wires concrete adapters into services. The only place that knows about concrete implementations. */
export function buildServices(config: AppConfig, db: Db = createDb(config.databaseUrl)): AppServices {
  const audit = createAuditService(db);
  return {
    db,
    projects: createProjectsService({ db, audit }),
    settings: createSettingsService({ db, config, audit }),
  };
}
