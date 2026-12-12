import type { DocumentParserProvider, ParseInput, ParseOutput, ParserCategory } from './parser.types.js';
import { ParseFailure } from './parser.types.js';

/**
 * Chooses a parser for a document category. Each category has an ordered list
 * of candidates; the first one that supports it is used. Falling through to a
 * second engine only happens for failures that are engine-specific, never for
 * corrupt files (which would fail the same way everywhere).
 */
export interface ParserRouter {
  parse(input: ParseInput): Promise<ParseOutput>;
}

export function createParserRouter(candidates: DocumentParserProvider[]): ParserRouter {
  return {
    async parse(input) {
      const usable = candidates.filter((c) => c.supports(input.category));
      if (usable.length === 0) {
        throw new ParseFailure('parser_error', `No parser is configured for ${input.category} documents.`);
      }
      let lastError: unknown;
      for (const parser of usable) {
        try {
          return await parser.parse(input);
        } catch (err) {
          lastError = err;
          if (err instanceof ParseFailure && (err.code === 'corrupt_document' || err.code === 'password_protected')) throw err;
        }
      }
      throw lastError;
    },
  };
}

export function categoryFor(extension: string): ParserCategory {
  if (extension === 'pdf') return 'pdf';
  if (extension === 'docx') return 'docx';
  return 'image';
}
