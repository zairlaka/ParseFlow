import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetDatabase, TEST_ADMIN_TOKEN, type TestApp } from './helpers/testApp.js';
import { minimalPdf } from './helpers/fixtures.js';

const SAMPLES = fileURLToPath(new URL('../../../samples/documents/', import.meta.url));

describe('document preview', () => {
  let t: TestApp;
  let projectId: string;

  beforeAll(() => {
    t = createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t.db);
    projectId = (await t.db.project.create({ data: { name: 'Preview project' } })).id;
  });
  afterAll(async () => {
    await t.close();
  });

  async function upload(filename: string, body: Buffer, contentType: string): Promise<string> {
    const res = await request(t.app)
      .post(`/api/projects/${projectId}/documents`)
      .set('Authorization', `Bearer ${TEST_ADMIN_TOKEN}`)
      .attach('files', body, { filename, contentType })
      .expect(201);
    return res.body.data[0].document.id as string;
  }

  it('downloads the original by default', async () => {
    const id = await upload('contract.pdf', minimalPdf(), 'application/pdf');
    const res = await request(t.app).get(`/api/projects/${projectId}/documents/${id}/file`).expect(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="contract\.pdf"/);
    expect(res.headers['content-security-policy']).toBeUndefined();
  });

  it('shows a PDF inline with a policy that stops the file running anything', async () => {
    const id = await upload('contract.pdf', minimalPdf(), 'application/pdf');
    const res = await request(t.app).get(`/api/projects/${projectId}/documents/${id}/file?disposition=inline`).expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^inline; filename="contract\.pdf"/);
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['content-security-policy']).toContain('frame-ancestors http://localhost:3000');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('never shows a Word file inline, even when asked to', async () => {
    const docx = readFileSync(`${SAMPLES}project_specifications.docx`);
    const id = await upload(
      'project_specifications.docx',
      docx,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    const res = await request(t.app).get(`/api/projects/${projectId}/documents/${id}/file?disposition=inline`).expect(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    expect(res.headers['content-security-policy']).toBeUndefined();
  });

  it('returns stored page text in page order, for files a browser cannot show', async () => {
    const id = await upload('contract.pdf', minimalPdf(), 'application/pdf');
    await t.db.documentPage.createMany({
      data: [
        { documentId: id, pageNumber: 2, text: 'Page two text', parserName: 'test' },
        { documentId: id, pageNumber: 1, text: 'Page one text', parserName: 'test', ocrApplied: true, ocrConfidence: 0.91 },
      ],
    });
    const res = await request(t.app).get(`/api/projects/${projectId}/documents/${id}/pages`).expect(200);
    const pages = res.body.data as { pageNumber: number }[];
    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2]);
    expect(res.body.data[0]).toMatchObject({ text: 'Page one text', ocrApplied: true, ocrConfidence: 0.91 });
  });

  it('returns 404 for a document that belongs to another project', async () => {
    const id = await upload('contract.pdf', minimalPdf(), 'application/pdf');
    const other = (await t.db.project.create({ data: { name: 'Other' } })).id;
    await request(t.app).get(`/api/projects/${other}/documents/${id}/pages`).expect(404);
  });
});
