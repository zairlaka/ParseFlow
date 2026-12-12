/**
 * Deterministic normalisers. Each returns either a normalised value or null, so an
 * unparseable value is never silently coerced into a number or date.
 * Dates are dd/mm/yyyy by default (UK). Ambiguous formats are not guessed.
 */

export interface Money {
  amount: number;
  currency: string | null;
}

const CURRENCY_SYMBOLS: Record<string, string> = { $: 'USD', '£': 'GBP', '€': 'EUR' };

/** First monetary token in a string, e.g. "USD 250,000.00 (two hundred…)" or "£52,300". */
export function parseMoney(raw: string): Money | null {
  const m = /(USD|GBP|EUR|\$|£|€)?\s*(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)(?:\s*(USD|GBP|EUR))?/.exec(raw);
  if (!m) return null;
  const amount = Number(m[2]?.replace(/,/g, ''));
  if (!Number.isFinite(amount)) return null;
  const symbol = m[1];
  const code = symbol ? (CURRENCY_SYMBOLS[symbol] ?? symbol) : (m[3] ?? null);
  return { amount, currency: code };
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

/** Returns an ISO yyyy-mm-dd string, or null when the text is not a real calendar date. */
export function parseDate(raw: string): string | null {
  const text = raw.trim().replace(/[.,]+$/, '');
  let y: number | undefined;
  let mo: number | undefined;
  let d: number | undefined;

  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!m) {
    m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(text);
    if (m) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  if (!m) {
    m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})$/.exec(text);
    if (m) {
      d = Number(m[1]);
      mo = MONTHS[m[2]?.toLowerCase() ?? ''];
      y = Number(m[3]);
      if (!mo) return null;
    }
  }
  if (!m || y === undefined || mo === undefined || d === undefined) return null;
  if (y < 1990 || y > 2100) return null;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return `${String(y)}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Percentage in [0, 100]. "5%" -> 5. */
export function parsePercent(raw: string): number | null {
  const m = /(\d{1,3}(?:\.\d+)?)\s*%/.exec(raw);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 100 ? n : null;
}

/** Plain number with optional thousands separators. */
export function parseNumber(raw: string): number | null {
  const m = /^-?\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^-?\d+(?:\.\d+)?$/.exec(raw.trim());
  if (!m) return null;
  const n = Number(raw.trim().replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** "120 m3", "1,215 m2" -> { quantity, unit }. */
export function parseQuantityWithUnit(raw: string): { quantity: number; unit: string | null } | null {
  const m = /^(-?[\d,]+(?:\.\d+)?)\s*([A-Za-z0-9²³/]+)?$/.exec(raw.trim());
  if (!m) return null;
  const quantity = parseNumber(m[1] ?? '');
  if (quantity === null) return null;
  return { quantity, unit: m[2] ?? null };
}

/** "30 days from invoice" -> "30 days". Falls back to the trimmed text when no day count exists. */
export function parsePaymentTerms(raw: string): string | null {
  const days = /(\d{1,3})\s*days?/i.exec(raw);
  if (days) return `${String(Number(days[1]))} days`;
  const text = raw.trim().replace(/[.;]+$/, '');
  return text.length > 0 ? text : null;
}

const LEGAL_SUFFIX = /\b(limited|ltd|llp|plc|inc|company|co)\b\.?/gi;

/** Comparison key for company names: case, punctuation, legal suffixes and "the" removed. */
export function canonicalCompanyName(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(LEGAL_SUFFIX, '')
    .replace(/\bthe\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Dice coefficient on character bigrams, 0..1. Used only to decide "probably the same name". */
export function bigramSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const grams = (s: string): Map<string, number> => {
    const map = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      map.set(g, (map.get(g) ?? 0) + 1);
    }
    return map;
  };
  const ga = grams(a);
  const gb = grams(b);
  let overlap = 0;
  for (const [g, n] of ga) overlap += Math.min(n, gb.get(g) ?? 0);
  const total = (a.length - 1) + (b.length - 1);
  return total > 0 ? (2 * overlap) / total : 0;
}

/** Stable slug for subjects such as material names: "Insulation board 75mm" -> "insulation-board-75mm". */
export function slugify(raw: string): string {
  return raw.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
