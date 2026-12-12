// Structured JSON logger. Fields whose names look secret-like are redacted, so
// accidental logging of config or request headers cannot leak credentials.

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LEVEL_ORDER: Record<Exclude<LogLevel, 'silent'>, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEY = /(key|secret|token|password|authorization|cookie)/i;

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

export function redact(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = SECRET_KEY.test(k) ? '[redacted]' : v instanceof Error ? { name: v.name, message: v.message } : v;
  }
  return out;
}

export function createLogger(level: LogLevel, sink: (line: string) => void = (l) => process.stdout.write(`${l}\n`), bindings: Record<string, unknown> = {}): Logger {
  const threshold = level === 'silent' ? Number.POSITIVE_INFINITY : LEVEL_ORDER[level];
  const emit = (lvl: Exclude<LogLevel, 'silent'>, msg: string, fields?: Record<string, unknown>) => {
    if (LEVEL_ORDER[lvl] < threshold) return;
    sink(JSON.stringify({ time: new Date().toISOString(), level: lvl, msg, ...bindings, ...redact(fields ?? {}) }));
  };
  return {
    debug: (m, f) => { emit('debug', m, f); },
    info: (m, f) => { emit('info', m, f); },
    warn: (m, f) => { emit('warn', m, f); },
    error: (m, f) => { emit('error', m, f); },
    child: (b) => createLogger(level, sink, { ...bindings, ...b }),
  };
}

export const silentLogger: Logger = createLogger('silent');
