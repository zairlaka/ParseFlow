import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { assertSafeKey, StorageObjectMissingError, type DocumentStorageProvider } from './storage.types.js';

export interface S3StorageOptions {
  region: string;
  bucket: string;
  /** Explicit credentials from env. When omitted the AWS default credential chain is used (never logged). */
  credentials?: { accessKeyId: string; secretAccessKey: string };
  /** Injected in tests so no real AWS call is made. */
  client?: S3Client;
}

export function createS3StorageProvider(opts: S3StorageOptions): DocumentStorageProvider {
  const clientConfig: S3ClientConfig = {
    region: opts.region,
    ...(opts.credentials ? { credentials: opts.credentials } : {}),
  };
  const client = opts.client ?? new S3Client(clientConfig);

  return {
    name: 's3',

    async put(key, body, meta) {
      assertSafeKey(key);
      // Documents are capped by the upload limit, so a single PUT is acceptable here.
      await client.send(
        new PutObjectCommand({
          Bucket: opts.bucket,
          Key: key,
          Body: body,
          ContentLength: meta.sizeBytes,
          ContentType: meta.contentType,
          ServerSideEncryption: 'AES256',
        }),
      );
      return { key, sizeBytes: meta.sizeBytes };
    },

    async get(key) {
      assertSafeKey(key);
      try {
        const out = await client.send(new GetObjectCommand({ Bucket: opts.bucket, Key: key }));
        if (!out.Body) throw new StorageObjectMissingError(key);
        return Readable.from(out.Body.transformToWebStream());
      } catch (err) {
        if (err instanceof NoSuchKey) throw new StorageObjectMissingError(key);
        throw err;
      }
    },

    async delete(key) {
      assertSafeKey(key);
      await client.send(new DeleteObjectCommand({ Bucket: opts.bucket, Key: key }));
    },

    async signedDownloadUrl(key, filename, ttlSeconds) {
      assertSafeKey(key);
      const safeName = filename.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 150);
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: opts.bucket,
          Key: key,
          ResponseContentDisposition: `attachment; filename="${safeName}"`,
        }),
        { expiresIn: Math.min(Math.max(ttlSeconds, 30), 900) },
      );
    },
  };
}
