import mammoth from 'mammoth';
import type { DocumentParserProvider, ParsedPage, ParseInput, ParseOutput } from './parser.types.js';
import { ParseFailure } from './parser.types.js';

const PARSER_NAME = 'mammoth';

/**
 * DOCX text extraction via Mammoth. DOCX has no fixed pagination, so the whole
 * document is one logical page. Page numbers are therefore never claimed for DOCX
 * evidence; the extraction layer records the paragraph position instead.
 */
export function createDocxProvider(): DocumentParserProvider {
  return {
    name: PARSER_NAME,
    supports: (category) => category === 'docx',

    async parse(input: ParseInput): Promise<ParseOutput> {
      let text: string;
      const warnings: string[] = [];
      try {
        const result = await mammoth.extractRawText({ path: input.path });
        text = result.value;
        for (const m of result.messages) warnings.push(`Mammoth: ${m.type}`);
      } catch {
        throw new ParseFailure('corrupt_document', 'The Word document could not be read. It may be damaged.');
      }
      const page: ParsedPage = {
        pageNumber: 1,
        width: null,
        height: null,
        text: text.trim(),
        blocks: text
          .split(/\n+/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => ({ text: line, x: null, y: null, width: null, height: null, confidence: null })),
        needsOcr: false,
        ocrApplied: false,
        ocrEngine: null,
        ocrConfidence: null,
        parserName: PARSER_NAME,
      };
      return { parserName: PARSER_NAME, pageCount: 1, pageKind: 'logical', pages: [page], warnings };
    },
  };
}
