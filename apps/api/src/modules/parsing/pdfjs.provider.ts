import { readFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { DocumentParserProvider, ParsedPage, ParseInput, ParseOutput, TextBlock } from './parser.types.js';
import { MIN_TEXT_CHARS_PER_PAGE, ParseFailure } from './parser.types.js';

const PARSER_NAME = 'pdfjs-text';

/** Shape of the text items PDF.js returns (TextItem | TextMarkedContent). */
interface PdfTextItem {
  str: string;
  transform: number[];
  width?: number;
  height?: number;
}

/**
 * Digital-text PDF extraction with PDF.js. No OCR: pages with little text are
 * flagged so the caller can route them to OCR. Used when LiteParse is not chosen.
 */
export function createPdfJsTextProvider(): DocumentParserProvider {
  return {
    name: PARSER_NAME,
    supports: (category) => category === 'pdf',

    async parse(input: ParseInput): Promise<ParseOutput> {
      if (input.category !== 'pdf') throw new ParseFailure('parser_error', 'Only PDF is supported by this parser.');
      let task;
      let doc;
      try {
        const data = new Uint8Array(await readFile(input.path));
        task = getDocument({ data, useSystemFonts: false, disableFontFace: true });
        doc = await task.promise;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/password/i.test(msg)) throw new ParseFailure('password_protected', 'This document is password protected and cannot be read.');
        throw new ParseFailure('corrupt_document', 'The PDF could not be read. It may be damaged.');
      }

      const pages: ParsedPage[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const content = await page.getTextContent();
        const blocks: TextBlock[] = [];
        for (const item of content.items as PdfTextItem[]) {
          if (!('str' in item) || item.str.trim() === '') continue;
          // transform = [a, b, c, d, e, f]; e and f are the page-space origin.
          const x = item.transform[4] ?? null;
          const y = item.transform[5] ?? null;
          blocks.push({ text: item.str, x, y, width: item.width ?? null, height: item.height ?? null, confidence: null });
        }
        const text = blocks.map((b) => b.text).join(' ').replace(/\s+/g, ' ').trim();
        const viewport = page.getViewport({ scale: 1 });
        pages.push({
          pageNumber: n,
          width: viewport.width,
          height: viewport.height,
          text,
          blocks,
          needsOcr: text.length < MIN_TEXT_CHARS_PER_PAGE,
          ocrApplied: false,
          ocrEngine: null,
          ocrConfidence: null,
          parserName: PARSER_NAME,
        });
      }
      await task.destroy();
      return { parserName: PARSER_NAME, pageCount: doc.numPages, pageKind: 'physical', pages, warnings: [] };
    },
  };
}
