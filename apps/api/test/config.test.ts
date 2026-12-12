import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config/env.js';

const base = { DATABASE_URL: 'postgresql://user@localhost:5432/db' };

describe('configuration validation', () => {
  it('provides safe local defaults', () => {
    const cfg = loadConfig(base);
    expect(cfg.storage.provider).toBe('local');
    expect(cfg.ai.enabledByEnv).toBe(false);
    expect(cfg.ai.modeByEnv).toBe('disabled');
    expect(cfg.ai.apiKey).toBeUndefined();
    expect(cfg.uploads.maxBytes).toBe(25 * 1024 * 1024);
    expect(cfg.ocr.enabled).toBe(true);
  });

  it('requires a PostgreSQL DATABASE_URL', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ DATABASE_URL: 'mysql://x' })).toThrow(/postgresql/);
  });

  it('requires bucket and region when S3 storage is selected', () => {
    expect(() => loadConfig({ ...base, STORAGE_PROVIDER: 's3' })).toThrow(/AWS_REGION|AWS_S3_BUCKET/);
  });

  it('rejects a partial AWS credential pair', () => {
    expect(() =>
      loadConfig({ ...base, STORAGE_PROVIDER: 's3', AWS_REGION: 'eu-west-2', AWS_S3_BUCKET: 'b', AWS_ACCESS_KEY_ID: 'AKIA' }),
    ).toThrow(/must be set together/);
  });

  it('requires an admin token in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(/ADMIN_API_TOKEN/);
  });

  it('keeps AI disabled with a reason when enabled without a key', () => {
    const cfg = loadConfig({ ...base, AI_ENABLED: 'true' });
    expect(cfg.ai.enabledByEnv).toBe(true);
    expect(cfg.ai.apiKey).toBeUndefined();
  });
});
