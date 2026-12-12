/**
 * Parser port. Every document parser (LiteParse, PDF.js, Mammoth, Tesseract) implements
 * this interface, so the pipeline never depends on a specific engine.
 */
export type ParserCategory = 'pdf' | 'docx' | 'image';

export interface ParseInput {
  /** Absolute path to a local copy of the document. Parsers stream from disk; never load whole files unnecessarily. */
  path: string;
  category: ParserCategory;
}

export interface TextBlock {
  text: string;
  /** Position in PDF points (or pixels for images) relative to the page origin. Null when the parser gives none. */
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
  /** OCR engine confidence in [0,1] for this block. Not a field-extraction confidence. */
  confidence: number | null;
}

export interface ParsedPage {
  pageNumber: number;
  width: number | null;
  height: number | null;
  text: string;
  blocks: TextBlock[];
  /** True when the text layer looked absent or unreliable for this page. */
  needsOcr: boolean;
  ocrApplied: boolean;
  ocrEngine: string | null;
  /** Mean OCR block confidence for this page, when OCR ran. */
  ocrConfidence: number | null;
  parserName: string;
}

export interface ParseOutput {
  parserName: string;
  pageCount: number;
  /** For DOCX, pages are logical (no pagination): pageNumber is 1 and `pageKind` is "logical". */
  pageKind: 'physical' | 'logical';
  pages: ParsedPage[];
  warnings: string[];
}

export interface DocumentParserProvider {
  readonly name: string;
  supports(category: ParserCategory): boolean;
  parse(input: ParseInput): Promise<ParseOutput>;
}

export type ParseFailureCode = 'corrupt_document' | 'password_protected' | 'ocr_unavailable' | 'parser_error';

/** Domain error for parse failures. Messages are safe to show to users; internals are logged, not returned. */
export class ParseFailure extends Error {
  constructor(
    public readonly code: ParseFailureCode,
    message: string,
  ) {
    super(message);
    this.name = 'ParseFailure';
  }
}

/** Pages with fewer than this many characters of extracted text are treated as scanned. */
export const MIN_TEXT_CHARS_PER_PAGE = 40;
