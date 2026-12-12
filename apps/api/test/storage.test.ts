import { Readable } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand, S3Client, NoSuchKey } from '@aws-sdk/client-s3';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLocalStorageProvider } from '../src/modules/storage/local.storage.js';
import { createS3StorageProvider } from '../src/modules/storage/s3.storage.js';
import { assertSafeKey, StorageObjectMissingError } from '../src/modules/storage/storage.types.js';

async function readAll(s: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of s) chunks.push(Buffer.from(c as Buffer));
  return Buffer.concat(chunks);
}

describe('storage keys', () => {
  it.each(['../secret', 'a/../../b', '/etc/passwd', 'a//b', '', '.hidden'])('rejects unsafe key %j', (key) => {
    expect(() => assertSafeKey(key)).toThrow(/Unsafe/);
  });
  it('accepts server-generated keys', () => {
    expect(assertSafeKey('projects/abc/123.pdf')).toBe('projects/abc/123.pdf');
  });
});

describe('LocalStorageProvider', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'pf-local-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('round-trips an object and reports its size', async () => {
    const store = createLocalStorageProvider(root);
    const info = await store.put('projects/p1/doc.pdf', Readable.from([Buffer.from('hello')]), { contentType: 'application/pdf', sizeBytes: 5 });
    expect(info).toEqual({ key: 'projects/p1/doc.pdf', sizeBytes: 5 });
    expect((await readAll(await store.get('projects/p1/doc.pdf'))).toString()).toBe('hello');
  });

  it('refuses a traversal key and never writes outside the root', async () => {
    const store = createLocalStorageProvider(root);
    await expect(store.put('../escape.txt', Readable.from([Buffer.from('x')]), { contentType: 'text/plain', sizeBytes: 1 })).rejects.toThrow(/Unsafe/);
  });

  it('reports a missing object distinctly and tolerates deleting it twice', async () => {
    const store = createLocalStorageProvider(root);
    await expect(store.get('projects/none/x.pdf')).rejects.toBeInstanceOf(StorageObjectMissingError);
    await expect(store.delete('projects/none/x.pdf')).resolves.toBeUndefined();
  });

  it('does not offer signed URLs for local files', async () => {
    expect(await createLocalStorageProvider(root).signedDownloadUrl('projects/a/b.pdf', 'b.pdf', 60)).toBeNull();
  });
});

describe('S3StorageProvider (AWS SDK mocked; no network or credentials)', () => {
  const s3Mock = mockClient(S3Client);

  beforeEach(() => {
    s3Mock.reset();
  });

  it('uploads with server-side encryption and the expected bucket and key', async () => {
    s3Mock.on(PutObjectCommand).resolves({});
    const store = createS3StorageProvider({ region: 'eu-west-2', bucket: 'parseflow-test', client: new S3Client({ region: 'eu-west-2' }) });
    await store.put('projects/p/doc.pdf', Readable.from([Buffer.from('abc')]), { contentType: 'application/pdf', sizeBytes: 3 });
    const call = s3Mock.commandCalls(PutObjectCommand)[0];
    expect(call?.args[0].input).toMatchObject({ Bucket: 'parseflow-test', Key: 'projects/p/doc.pdf', ServerSideEncryption: 'AES256', ContentType: 'application/pdf' });
  });

  it('maps NoSuchKey to StorageObjectMissingError', async () => {
    s3Mock.on(GetObjectCommand).rejects(new NoSuchKey({ message: 'missing', $metadata: {} }));
    const store = createS3StorageProvider({ region: 'eu-west-2', bucket: 'b', client: new S3Client({ region: 'eu-west-2' }) });
    await expect(store.get('projects/p/x.pdf')).rejects.toBeInstanceOf(StorageObjectMissingError);
  });

  it('deletes the object by key', async () => {
    s3Mock.on(DeleteObjectCommand).resolves({});
    const store = createS3StorageProvider({ region: 'eu-west-2', bucket: 'b', client: new S3Client({ region: 'eu-west-2' }) });
    await store.delete('projects/p/x.pdf');
    expect(s3Mock.commandCalls(DeleteObjectCommand)).toHaveLength(1);
  });

  it('issues a short-lived presigned URL with an attachment disposition', async () => {
    const store = createS3StorageProvider({
      region: 'eu-west-2',
      bucket: 'b',
      client: new S3Client({ region: 'eu-west-2', credentials: { accessKeyId: 'TESTKEYID', secretAccessKey: 'TESTSECRET' } }),
    });
    const url = await store.signedDownloadUrl('projects/p/x.pdf', 'invoice "final".pdf', 120);
    expect(url).toMatch(/X-Amz-Expires=120/);
    expect(url).toContain('response-content-disposition=attachment');
    expect(url).not.toContain('TESTSECRET');
  });
});
