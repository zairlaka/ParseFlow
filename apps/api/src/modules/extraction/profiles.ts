import type { DocumentType, FieldKey } from '@parseflow/shared';

/**
 * Document-type profiles. "required" fields are expected in a document of that type. If one
 * is absent from the document, a per-document "missing" flag is raised. This never
 * assumes a field exists when the document does not show it.
 */
export const DOCUMENT_PROFILES: Partial<Record<DocumentType, { required: FieldKey[] }>> = {
  construction_contract: { required: ['project_name', 'contractor_name', 'contract_value', 'effective_date', 'completion_date'] },
  project_proposal: { required: ['project_name', 'contractor_name', 'original_budget'] },
  subcontractor_agreement: { required: ['subcontractor_name', 'contract_value'] },
  purchase_order: { required: ['subcontractor_name', 'material_name', 'material_quantity', 'total_price'] },
  material_schedule: { required: ['material_name', 'material_quantity', 'material_unit'] },
  project_budget: { required: ['original_budget'] },
  invoice: { required: ['invoice_number', 'vendor_name', 'invoice_date', 'due_date', 'invoice_total'] },
  change_order: { required: ['contract_number', 'contract_value'] },
};

/**
 * Project-level expectations. A field here that no document in the project yields is a
 * project-wide "missing" finding. Severity is set in the conflict engine.
 */
export const PROJECT_EXPECTED_FIELDS: FieldKey[] = [
  'project_name',
  'project_number',
  'project_location',
  'owner_name',
  'contractor_name',
  'contract_value',
  'currency',
  'effective_date',
  'start_date',
  'completion_date',
];
