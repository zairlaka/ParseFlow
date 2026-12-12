import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetDatabase, type TestApp } from './helpers/testApp.js';
import { minimalPdf } from './helpers/fixtures.js';

const SAMPLES = fileURLToPath(new URL('../../../samples/documents/', import.meta.url));
function tesseractInstalled(): boolean {
  try {
    execFileSync('tesseract', ['--version'], { stdio: 'ignore', timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}
const HAS_TESSERACT = tesseractInstalled();

describe('document processing pipeline', () => {
  let t: TestApp;
  let projectId: string;

  beforeAll(() => {
    t = createTestApp({ OCR_MODEL: 'tesseract' });
  });
  beforeEach(async () => {
    await resetDatabase(t.db);
    t.queue.enqueued.length = 0;
    projectId = (await t.db.project.create({ data: { name: 'Pipeline project' } })).id;
  });
  afterAll(async () => {
    await t.close();
  });

  async function upload(filename: string, body: Buffer, contentType: string): Promise<string> {
    const res = await request(t.app)
      .post(`/api/projects/${projectId}/documents`)
      .attach('files', body, { filename, contentType })
      .expect(201);
    return res.body.data[0].document.id as string;
  }

  async function jobFor(documentId: string) {
    return t.db.processingJob.findFirstOrThrow({ where: { documentId } });
  }

  it('parses a digital PDF, stores every page, classifies it, and routes a missing required field to review', async () => {
    const docId = await upload('construction_contract.pdf', readFileSync(`${SAMPLES}construction_contract.pdf`), 'application/pdf');
    expect(t.queue.enqueued).toHaveLength(1);
    const job = await jobFor(docId);
    expect(job.status).toBe('queued');

    await t.pipeline.run(job.id);

    const doc = await t.db.document.findUniqueOrThrow({ where: { id: docId } });
    // The sample contract deliberately omits a completion date, so extraction raises a per-document
    // missing flag and the document is routed to review. Parsing itself succeeded.
    expect(doc.status).toBe('needs_review');
    expect(doc.documentType).toBe('construction_contract');
    expect(doc.pageCount).toBe(3);
    const flags = await t.db.reviewFlag.findMany({ where: { dedupeKey: `missing:completion_date:doc:${docId}` } });
    expect(flags).toHaveLength(1);
    expect(flags[0]?.status).toBe('open');
    expect(doc.parserName).toBe('liteparse');
    const pages = await t.db.documentPage.findMany({ where: { documentId: docId }, orderBy: { pageNumber: 'asc' } });
    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2, 3]);
    expect(pages[0]?.text).toContain('Harbourview');
    expect(pages.every((p) => !p.ocrApplied)).toBe(true);
    expect((await jobFor(docId)).status).toBe('completed');
  });

  it('is idempotent: running a completed job again changes nothing and does not duplicate pages', async () => {
    const docId = await upload('project_proposal.pdf', readFileSync(`${SAMPLES}project_proposal.pdf`), 'application/pdf');
    const job = await jobFor(docId);
    await t.pipeline.run(job.id);
    const before = await t.db.documentPage.count({ where: { documentId: docId } });
    await t.pipeline.run(job.id);
    await t.pipeline.run(job.id);
    expect(await t.db.documentPage.count({ where: { documentId: docId } })).toBe(before);
    expect((await jobFor(docId)).attempts).toBe(1);
  });

  it('processes a DOCX through Mammoth and records the logical page', async () => {
    const docId = await upload('project_specifications.docx', readFileSync(`${SAMPLES}project_specifications.docx`), 'application/octet-stream');
    await t.pipeline.run((await jobFor(docId)).id);
    const doc = await t.db.document.findUniqueOrThrow({ where: { id: docId } });
    expect(doc.status).toBe('completed');
    expect(doc.parserName).toBe('mammoth');
    expect(doc.pageCount).toBe(1);
  });

  it.skipIf(!HAS_TESSERACT)('routes a scanned PDF through OCR and marks the document with the OCR engine', async () => {
    const docId = await upload('scanned_site_report.pdf', readFileSync(`${SAMPLES}scanned_site_report.pdf`), 'application/pdf');
    await t.pipeline.run((await jobFor(docId)).id);
    const doc = await t.db.document.findUniqueOrThrow({ where: { id: docId } });
    expect(doc.ocrEngine).toBe('tesseract');
    expect(['completed', 'completed_with_warnings']).toContain(doc.status);
    const pages = await t.db.documentPage.findMany({ where: { documentId: docId } });
    expect(pages.every((p) => p.ocrApplied)).toBe(true);
    expect(pages.every((p) => p.ocrConfidence !== null && p.ocrConfidence > 0)).toBe(true);
  });

  it('marks a blank PDF as needs_review with a clear message rather than inventing text', async () => {
    const blank = await PDFDocument.create();
    blank.addPage([595, 842]);
    const docId = await upload('blank_scan.pdf', Buffer.from(await blank.save()), 'application/pdf');
    await t.pipeline.run((await jobFor(docId)).id);
    const doc = await t.db.document.findUniqueOrThrow({ where: { id: docId } });
    expect(doc.status).toBe('needs_review');
    expect(doc.errorMessage).toMatch(/No text could be extracted/);
  });

  it('fails a damaged PDF with a safe message after passing the upload content check', async () => {
    const damaged = Buffer.concat([minimalPdf().subarray(0, 40), Buffer.from('\x00\xff corrupted trailer garbage \x01')]);
    const docId = await upload('damaged.pdf', damaged, 'application/pdf');
    await t.pipeline.run((await jobFor(docId)).id);
    const doc = await t.db.document.findUniqueOrThrow({ where: { id: docId } });
    expect(doc.status).toBe('failed');
    expect(doc.errorMessage).toMatch(/could not be read|damaged/);
    expect(doc.errorMessage).not.toMatch(/stack|Error:|at /);
    expect((await jobFor(docId)).status).toBe('failed');
  });

  it('recovers queued jobs after a restart', async () => {
    const docId = await upload('recover.pdf', minimalPdf('Recover'), 'application/pdf');
    t.queue.enqueued.length = 0;
    const n = await t.pipeline.recoverPending();
    expect(n).toBe(1);
    expect(t.queue.enqueued).toEqual([(await jobFor(docId)).id]);
  });
});
