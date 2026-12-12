import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createParsers } from '../src/container.js';
import { silentLogger } from '../src/common/logger.js';
import { ParseFailure } from '../src/modules/parsing/parser.types.js';
import { testConfig } from './helpers/testApp.js';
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

describe('document parsing', () => {
  let tmp: string;
  let parsers: ReturnType<typeof createParsers>;

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'pf-parse-test-'));
    // OCR is driven by the Tesseract backend here because the OCRia-nano model is an optional, licence-gated download.
    parsers = createParsers(testConfig({ OCR_MODEL: 'tesseract' }), silentLogger);
  });
  afterAll(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('extracts text from a multi-page digital PDF and keeps page numbers', async () => {
    const out = await parsers.parse({ path: `${SAMPLES}construction_contract.pdf`, category: 'pdf' });
    expect(out.pageCount).toBe(3);
    expect(out.pageKind).toBe('physical');
    expect(out.pages.map((p) => p.pageNumber)).toEqual([1, 2, 3]);
    expect(out.pages[0]?.text).toContain('Harbourview Commercial Tower');
    expect(out.pages[1]?.text).toContain('USD 250,000.00');
    expect(out.pages.every((p) => !p.ocrApplied)).toBe(true);
  });

  it('reads DOCX as one logical page without claiming physical page numbers', async () => {
    const out = await parsers.parse({ path: `${SAMPLES}project_specifications.docx`, category: 'docx' });
    expect(out.pageKind).toBe('logical');
    expect(out.pages).toHaveLength(1);
    expect(out.pages[0]?.pageNumber).toBe(1);
    expect(out.pages[0]?.text).toContain('Quayside Road, Leeds');
    expect(out.parserName).toBe('mammoth');
  });

  it('keeps table rows readable in a digital PDF', async () => {
    const out = await parsers.parse({ path: `${SAMPLES}material_schedule.pdf`, category: 'pdf' });
    expect(out.pages[0]?.text).toMatch(/Insulation board 75mm\s+1,250/);
  });

  it.skipIf(!HAS_TESSERACT)('routes an image-only scanned PDF through OCR and records the engine', async () => {
    const out = await parsers.parse({ path: `${SAMPLES}scanned_site_report.pdf`, category: 'pdf' });
    expect(out.pageCount).toBe(2);
    for (const page of out.pages) {
      expect(page.needsOcr).toBe(true);
      expect(page.ocrApplied).toBe(true);
      expect(page.ocrEngine).toBe('tesseract');
      expect(page.ocrConfidence).toBeGreaterThan(0);
    }
    expect(out.pages[0]?.text).toMatch(/12 November 2026/);
  });

  it.skipIf(!HAS_TESSERACT)('OCRs a scanned image and reads the invoice number', async () => {
    const out = await parsers.parse({ path: `${SAMPLES}scanned_invoice.png`, category: 'image' });
    expect(out.pages[0]?.ocrApplied).toBe(true);
    expect(out.pages[0]?.text).toMatch(/INV-2026-0442/);
    expect(out.pages[0]?.blocks.every((b) => b.confidence === null || (b.confidence >= 0 && b.confidence <= 1))).toBe(true);
  });

  it('returns no text for a blank PDF (empty document is detected, not invented)', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([595, 842]);
    const path = join(tmp, 'blank.pdf');
    writeFileSync(path, await pdf.save());
    const out = await parsers.parse({ path, category: 'pdf' });
    expect(out.pages.every((p) => p.text.length === 0)).toBe(true);
  });

  it('classifies random bytes named .pdf as a corrupt document', async () => {
    const path = join(tmp, 'corrupt.pdf');
    writeFileSync(path, Buffer.from('not a pdf, just some bytes that look like text'));
    const err = await parsers.parse({ path, category: 'pdf' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ParseFailure);
    expect((err as ParseFailure).code).toBe('corrupt_document');
  });

  it('parses a small valid PDF produced by the upload fixtures', async () => {
    const path = join(tmp, 'fixture.pdf');
    writeFileSync(path, minimalPdf('Fixture project'));
    const out = await parsers.parse({ path, category: 'pdf' });
    expect(out.pages[0]?.text).toContain('Fixture project');
  });
});
