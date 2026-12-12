# Sample dataset

These 13 files describe one fictional project, **Harbourview Commercial Tower** (project number HCT-2026-014, Harbourview, Bristol). They contain deliberate inconsistencies, so they show the checks at work. Use them to try ParseFlow end to end.

The generator is `samples/generate.ts`. Run `npm run samples:generate` to rebuild the files. The values are in `samples/dataset.ts`, and `samples/expected.json` lists what a correct run should find.

## Files

| File | Type | Notes |
| --- | --- | --- |
| `construction_contract.pdf` | Construction contract | Contract sum USD 250,000.00. Commencement 03/03/2026. No completion date. |
| `project_proposal.pdf` | Project proposal | Proposed start 2026-03-02. No location, which is deliberate. |
| `subcontractor_agreement.pdf` | Subcontractor agreement | Retention and payment terms that differ from the main contract. |
| `purchase_order.pdf` | Purchase order | Insulation board line total USD 21,160.00. |
| `material_schedule.pdf` | Material schedule | Insulation quantity, steel quantity. |
| `project_budget.pdf` | Project budget | Original budget stated in GBP, not USD. |
| `construction_invoice.pdf` | Invoice | Invoice INV-2026-0442. |
| `change_order.pdf` | Change order | Contract value USD 262,500.00. |
| `scanned_site_report.pdf` | Scanned site report | Image only, read by OCR. |
| `project_specifications.docx` | Specification | Word file, read through Mammoth. |
| `scanned_invoice.png` | Scanned invoice | Duplicates INV-2026-0442. |
| `scanned_contract_page.png` | Scanned contract page | Image only. Its document type is not recognised (see below). |
| `material_schedule.jpg` | Scanned material schedule | Steel quantity shown as 14.5 t. |

## Expected findings

These are the findings a correct run should raise. The "Actual" column is from a real run on the current code, through the API, with Tesseract as the OCR engine.

| Severity | Type | Field | Expected | Actual |
| --- | --- | --- | --- | --- |
| Critical | Conflict | Contract value | USD 250,000.00 vs USD 262,500.00 | Raised, with both values listed |
| High | Conflict | Subcontractor company number | 09128736 vs 09182736 | Raised |
| High | Conflict | Insulation board quantity | 1,150 / 1,215 / 1,250 m² | Raised, three values |
| High | Conflict | Steel reinforcement quantity | 14.5 vs 15 t | Raised. The 15 t value is an OCR misread of 14.5, and the conflict is the check working |
| High | Currency mismatch | Original budget | USD vs GBP, not compared | Raised, no conversion applied |
| High | Date inconsistency | Completion date | 2026-10-28 / 2026-11-12 / 2026-11-30 | Raised, three values after normalising the date formats |
| High | Possible duplicate | Invoice number | INV-2026-0442 in two documents | Raised |
| High | Missing | Completion date | Not stated in the contract | Raised for the contract |
| Low | Conflict | Contractor name | "Northgate Builders Limited" vs "Northgate Build Ltd" | Raised as a probable same-company variant |
| Low | Conflict | Subcontractor name | "Calder Mechanical Services Ltd" vs "…Limited" | Raised as a probable same-company variant |
| Medium | Date inconsistency | Start date | 2026-03-03 vs 2026-03-02 | Raised |

### Beyond the expected list

- **Insulation line total**: the purchase order states USD 21,160.00, and the material schedule implies USD 23,000.00. This is a real disagreement in the sample, so it is raised as a high-severity conflict. It was not in the original list.

### Behaviour to know about

- **Proposal location is not flagged per document.** The proposal leaves out the location, but the other documents state it. The project-level check stays quiet because the project has a location, and no per-document "missing" finding is raised for the proposal. This is a judgement, and you may want a different rule.
- **Completion date missing at project level closes itself.** The "missing completion date" finding for the project is closed automatically once another document supplies it. The audit log records the closure.
- **The scanned contract page is not classified.** Its heading was not read clearly enough by OCR, so its type shows as unknown. Its values are still extracted.
- **OCRia-nano is not installed in the test run.** Tesseract was used, and each scanned document carries a note saying so. Install OCRia-nano with `npx lit models pull ocria-nano` for the preferred engine, then rerun and compare.

## Reproducing the run

1. Start ParseFlow (see the README).
2. Create a project named "Harbourview Commercial Tower".
3. Upload the files in batches of no more than `MAX_FILES_PER_UPLOAD` (10 by default).
4. Wait for every document to leave `queued` and `processing`.
5. Open **Review findings** and compare with the table above.
