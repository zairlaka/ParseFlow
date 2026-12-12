import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetDatabase, type TestApp } from './helpers/testApp.js';
import { minimalDocx, minimalJpeg, minimalPdf, minimalPng } from './helpers/fixtures.js';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describe('document upload', () => {
  let t: TestApp;
  let projectId: string;

  beforeAll(() => {
    rmSync(join(process.cwd(), 'test', '.tmp-uploads'), { recursive: true, force: true });
    t = createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(t.db);
    const project = await t.db.project.create({ data: { name: 'Upload Test Project' } });
    projectId = project.id;
  });

  afterAll(async () => {
    await t.close();
  });

  const uploadUrl = () => `/api/projects/${projectId}/documents`;

  it('accepts a valid PDF, stores the original and queues processing', async () => {
    const pdf = minimalPdf();
    const res = await request(t.app)
      .post(uploadUrl())
      .attach('files', pdf, { filename: 'construction_contract.pdf', contentType: 'application/pdf' })
      .expect(201);

    const [item] = res.body.data;
    expect(item.status).toBe('accepted');
    expect(item.document).toMatchObject({ status: 'queued', extension: 'pdf', mimeType: 'application/pdf', sha256: sha(pdf) });

    const row = await t.db.document.findUniqueOrThrow({ where: { id: item.document.id } });
    expect(existsSync(join(t.config.storage.localPath, row.storageKey))).toBe(true);
    expect(readFileSync(join(t.config.storage.localPath, row.storageKey)).equals(pdf)).toBe(true);
    const job = await t.db.processingJob.findFirstOrThrow({ where: { documentId: row.id } });
    expect(job.status).toBe('queued');
  });

  it('accepts a valid DOCX', async () => {
    const docx = await minimalDocx();
    const res = await request(t.app)
      .post(uploadUrl())
      .attach('files', docx, { filename: 'project_specifications.docx', contentType: 'application/octet-stream' })
      .expect(201);
    expect(res.body.data[0].document.extension).toBe('docx');
    expect(res.body.data[0].document.mimeType).toMatch(/wordprocessingml/);
  });

  it('accepts PNG and JPEG images', async () => {
    const res = await request(t.app)
      .post(uploadUrl())
      .attach('files', minimalPng(), { filename: 'scanned_invoice.png', contentType: 'image/png' })
      .attach('files', minimalJpeg(), { filename: 'material_schedule.jpg', contentType: 'image/jpeg' })
      .expect(201);
    expect(res.body.summary).toEqual({ accepted: 2, total: 2 });
    const extensions = (res.body.data as { document: { extension: string } }[]).map((d) => d.document.extension).sort();
    expect(extensions).toEqual(['jpg', 'png']);
  });

  it('rejects a disallowed extension without storing anything', async () => {
    const res = await request(t.app)
      .post(uploadUrl())
      .attach('files', Buffer.from('MZ-not-a-document'), { filename: 'setup.exe', contentType: 'application/x-msdownload' })
      .expect(422);
    expect(res.body.data[0]).toMatchObject({ status: 'rejected', rejection: { code: 'unsupported_extension' } });
    expect(await t.db.document.count({ where: { projectId } })).toBe(0);
  });

  it('does not trust the client MIME type: a PNG renamed to .pdf is rejected', async () => {
    const res = await request(t.app)
      .post(uploadUrl())
      .attach('files', minimalPng(), { filename: 'invoice.pdf', contentType: 'application/pdf' })
      .expect(422);
    expect(res.body.data[0].rejection.code).toBe('content_mismatch');
  });

  it('rejects an empty file', async () => {
    const res = await request(t.app)
      .post(uploadUrl())
      .attach('files', Buffer.alloc(0), { filename: 'blank.pdf', contentType: 'application/pdf' })
      .expect(422);
    expect(res.body.data[0].rejection.code).toBe('empty_file');
  });

  it('rejects a corrupted PDF whose bytes are not recognisable', async () => {
    const res = await request(t.app)
      .post(uploadUrl())
      .attach('files', Buffer.from('this is not really a pdf at all, just text'), { filename: 'damaged.pdf', contentType: 'application/pdf' })
      .expect(422);
    expect(res.body.data[0].rejection.code).toBe('unrecognised_content');
  });

  it('rejects an oversized file with 413 and a readable message', async () => {
    const small = createTestApp({ MAX_UPLOAD_MB: '0.001' });
    try {
      const res = await request(small.app)
        .post(uploadUrl())
        .attach('files', Buffer.alloc(4096, 0x41), { filename: 'huge.pdf', contentType: 'application/pdf' })
        .expect(413);
      expect(res.body.error.code).toBe('payload_too_large');
      expect(res.body.error.message).toMatch(/MB or smaller/);
    } finally {
      await small.close();
    }
  });

  it('enforces the maximum file count', async () => {
    const limited = createTestApp({ MAX_FILES_PER_UPLOAD: '2' });
    try {
      const pdf = minimalPdf();
      const res = await request(limited.app)
        .post(`/api/projects/${projectId}/documents`)
        .attach('files', pdf, { filename: 'a.pdf', contentType: 'application/pdf' })
        .attach('files', minimalPdf('B'), { filename: 'b.pdf', contentType: 'application/pdf' })
        .attach('files', minimalPdf('C'), { filename: 'c.pdf', contentType: 'application/pdf' })
        .expect(413);
      expect(res.body.error.message).toMatch(/at most 2 files/);
    } finally {
      await limited.close();
    }
  });

  it('detects a duplicate by SHA-256 within the project and points to the original', async () => {
    const pdf = minimalPdf('Duplicate test');
    const first = await request(t.app)
      .post(uploadUrl())
      .attach('files', pdf, { filename: 'invoice_1042.pdf', contentType: 'application/pdf' })
      .expect(201);
    const second = await request(t.app)
      .post(uploadUrl())
      .attach('files', pdf, { filename: 'invoice_copy.pdf', contentType: 'application/pdf' })
      .expect(422);
    expect(second.body.data[0]).toMatchObject({
      status: 'duplicate',
      existingDocumentId: first.body.data[0].document.id,
    });
    expect(await t.db.document.count({ where: { projectId } })).toBe(1);
  });

  it('removes path components from client filenames and never uses them as storage keys', async () => {
    const res = await request(t.app)
      .post(uploadUrl())
      .attach('files', minimalPdf('Traversal'), { filename: '../../../etc/passwd.pdf', contentType: 'application/pdf' })
      .expect(201);
    const doc = res.body.data[0].document as { id: string; originalFilename: string };
    expect(doc.originalFilename).toBe('passwd.pdf');
    const row = await t.db.document.findUniqueOrThrow({ where: { id: doc.id } });
    expect(row.storageKey).toBe(`projects/${projectId}/${doc.id}.pdf`);
    expect(row.storageKey).not.toContain('..');
  });

  it('returns 404 when uploading to a project that does not exist', async () => {
    await request(t.app)
      .post('/api/projects/00000000-0000-4000-8000-000000000000/documents')
      .attach('files', minimalPdf(), { filename: 'x.pdf', contentType: 'application/pdf' })
      .expect(404);
  });

  it('streams the original back byte-for-byte and then deletes it with its record', async () => {
    const pdf = minimalPdf('Round trip');
    const created = await request(t.app)
      .post(uploadUrl())
      .attach('files', pdf, { filename: 'round_trip.pdf', contentType: 'application/pdf' })
      .expect(201);
    const id = created.body.data[0].document.id as string;

    const download = await request(t.app).get(`${uploadUrl()}/${id}/file`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => { cb(null, Buffer.concat(chunks)); });
    }).expect(200);
    expect(Buffer.from(download.body as Buffer).equals(pdf)).toBe(true);
    expect(download.headers['content-disposition']).toContain('attachment');
    expect(download.headers['x-content-type-options']).toBe('nosniff');

    await request(t.app).delete(`${uploadUrl()}/${id}`).expect(204);
    await request(t.app).get(`${uploadUrl()}/${id}`).expect(404);
  });

  it('answers signed-URL requests with a clear error on local storage', async () => {
    const created = await request(t.app)
      .post(uploadUrl())
      .attach('files', minimalPdf('Signed'), { filename: 'signed.pdf', contentType: 'application/pdf' })
      .expect(201);
    const id = created.body.data[0].document.id as string;
    const res = await request(t.app).get(`${uploadUrl()}/${id}/file?mode=signed`).expect(400);
    expect(res.body.error.message).toMatch(/local storage/);
  });

  it('records an audit event for every accepted upload', async () => {
    await request(t.app)
      .post(uploadUrl())
      .attach('files', minimalPdf('Audit'), { filename: 'audit.pdf', contentType: 'application/pdf' })
      .expect(201);
    const events = await t.db.auditEvent.findMany({ where: { projectId, action: 'document.uploaded' } });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0]?.metadata)).not.toMatch(/Audit|pdf-content/);
  });
});
