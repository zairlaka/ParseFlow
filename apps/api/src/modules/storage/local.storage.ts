import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import { assertSafeKey, StorageObjectMissingError, type DocumentStorageProvider } from './storage.types.js';

/**
 * Local filesystem adapter for development and single-host deployments.
 * Objects live under a configurable root; resolved paths must stay inside it.
 */
export function createLocalStorageProvider(rootDir: string): DocumentStorageProvider {
  const root = resolve(rootDir);

  function pathFor(key: string): string {
    const safe = assertSafeKey(key);
    const full = resolve(root, safe);
    if (!full.startsWith(root + sep)) throw new Error('Resolved path escapes the storage root');
    return full;
  }

  return {
    name: 'local',

    async put(key, body: Readable) {
      const target = pathFor(key);
      await mkdir(dirname(target), { recursive: true });
      await pipeline(body, createWriteStream(target, { flags: 'wx', mode: 0o600 }));
      const info = await stat(target);
      return { key, sizeBytes: info.size };
    },

    async get(key) {
      const target = pathFor(key);
      try {
        await stat(target);
      } catch {
        throw new StorageObjectMissingError(key);
      }
      return createReadStream(target);
    },

    async delete(key) {
      await rm(pathFor(key), { force: true });
    },

    signedDownloadUrl() {
      // Local files are served through the API (authorised streaming), not by URL.
      return Promise.resolve(null);
    },
  };
}

