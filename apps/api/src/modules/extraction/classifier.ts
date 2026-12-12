import type { DocumentType } from '@parseflow/shared';

/**
 * Document-type classification by rules over the first page's heading. Deterministic on
 * purpose: a type is only assigned when a clear heading matches. Otherwise it is "unknown",
 * which means the generic field set applies and no type-specific missing-field checks run.
 */
const RULES: { type: DocumentType; pattern: RegExp }[] = [
  { type: 'subcontractor_agreement', pattern: /SUBCONTRACT AGREEMENT/i },
  { type: 'construction_contract', pattern: /CONSTRUCTION CONTRACT/i },
  { type: 'project_proposal', pattern: /\bPROPOSAL\b/i },
  { type: 'purchase_order', pattern: /PURCHASE ORDER/i },
  { type: 'change_order', pattern: /CHANGE ORDER/i },
  { type: 'material_schedule', pattern: /MATERIAL SCHEDULE/i },
  { type: 'project_budget', pattern: /PROJECT BUDGET/i },
  { type: 'invoice', pattern: /\b(TAX )?INVOICE\b/i },
  { type: 'site_report', pattern: /SITE REPORT/i },
  { type: 'architectural_specification', pattern: /ARCHITECTURAL SPECIFICATION|SPECIFICATION/i },
  { type: 'bill_of_quantities', pattern: /BILL OF QUANTITIES|\bBOQ\b/i },
  { type: 'work_order', pattern: /WORK ORDER/i },
];

export function classifyDocument(firstPageText: string): { type: DocumentType; source: 'rules' } | { type: 'unknown'; source: 'none' } {
  // Only heading-like lines count: short, and not ending in a sentence. A phrase inside body text
  // ("use the material schedule PDF.") must not decide the type.
  const head = firstPageText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l.length <= 80 && !/[.;]$/.test(l))
    .slice(0, 3)
    .join('\n');
  for (const rule of RULES) {
    if (rule.pattern.test(head)) return { type: rule.type, source: 'rules' };
  }
  return { type: 'unknown', source: 'none' };
}
