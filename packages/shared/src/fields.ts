// Canonical catalogue of extractable fields. Shared by the API (extraction,
// validation, conflicts) and the web app (labels, grouping). Extraction patterns
// and normalisers live in the API; this file is metadata only.

export const FIELD_VALUE_TYPES = ['text', 'money', 'date', 'number', 'percent', 'duration'] as const;
export type FieldValueType = (typeof FIELD_VALUE_TYPES)[number];

export interface FieldDefinition {
  key: string;
  label: string;
  group: FieldGroup;
  valueType: FieldValueType;
}

export const FIELD_GROUPS = [
  'project',
  'contract',
  'schedule',
  'financial',
  'materials',
  'invoice',
] as const;
export type FieldGroup = (typeof FIELD_GROUPS)[number];

export const FIELD_DEFINITIONS = [
  { key: 'project_name', label: 'Project name', group: 'project', valueType: 'text' },
  { key: 'project_number', label: 'Project number', group: 'project', valueType: 'text' },
  { key: 'project_type', label: 'Project type', group: 'project', valueType: 'text' },
  { key: 'project_location', label: 'Project location', group: 'project', valueType: 'text' },
  { key: 'client_name', label: 'Client', group: 'project', valueType: 'text' },
  { key: 'owner_name', label: 'Owner', group: 'project', valueType: 'text' },
  { key: 'contractor_name', label: 'Contractor', group: 'contract', valueType: 'text' },
  { key: 'subcontractor_name', label: 'Subcontractor', group: 'contract', valueType: 'text' },
  { key: 'subcontractor_company_number', label: 'Subcontractor company no.', group: 'contract', valueType: 'text' },
  { key: 'contract_number', label: 'Contract number', group: 'contract', valueType: 'text' },
  { key: 'contract_value', label: 'Contract value', group: 'contract', valueType: 'money' },
  { key: 'currency', label: 'Currency', group: 'contract', valueType: 'text' },
  { key: 'contract_date', label: 'Contract date', group: 'contract', valueType: 'date' },
  { key: 'effective_date', label: 'Effective date', group: 'contract', valueType: 'date' },
  { key: 'start_date', label: 'Start date', group: 'schedule', valueType: 'date' },
  { key: 'completion_date', label: 'Completion date', group: 'schedule', valueType: 'date' },
  { key: 'duration', label: 'Duration', group: 'schedule', valueType: 'duration' },
  { key: 'original_budget', label: 'Original budget', group: 'financial', valueType: 'money' },
  { key: 'revised_budget', label: 'Revised budget', group: 'financial', valueType: 'money' },
  { key: 'payment_terms', label: 'Payment terms', group: 'financial', valueType: 'text' },
  { key: 'retention_percentage', label: 'Retention', group: 'financial', valueType: 'percent' },
  { key: 'tax_amount', label: 'Tax amount', group: 'financial', valueType: 'money' },
  { key: 'material_name', label: 'Material', group: 'materials', valueType: 'text' },
  { key: 'material_quantity', label: 'Quantity', group: 'materials', valueType: 'number' },
  { key: 'material_unit', label: 'Unit', group: 'materials', valueType: 'text' },
  { key: 'unit_price', label: 'Unit price', group: 'materials', valueType: 'money' },
  { key: 'total_price', label: 'Line total', group: 'materials', valueType: 'money' },
  { key: 'invoice_number', label: 'Invoice number', group: 'invoice', valueType: 'text' },
  { key: 'vendor_name', label: 'Vendor', group: 'invoice', valueType: 'text' },
  { key: 'invoice_date', label: 'Invoice date', group: 'invoice', valueType: 'date' },
  { key: 'due_date', label: 'Due date', group: 'invoice', valueType: 'date' },
  { key: 'invoice_total', label: 'Invoice total', group: 'invoice', valueType: 'money' },
] as const satisfies readonly FieldDefinition[];

export type FieldKey = (typeof FIELD_DEFINITIONS)[number]['key'];

export const FIELD_KEYS: readonly FieldKey[] = FIELD_DEFINITIONS.map((f) => f.key);

const fieldIndex = new Map<string, FieldDefinition>(FIELD_DEFINITIONS.map((f) => [f.key, f]));

export function getFieldDefinition(key: string): FieldDefinition | undefined {
  return fieldIndex.get(key);
}

export function fieldLabel(key: string): string {
  return fieldIndex.get(key)?.label ?? key;
}
