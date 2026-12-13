import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Environment is validated once at startup. Invalid configuration stops the
// process with a readable list of problems rather than failing later at runtime.

const booleanFromString = z
  .enum(['true', 'false', '1', '0', ''])
  .transform((v) => v === 'true' || v === '1')
  .default(false);

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v.trim()));

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    FRONTEND_URL: z.url().default('http://localhost:3000'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),

    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required (local PostgreSQL or Supabase connection string)')
      .refine((v) => /^postgres(ql)?:\/\//.test(v), 'DATABASE_URL must start with postgresql://'),

    STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    LOCAL_STORAGE_PATH: z.string().default('./uploads'),
    AWS_REGION: optionalString,
    AWS_S3_BUCKET: optionalString,
    AWS_ACCESS_KEY_ID: optionalString,
    AWS_SECRET_ACCESS_KEY: optionalString,

    MAX_UPLOAD_MB: z.coerce.number().positive().max(200).default(25),
    MAX_FILES_PER_UPLOAD: z.coerce.number().int().min(1).max(50).default(10),

    AI_ENABLED: booleanFromString,
    AI_MODE: z.enum(['disabled', 'fallback', 'enhanced']).default('disabled'),
    GEMINI_API_KEY: optionalString,
    GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
    AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),

    OCR_PROVIDER: z.enum(['liteparse', 'basic', 'none']).default('liteparse'),
    OCR_MODEL: z.enum(['ocria-nano', 'tesseract']).default('ocria-nano'),
    OCR_ENABLED: z
      .enum(['true', 'false', '1', '0', ''])
      .default('true')
      .transform((v) => v === 'true' || v === '1' || v === ''),

    REDIS_URL: optionalString,

    /** Enables the Settings actions that reset the database and load the sample project. Off unless set. */
    ALLOW_DATA_ADMIN: z
      .enum(['true', 'false', '1', '0', ''])
      .default('false')
      .transform((v) => v === 'true' || v === '1'),
    SAMPLES_PATH: optionalString,

    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(60),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_PROVIDER === 's3') {
      if (!env.AWS_REGION) {
        ctx.addIssue({ code: 'custom', path: ['AWS_REGION'], message: 'Required when STORAGE_PROVIDER=s3' });
      }
      if (!env.AWS_S3_BUCKET) {
        ctx.addIssue({ code: 'custom', path: ['AWS_S3_BUCKET'], message: 'Required when STORAGE_PROVIDER=s3' });
      }
    }
    if ((env.AWS_ACCESS_KEY_ID && !env.AWS_SECRET_ACCESS_KEY) || (!env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: ['AWS_SECRET_ACCESS_KEY'],
        message: 'AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be set together (or both omitted to use the default AWS credential chain)',
      });
    }
  });

export type RawEnv = z.input<typeof EnvSchema>;

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  frontendUrl: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error' | 'silent';
  databaseUrl: string;
  storage: {
    provider: 'local' | 's3';
    localPath: string;
    s3?: { region: string; bucket: string; accessKeyId?: string; secretAccessKey?: string };
  };
  uploads: { maxBytes: number; maxFiles: number };
  ai: {
    enabledByEnv: boolean;
    modeByEnv: 'disabled' | 'fallback' | 'enhanced';
    apiKey?: string;
    model: string;
    timeoutMs: number;
  };
  ocr: { provider: 'liteparse' | 'basic' | 'none'; model: 'ocria-nano' | 'tesseract'; enabled: boolean };
  redisUrl?: string;
  rateLimitPerMinute: number;
  dataAdmin: { enabled: boolean; samplesPath: string };
}

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid configuration:\n  - ${problems.join('\n  - ')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`);
    throw new ConfigError(problems);
  }
  const env = parsed.data;
  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    frontendUrl: env.FRONTEND_URL,
    logLevel: env.LOG_LEVEL,
    databaseUrl: env.DATABASE_URL,
    storage: {
      provider: env.STORAGE_PROVIDER,
      localPath: env.LOCAL_STORAGE_PATH,
      ...(env.STORAGE_PROVIDER === 's3' && env.AWS_REGION && env.AWS_S3_BUCKET
        ? {
            s3: {
              region: env.AWS_REGION,
              bucket: env.AWS_S3_BUCKET,
              ...(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
                ? { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY }
                : {}),
            },
          }
        : {}),
    },
    uploads: {
      maxBytes: Math.round(env.MAX_UPLOAD_MB * 1024 * 1024),
      maxFiles: env.MAX_FILES_PER_UPLOAD,
    },
    ai: {
      enabledByEnv: env.AI_ENABLED,
      modeByEnv: env.AI_MODE,
      ...(env.GEMINI_API_KEY ? { apiKey: env.GEMINI_API_KEY } : {}),
      model: env.GEMINI_MODEL,
      timeoutMs: env.AI_TIMEOUT_MS,
    },
    ocr: { provider: env.OCR_PROVIDER, model: env.OCR_MODEL, enabled: env.OCR_ENABLED },
    ...(env.REDIS_URL ? { redisUrl: env.REDIS_URL } : {}),
    rateLimitPerMinute: env.RATE_LIMIT_PER_MINUTE,
    dataAdmin: {
      enabled: env.ALLOW_DATA_ADMIN,
      // Defaults to the repository's samples folder, resolved from this file so it works from src and from dist.
      samplesPath: env.SAMPLES_PATH ?? fileURLToPath(new URL('../../../../samples/documents', import.meta.url)),
    },
  };
}
