import { LiteParse, type ParseResult, type ParsedPage as LpPage } from '@llamaindex/liteparse';
import type { Logger } from '../../common/logger.js';
import { MIN_TEXT_CHARS_PER_PAGE, ParseFailure, type DocumentParserProvider, type ParsedPage, type ParseInput, type ParseOutput, type TextBlock } from './parser.types.js';
import { resolveOcrBackend, type OcrBackend } from '../ocr/ocr-engine.js';

export interface LiteParseOptions {
  ocrEnabled: boolean;
  /** Preferred engine: "ocria-nano" (OCRia-nano 1.5.0 model) or "tesseract". Falls back when unavailable. */
  preferredBackend: 'ocria-nano' | 'tesseract';
  logger: Logger;
}

const PARSER_NAME = 'liteparse';

/** Reasons that mean the text layer is missing or unusable. "sparse-text" alone is not enough:
 *  ordinary digital pages with generous whitespace trip it, and OCRing them would add cost for no gain. */
const OCR_REASONS = new Set(['scanned', 'no-text', 'garbled']);

export function needsOcrForPage(c: { needsOcr: boolean; reasons: string[]; textLength: number }): boolean {
  if (!c.needsOcr) return false;
  return c.reasons.some((r) => OCR_REASONS.has(r)) || c.textLength < MIN_TEXT_CHARS_PER_PAGE;
}

function blocksFrom(page: LpPage): TextBlock[] {
  return page.textItems
    .filter((item) => item.text.trim().length > 0)
    .map((item) => ({
      text: item.text,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      confidence: typeof item.confidence === 'number' ? item.confidence : null,
    }));
}

function toPage(page: LpPage, base: { needsOcr: boolean; ocrApplied: boolean; ocrEngine: string | null }): ParsedPage {
  const blocks = blocksFrom(page);
  const confidences = blocks.map((b) => b.confidence).filter((c): c is number => c !== null);
  const ocrConfidence = base.ocrApplied && confidences.length > 0
    ? confidences.reduce((a, b) => a + b, 0) / confidences.length
    : null;
  return {
    pageNumber: page.pageNum,
    width: page.width,
    height: page.height,
    text: page.text.trim(),
    blocks,
    needsOcr: base.needsOcr,
    ocrApplied: base.ocrApplied,
    ocrEngine: base.ocrEngine,
    ocrConfidence,
    parserName: PARSER_NAME,
  };
}

function mapLiteError(err: unknown): ParseFailure {
  const message = err instanceof Error ? err.message : String(err);
  if (/password|encrypted/i.test(message)) return new ParseFailure('password_protected', 'This document is password protected and cannot be read.');
  if (/ocria|model|onnx|tesseract/i.test(message) && /not (installed|found|available)|missing|pull/i.test(message)) {
    return new ParseFailure('ocr_unavailable', 'The OCR engine is not installed on the server. Run the OCR model setup described in the README.');
  }
  if (/invalid|corrupt|damaged|malformed|cannot open|failed to load|unsupported/i.test(message)) {
    return new ParseFailure('corrupt_document', 'The document could not be read. It may be damaged or in an unsupported format.');
  }
  return new ParseFailure('parser_error', 'The document could not be parsed.');
}

/**
 * LiteParse adapter. Strategy, to avoid OCR on every page:
 *  1. Text-only pass over the whole document (cheap, uses the PDF text layer).
 *  2. Complexity check per page (LiteParse.isComplex) to find scanned or sparse pages.
 *  3. OCR runs only for the flagged pages (targetPages), and only when OCR is enabled.
 * Images have no text layer, so they go straight to OCR.
 */
export function createLiteParseProvider(opts: LiteParseOptions): DocumentParserProvider {
  const textOnly = new LiteParse({ ocrEnabled: false, outputFormat: 'json' });

  async function runOcr(input: ParseInput, pages: number[], backend: OcrBackend): Promise<ParseResult | null> {
    if (backend === 'none' || pages.length === 0) return null;
    const ocr = new LiteParse({
      ocrEnabled: true,
      ocrBackend: backend,
      outputFormat: 'json',
      targetPages: pages.join(','),
    });
    return ocr.parse(input.path);
  }

  return {
    name: PARSER_NAME,

    supports: (category) => category === 'pdf' || category === 'image',

    async parse(input): Promise<ParseOutput> {
      const warnings: string[] = [];
      try {
        const resolution = await resolveOcrBackend(opts.preferredBackend, opts.ocrEnabled);
        if (resolution.warning) warnings.push(resolution.warning);
        const backend = resolution.backend;

        if (input.category === 'image') {
          if (backend === 'none') {
            throw new ParseFailure('ocr_unavailable', 'This image needs OCR, which is not available on the server.');
          }
          const ocrResult = await runOcr(input, [1], backend);
          const page = ocrResult?.pages[0];
          const pages = page ? [toPage(page, { needsOcr: true, ocrApplied: true, ocrEngine: backend })] : [];
          return { parserName: PARSER_NAME, pageCount: 1, pageKind: 'physical', pages, warnings };
        }

        const base = await textOnly.parse(input.path);
        const complexity = await textOnly.isComplex(input.path);
        const flagged = complexity.filter(needsOcrForPage).map((c) => c.pageNumber);
        if (flagged.length > 0 && backend === 'none') {
          warnings.push(`Pages ${flagged.join(', ')} have little selectable text and no OCR engine is available; their content may be incomplete.`);
        }
        const ocrResult = await runOcr(input, flagged, backend);
        const ocrByPage = new Map((ocrResult?.pages ?? []).map((p) => [p.pageNum, p] as const));

        const pages = base.pages.map((page) => {
          const ocrPage = ocrByPage.get(page.pageNum);
          if (ocrPage) {
            return toPage(ocrPage, { needsOcr: true, ocrApplied: true, ocrEngine: backend });
          }
          return toPage(page, { needsOcr: flagged.includes(page.pageNum), ocrApplied: false, ocrEngine: null });
        });
        return { parserName: PARSER_NAME, pageCount: base.totalPages, pageKind: 'physical', pages, warnings };
      } catch (err) {
        if (err instanceof ParseFailure) throw err;
        opts.logger.warn('liteparse_failed', { category: input.category, error: err });
        throw mapLiteError(err);
      }
    },
  };
}
