import { parseMoney, parseNumber, parseQuantityWithUnit, slugify } from './normalizers.js';

/**
 * Header-driven table extraction for material schedules and purchase orders. The header row
 * names the columns, so a PO ("Description | Unit | Quantity") and a schedule
 * ("Material | Quantity | Unit") map to the same fields regardless of order.
 * Cells are split on runs of two or more spaces, which is how layout-preserving text
 * extraction separates columns.
 */
export type MaterialField = 'material_name' | 'material_quantity' | 'material_unit' | 'unit_price' | 'total_price';

export interface CellValue {
  raw: string;
  value: number | string | null;
  currency?: string | null;
  unit?: string | null;
}

export interface TableRowResult {
  subject: string;
  cells: Partial<Record<MaterialField, CellValue>>;
  evidence: string;
  page: number;
}

const HEADER_MAP: { test: RegExp; field: MaterialField }[] = [
  { test: /^(material|description|item)$/i, field: 'material_name' },
  { test: /^quantity$/i, field: 'material_quantity' },
  { test: /^unit$/i, field: 'material_unit' },
  { test: /^unit price$/i, field: 'unit_price' },
  { test: /^(total|line total|amount)$/i, field: 'total_price' },
];

const HEADER_TRIGGER = /(quantity|unit price)/i;

export function extractMaterialRows(pageText: string, pageNumber: number): TableRowResult[] {
  const lines = pageText.split('\n').map((l) => l.replace(/\s+$/, ''));
  const headerIdx = lines.findIndex((l) => HEADER_TRIGGER.test(l) && headerCells(l).length >= 2);
  if (headerIdx < 0) return [];
  const header = headerCells(lines[headerIdx] ?? '');
  const columns = header.map((h) => HEADER_MAP.find((m) => m.test.test(h.trim()))?.field ?? null);
  if (!columns.includes('material_name') || !columns.includes('material_quantity')) return [];

  const rows: TableRowResult[] = [];
  for (const line of lines.slice(headerIdx + 1)) {
    // OCR puts blank lines between rows, so blanks are skipped. A total line ends the table.
    if (line.trim() === '') continue;
    if (/^total/i.test(line.trim())) break;
    let cells = splitCells(line);
    // OCR often leaves single spaces between columns. For the common [name, quantity] layout, split on the last quantity token.
    if (cells.length < header.length && header.length === 2) {
      const m = /^(.+?)\s+(-?[\d,]+(?:\.\d+)?\s*(?:m2|m3|m|t|kg|nr|no|each|lm|l))$/i.exec(line.trim());
      if (m) cells = [m[1] ?? '', m[2] ?? ''];
    }
    if (cells.length < 2) continue;
    const row: TableRowResult = { subject: '', cells: {}, evidence: line.trim(), page: pageNumber };
    cells.forEach((raw, i) => {
      const field = columns[i];
      if (!field) return;
      row.cells[field] = cellValue(field, raw);
    });
    // Some layouts put the unit inside the quantity cell ("120 m3"). Use it when there is no Unit column.
    const qtyCell = row.cells.material_quantity;
    if (!row.cells.material_unit && qtyCell?.unit) row.cells.material_unit = { raw: qtyCell.unit, value: qtyCell.unit.toLowerCase() };
    const name = row.cells.material_name?.raw;
    const qty = row.cells.material_quantity;
    if (!name || !qty || qty.value === null) continue;
    row.subject = slugify(name);
    rows.push(row);
  }
  return rows;
}

const KNOWN_HEADERS = ['Material', 'Description', 'Item', 'Quantity', 'Unit price', 'Unit', 'Line total', 'Total', 'Amount'];
const KNOWN_HEADER_RE = new RegExp(`\\b(${KNOWN_HEADERS.map((h) => h.replace(/ /g, '\\s+')).join('|')})\\b`, 'gi');

/** Header cells: split on two-plus spaces, or on known header words when OCR collapsed the gaps. */
function headerCells(line: string): string[] {
  const spaced = splitCells(line);
  if (spaced.length >= 2) return spaced;
  return [...line.matchAll(KNOWN_HEADER_RE)].map((m) => m[1] ?? '');
}

function splitCells(line: string): string[] {
  return line.trim().split(/\s{2,}|\t/).map((c) => c.trim()).filter((c) => c.length > 0);
}

function cellValue(field: MaterialField, raw: string): CellValue {
  switch (field) {
    case 'material_name':
      return { raw, value: raw };
    case 'material_quantity': {
      const q = parseQuantityWithUnit(raw);
      return { raw, value: q?.quantity ?? null, ...(q?.unit ? { unit: q.unit } : {}) };
    }
    case 'material_unit':
      return { raw, value: raw.toLowerCase() };
    case 'unit_price':
    case 'total_price': {
      const money = parseMoney(raw);
      const plain = parseNumber(raw.replace(/^[A-Z]{3}\s*|[$£€]/g, ''));
      return { raw, value: money?.amount ?? plain, currency: money?.currency ?? null };
    }
  }
}
