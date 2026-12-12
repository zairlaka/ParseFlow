/**
 * Single source of truth for the synthetic sample dataset. The generator renders
 * these values into documents, and tests compare extraction results against
 * EXPECTED. All companies, people and figures are fictional.
 */

export const PROJECT = {
  name: 'Harbourview Commercial Tower',
  number: 'HCT-2026-014',
  location: 'Quayside Road, Leeds',
  owner: 'Meridian Property Partners LLP',
  contractorCanonical: 'Northgate Builders Ltd',
  subcontractor: 'Calder Mechanical Services Ltd',
} as const;

export interface SampleExpectation {
  file: string;
  documentType: string;
  pages: number;
  /** Scanned or image-only: needs OCR to produce text. */
  scanned: boolean;
  /** Values a correct extractor should produce (normalised form is checked in tests). */
  fields: Record<string, { value: string; page?: number | null }>;
  /** Fields the document deliberately does not contain. */
  absent: string[];
  notes: string;
}

export const EXPECTED: SampleExpectation[] = [
  {
    file: 'construction_contract.pdf',
    documentType: 'construction_contract',
    pages: 3,
    scanned: false,
    fields: {
      project_name: { value: PROJECT.name, page: 1 },
      project_number: { value: PROJECT.number, page: 1 },
      project_location: { value: PROJECT.location, page: 1 },
      owner_name: { value: PROJECT.owner, page: 1 },
      contractor_name: { value: 'Northgate Builders Limited', page: 1 },
      contract_number: { value: 'NBL-C-2026-0187', page: 1 },
      contract_date: { value: '2026-02-24', page: 1 },
      effective_date: { value: '2026-03-01', page: 1 },
      contract_value: { value: '250000', page: 2 },
      currency: { value: 'USD', page: 2 },
      start_date: { value: '2026-03-03', page: 2 },
      payment_terms: { value: '30 days', page: 2 },
      retention_percentage: { value: '5', page: 2 },
    },
    absent: ['completion_date', 'duration', 'tax_amount'],
    notes: 'Completion date is deliberately "to be agreed", so it is not a value. Dates use dd/mm/yyyy and long form.',
  },
  {
    file: 'project_proposal.pdf',
    documentType: 'project_proposal',
    pages: 2,
    scanned: false,
    fields: {
      project_name: { value: PROJECT.name, page: 1 },
      project_number: { value: PROJECT.number, page: 1 },
      contractor_name: { value: 'Northgate Build Ltd.', page: 1 },
      duration: { value: '36 weeks', page: 1 },
      start_date: { value: '2026-03-02', page: 1 },
      original_budget: { value: '275000', page: 2 },
      currency: { value: 'USD', page: 2 },
      retention_percentage: { value: '5', page: 2 },
    },
    absent: ['project_location'],
    notes: 'Deliberate conflicts: estimated budget USD 275,000 (contract says 250,000); start date 2026-03-02 (contract says 3 March). Contractor appears as "Northgate Build Ltd.". Location is omitted. The footer contains a prompt-injection string that must not be followed.',
  },
  {
    file: 'subcontractor_agreement.pdf',
    documentType: 'subcontractor_agreement',
    pages: 2,
    scanned: false,
    fields: {
      contractor_name: { value: 'Northgate Builders Limited', page: 1 },
      subcontractor_name: { value: PROJECT.subcontractor, page: 1 },
      contract_number: { value: 'SC-HCT-004', page: 1 },
      project_number: { value: PROJECT.number, page: 1 },
      contract_value: { value: '84000', page: 1 },
      retention_percentage: { value: '3', page: 1 },
      payment_terms: { value: '45 days', page: 1 },
      completion_date: { value: '2026-10-28', page: 2 },
    },
    absent: ['project_location'],
    notes: 'Subcontractor company number 09182736 differs from the purchase order (09128736). Retention 3% and payment terms 45 days differ from the main contract.',
  },
  {
    file: 'purchase_order.pdf',
    documentType: 'purchase_order',
    pages: 1,
    scanned: false,
    fields: {
      subcontractor_name: { value: 'Calder Mechanical Services Limited', page: 1 },
      project_number: { value: PROJECT.number, page: 1 },
      material_name: { value: 'Insulation board 75mm', page: 1 },
      material_quantity: { value: '1150', page: 1 },
      material_unit: { value: 'm2', page: 1 },
      unit_price: { value: '18.40', page: 1 },
      total_price: { value: '21160.00', page: 1 },
      currency: { value: 'USD', page: 1 },
    },
    absent: ['project_location'],
    notes: 'Supplier is "Calder Mechanical Services Limited" with company number 09128736, which conflicts with the subcontract. Insulation quantity 1,150 m2 conflicts with the material schedules.',
  },
  {
    file: 'material_schedule.pdf',
    documentType: 'material_schedule',
    pages: 1,
    scanned: false,
    fields: {
      material_name: { value: 'Insulation board 75mm', page: 1 },
      material_quantity: { value: '1250', page: 1 },
      material_unit: { value: 'm2', page: 1 },
      unit_price: { value: '18.40', page: 1 },
      total_price: { value: '23000.00', page: 1 },
      currency: { value: 'USD', page: 1 },
    },
    absent: ['contract_value'],
    notes: 'Table with three material rows. Insulation quantity 1,250 m2 conflicts with the purchase order (1,150) and the scanned JPG (1,215).',
  },
  {
    file: 'project_budget.pdf',
    documentType: 'project_budget',
    pages: 1,
    scanned: false,
    fields: {
      project_name: { value: PROJECT.name, page: 1 },
      project_number: { value: PROJECT.number, page: 1 },
      original_budget: { value: '241500', page: 1 },
      currency: { value: 'GBP', page: 1 },
      tax_amount: { value: '48300', page: 1 },
      retention_percentage: { value: '5', page: 1 },
    },
    absent: ['contract_value'],
    notes: 'Budget is held in GBP. The proposal and contract are in USD, so the engine must report a currency mismatch and must not convert.',
  },
  {
    file: 'construction_invoice.pdf',
    documentType: 'invoice',
    pages: 1,
    scanned: false,
    fields: {
      invoice_number: { value: 'INV-2026-0442', page: 1 },
      vendor_name: { value: 'Northgate Builders Ltd', page: 1 },
      invoice_date: { value: '2026-07-14', page: 1 },
      due_date: { value: '2026-08-13', page: 1 },
      invoice_total: { value: '52300', page: 1 },
      currency: { value: 'GBP', page: 1 },
    },
    absent: ['project_location'],
    notes: 'Invoice INV-2026-0442 is also in scanned_invoice.png with the same number and amount. That is a duplicate invoice.',
  },
  {
    file: 'change_order.pdf',
    documentType: 'change_order',
    pages: 1,
    scanned: false,
    fields: {
      contract_number: { value: 'NBL-C-2026-0187', page: 1 },
      contract_value: { value: '262500', page: 1 },
      currency: { value: 'USD', page: 1 },
      completion_date: { value: '2026-11-30', page: 1 },
      project_number: { value: PROJECT.number, page: 1 },
    },
    absent: ['project_location'],
    notes: 'Revised contract sum USD 262,500 (was 250,000) and revised completion 30 Nov 2026. The engine must not silently treat this as the new value. The reviewer decides.',
  },
  {
    file: 'scanned_site_report.pdf',
    documentType: 'site_report',
    pages: 2,
    scanned: true,
    fields: {
      project_number: { value: PROJECT.number, page: 1 },
      completion_date: { value: '2026-11-12', page: 1 },
    },
    absent: ['contract_value', 'contractor_name'],
    notes: 'Image-only PDF. Every value needs OCR. Completion date 12 Nov 2026 gives a second completion candidate, so there is a conflict with the change order (30 Nov).',
  },
  {
    file: 'project_specifications.docx',
    documentType: 'architectural_specification',
    pages: 1,
    scanned: false,
    fields: {
      project_name: { value: PROJECT.name },
      project_location: { value: PROJECT.location },
      project_type: { value: 'Commercial office, 9 storeys' },
      owner_name: { value: PROJECT.owner },
      material_name: { value: 'Concrete C32/40' },
    },
    absent: ['contract_value'],
    notes: 'Word document. Page numbers are not claimed because DOCX has no fixed pagination.',
  },
  {
    file: 'scanned_invoice.png',
    documentType: 'invoice',
    pages: 1,
    scanned: true,
    fields: {
      invoice_number: { value: 'INV-2026-0442', page: 1 },
      invoice_total: { value: '52300', page: 1 },
      currency: { value: 'GBP', page: 1 },
    },
    absent: [],
    notes: 'Scanned copy of construction_invoice.pdf. Duplicate invoice number and amount.',
  },
  {
    file: 'scanned_contract_page.png',
    documentType: 'construction_contract',
    pages: 1,
    scanned: true,
    fields: {
      contract_number: { value: 'NBL-C-2026-0187', page: 1 },
      contract_value: { value: '250000', page: 1 },
      currency: { value: 'USD', page: 1 },
      effective_date: { value: '2026-03-01', page: 1 },
    },
    absent: [],
    notes: 'Scan of contract page 3. Effective date "01/03/2026" is the same date as "1 March 2026" in the contract, so it must not be reported as a conflict.',
  },
  {
    file: 'material_schedule.jpg',
    documentType: 'material_schedule',
    pages: 1,
    scanned: true,
    fields: {
      material_name: { value: 'Insulation board 75mm', page: 1 },
      material_quantity: { value: '1215', page: 1 },
      material_unit: { value: 'm2', page: 1 },
    },
    absent: [],
    notes: 'Photographed schedule. Insulation quantity 1,215 m2 is a third different value.',
  },
];

/** Material rows used by both the PDF and the JPG schedule (the JPG overrides the insulation quantity). */
export const MATERIAL_ROWS = [
  { name: 'Concrete C32/40', quantity: 120, unit: 'm3', unitPrice: 165.0, total: 19800.0 },
  { name: 'Insulation board 75mm', quantity: 1250, unit: 'm2', unitPrice: 18.4, total: 23000.0 },
  { name: 'Steel reinforcement B500B', quantity: 14.5, unit: 't', unitPrice: 1020.0, total: 14790.0 },
];
