import type { AiSettings, SettingsView } from '@parseflow/shared';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { errors } from '../../common/errors.js';
import type { Principal } from '../access/principal.js';
import type { AuditService } from '../audit/audit.service.js';

const AI_KEY = 'ai';

export interface SettingsService {
  view(): Promise<SettingsView>;
  effectiveAi(): Promise<AiSettings>;
  updateAi(p: Principal, patch: Partial<AiSettings>): Promise<SettingsView>;
}

/**
 * Global settings. Environment provides defaults; the admin may override the
 * non-secret AI toggle/mode/model in the database. The API key is only ever read
 * from configuration and is never returned, stored, or logged.
 */
export function createSettingsService(deps: { db: Db; config: AppConfig; audit: AuditService }): SettingsService {
  const { db, config, audit } = deps;

  // Editing is switched on by the server operator, who sets ADMIN_API_TOKEN. Without it the settings are read-only.
  const aiEditable = Boolean(config.adminToken);
  // Without a key the AI step cannot run, so the switch is forced off and cannot be turned on.
  const aiConfigured = Boolean(config.ai.apiKey);
  const aiUnavailableReason = aiConfigured ? null : 'No Gemini API key is set on the server (GEMINI_API_KEY), so AI extraction cannot run.';

  function defaultAi(): AiSettings {
    return {
      enabled: config.ai.enabledByEnv,
      mode: config.ai.modeByEnv,
      model: config.ai.model,
      fallbackOnTimeout: true,
    };
  }

  async function effectiveAi(): Promise<AiSettings> {
    const row = await db.appSetting.findUnique({ where: { key: AI_KEY } });
    const stored = (row?.value ?? {}) as Partial<AiSettings>;
    return { ...defaultAi(), ...stored };
  }

  async function view(): Promise<SettingsView> {
    const ai = await effectiveAi();
    return {
      storageProvider: config.storage.provider,
      ai: aiConfigured ? ai : { ...ai, enabled: false },
      aiConfigured,
      aiUnavailableReason,
      aiEditable,
      ocr: {
        provider: config.ocr.provider,
        model: config.ocr.model,
        backend: config.ocr.provider === 'none' ? 'none' : config.ocr.model,
        ocrEnabled: config.ocr.enabled,
      },
      processing: {
        mode: config.redisUrl ? 'bullmq' : 'sequential',
        maxFileSizeMb: Math.round(config.uploads.maxBytes / (1024 * 1024)),
        maxFilesPerUpload: config.uploads.maxFiles,
      },
    };
  }

  return {
    view,
    effectiveAi,

    async updateAi(p, patch) {
      if (patch.enabled === true && !aiConfigured) {
        throw errors.serviceUnavailable('AI cannot be turned on: no Gemini API key is set on the server (GEMINI_API_KEY).');
      }
      if (!aiEditable) {
        throw errors.forbidden('AI settings are read-only on this server. Set ADMIN_API_TOKEN in the server environment to allow changes.');
      }
      const current = await effectiveAi();
      const next: AiSettings = { ...current, ...patch };
      await db.appSetting.upsert({
        where: { key: AI_KEY },
        create: { key: AI_KEY, value: next },
        update: { value: next },
      });
      await audit.record({
        principal: p,
        action: 'settings.ai_updated',
        entityType: 'settings',
        entityId: AI_KEY,
        metadata: { enabled: next.enabled, mode: next.mode, model: next.model },
      });
      return view();
    },
  };
}
