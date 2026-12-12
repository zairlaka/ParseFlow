import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { models } from '@llamaindex/liteparse';

const run = promisify(execFile);

export type OcrBackend = 'ocria-nano' | 'tesseract' | 'none';

export interface OcrResolution {
  backend: OcrBackend;
  /** Human-readable note stored as a processing warning when the preferred engine is unavailable. */
  warning: string | null;
}

async function tesseractAvailable(): Promise<boolean> {
  try {
    await run('tesseract', ['--version'], { timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Picks the OCR engine that is actually usable on this machine. OCRia-nano is
 * preferred when its model package is fully installed (`lit models pull ocria-nano`).
 * Otherwise Tesseract is used if its binary is present. The choice is recorded per page,
 * so a reviewer can see which engine read which text.
 */
export async function resolveOcrBackend(preferred: 'ocria-nano' | 'tesseract', ocrEnabled: boolean): Promise<OcrResolution> {
  if (!ocrEnabled) return { backend: 'none', warning: 'OCR is disabled; scanned pages will have no text.' };
  const ocriaInstalled = models.list().some((m) => m.name === 'ocria-nano' && m.complete);
  if (preferred === 'ocria-nano' && ocriaInstalled) return { backend: 'ocria-nano', warning: null };
  if (await tesseractAvailable()) {
    const warning =
      preferred === 'ocria-nano'
        ? 'OCRia-nano is not installed, so Tesseract was used. Run "npx lit models pull ocria-nano" for the preferred engine.'
        : null;
    return { backend: 'tesseract', warning };
  }
  return {
    backend: 'none',
    warning: 'No OCR engine is available. Install OCRia-nano (npx lit models pull ocria-nano) or Tesseract.',
  };
}
