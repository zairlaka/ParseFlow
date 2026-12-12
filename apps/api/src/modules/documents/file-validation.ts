import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { fileTypeFromFile } from 'file-type';
import { basename, extname } from 'node:path';

/**
 * Upload validation. The client-supplied MIME type is recorded for diagnostics
 * but never trusted: the decision is made from the file's magic bytes and the
 * extension allow-list, and the two must agree.
 */

export interface AllowedKind {
  /** Canonical extension (lower case, no dot). */
  extension: 'pdf' | 'docx' | 'png' | 'jpg' | 'tiff';
  /** MIME type that magic-byte detection must return. */
  detectedMime: string;
  /** Category used for parser routing. */
  category: 'pdf' | 'docx' | 'image';
}

const ALLOWED_BY_EXTENSION: Record<string, AllowedKind> = {
  pdf: { extension: 'pdf', detectedMime: 'application/pdf', category: 'pdf' },
  docx: {
    extension: 'docx',
    detectedMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    category: 'docx',
  },
  png: { extension: 'png', detectedMime: 'image/png', category: 'image' },
  jpg: { extension: 'jpg', detectedMime: 'image/jpeg', category: 'image' },
  jpeg: { extension: 'jpg', detectedMime: 'image/jpeg', category: 'image' },
  tif: { extension: 'tiff', detectedMime: 'image/tiff', category: 'image' },
  tiff: { extension: 'tiff', detectedMime: 'image/tiff', category: 'image' },
};

export const ALLOWED_EXTENSIONS = Object.keys(ALLOWED_BY_EXTENSION);

export type UploadRejectionCode =
  | 'empty_file'
  | 'unsupported_extension'
  | 'content_mismatch'
  | 'unrecognised_content'
  | 'file_too_large'
  | 'storage_failed';

export interface UploadRejection {
  code: UploadRejectionCode;
  message: string;
}

export type ValidationOutcome =
  | { ok: true; kind: AllowedKind; detectedMime: string; sizeBytes: number; sha256: string }
  | { ok: false; rejection: UploadRejection };

/** Keeps only a safe basename: no directories, control characters or shell-hostile characters. */
export function sanitizeFilename(original: string): string {
  const base = basename(original.replace(/\\/g, '/'));
  const cleaned = base
    .normalize('NFKC')
    .replace(/[^A-Za-z0-9._ -]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim();
  const ext = extname(cleaned).slice(0, 10);
  const stem = (ext ? cleaned.slice(0, -ext.length) : cleaned).slice(0, 120) || 'document';
  return `${stem}${ext}`;
}

export function extensionOf(original: string): string {
  return extname(sanitizeFilename(original)).slice(1).toLowerCase();
}

export function sha256OfFile(path: string): Promise<{ sha256: string; sizeBytes: number }> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    let sizeBytes = 0;
    const stream = createReadStream(path);
    stream.on('data', (chunk) => {
      sizeBytes += chunk.length;
      hash.update(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => { resolve({ sha256: hash.digest('hex'), sizeBytes }); });
  });
}

/** Validates a temporary file on disk. Never throws for bad input; returns a rejection instead. */
export async function validateUploadedFile(path: string, originalName: string, maxBytes: number): Promise<ValidationOutcome> {
  const ext = extensionOf(originalName);
  const kind = ALLOWED_BY_EXTENSION[ext];
  if (!kind) {
    return { ok: false, rejection: { code: 'unsupported_extension', message: `Files of type .${ext || '(none)'} are not accepted. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}.` } };
  }

  const { sha256, sizeBytes } = await sha256OfFile(path);
  if (sizeBytes === 0) return { ok: false, rejection: { code: 'empty_file', message: 'The file is empty.' } };
  if (sizeBytes > maxBytes) {
    return { ok: false, rejection: { code: 'file_too_large', message: `The file exceeds the ${String(Math.round(maxBytes / (1024 * 1024)))} MB limit.` } };
  }

  const detected = await fileTypeFromFile(path).catch(() => undefined);
  if (!detected) {
    return { ok: false, rejection: { code: 'unrecognised_content', message: 'The file content could not be identified. It may be corrupt.' } };
  }
  if (detected.mime !== kind.detectedMime) {
    return {
      ok: false,
      rejection: {
        code: 'content_mismatch',
        message: `The file extension says .${kind.extension} but its content is ${detected.mime}.`,
      },
    };
  }
  return { ok: true, kind, detectedMime: detected.mime, sizeBytes, sha256 };
}
