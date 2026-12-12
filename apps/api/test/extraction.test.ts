import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetDatabase, type TestApp } from './helpers/testApp.js';
import { silentLogger } from '../src/common/logger.js';
import { createAuditService } from '../src/modules/audit/audit.service.js';
import { createConflictsService } from '../src/modules/conflicts/conflicts.service.js';
import { createExtractionService, type ExtractionService } from '../src/modules/extraction/extraction.service.js';
import type { Db } from '../src/db/client.js';

/**
 * Database-level checks for extraction and the flag lifecycle. Pages are inserted directly so the
 * tests do not depend on the parsers. Parsing is covered by parsing.test.ts.
 */
describe('extraction and review-flag lifecycle', () => {
  let t: TestApp;
  let db: Db;
  let extraction: ExtractionService;
  let projectId: string;

  beforeAll(() => {
    t = createTestApp();
    db = t.db;
    const conflicts = createConflictsService({ db, audit: createAuditService(db), logger: silentLogger });
    extraction = createExtractionService({ db, logger: silentLogger, conflicts });
  });
  beforeEach(async () => {
    await resetDatabase(db);
    projectId = (await db.project.create({ data: { name: 'Lifecycle project' } })).id;
  });
  afterAll(async () => {
    await t.close();
  });

  async function addDocument(name: string, text: string): Promise<string> {
    const doc = await db.document.create({
      data: {
        projectId,
        originalFilename: name,
        storedFilename: name,
        extension: 'pdf',
        storageProvider: 'local',
        storageKey: `test/${name}`,
        mimeType: 'application/pdf',
        sizeBytes: 1,
        sha256: `${name}-sha`.padEnd(64, '0'),
        status: 'completed',
      },
    });
    await db.documentPage.create({
      data: { documentId: doc.id, pageNumber: 1, text, parserName: 'test', ocrApplied: false },
    });
    return doc.id;
  }

  it('classifies documents, stores fields with their validation status, and raises a conflict without choosing a value', async () => {
    const contract = await addDocument('construction_contract.pdf', 'CONSTRUCTION CONTRACT\nContract sum: USD 250,000.00\nEffective date: 01/03/2026');
    const change = await addDocument('change_order.pdf', 'CHANGE ORDER\nContract sum: USD 262,500.00\nPrevious contract sum: USD 250,000.00');

    await extraction.extractDocument(contract);
    await extraction.extractDocument(change);

    const doc = await db.document.findUniqueOrThrow({ where: { id: change } });
    expect(doc.documentType).toBe('change_order');
    expect(doc.documentTypeSource).toBe('rules');

    const flag = await db.reviewFlag.findFirstOrThrow({ where: { projectId, dedupeKey: 'conflict:contract_value' } });
    expect(flag.status).toBe('open');
    expect(flag.severity).toBe('critical');
    const candidates = flag.candidates as unknown as { normalizedValue: number }[];
    expect(candidates.map((c) => c.normalizedValue).sort((a, b) => a - b)).toEqual([250000, 262500]);
    expect(flag.reason).toMatch(/No value has been selected/);

    const updated = await db.document.findUniqueOrThrow({ where: { id: contract } });
    expect(updated.status).toBe('needs_review');
  });

  it('is idempotent: recomputing the same evidence neither duplicates nor reopens findings', async () => {
    const a = await addDocument('a.pdf', 'Contract sum: USD 250,000.00');
    const b = await addDocument('b.pdf', 'CHANGE ORDER\nContract sum: USD 262,500.00');
    await extraction.extractDocument(a);
    await extraction.extractDocument(b);
    const before = await db.reviewFlag.count({ where: { projectId } });

    await extraction.extractDocument(a);
    await extraction.extractDocument(b);

    expect(await db.reviewFlag.count({ where: { projectId } })).toBe(before);
  });

  it('keeps a resolved finding resolved while its evidence is unchanged', async () => {
    const a = await addDocument('a.pdf', 'Contract sum: USD 250,000.00');
    const b = await addDocument('b.pdf', 'CHANGE ORDER\nContract sum: USD 262,500.00');
    await extraction.extractDocument(a);
    await extraction.extractDocument(b);
    const flag = await db.reviewFlag.findFirstOrThrow({ where: { projectId, dedupeKey: 'conflict:contract_value' } });
    await db.reviewFlag.update({
      where: { id: flag.id },
      data: { status: 'resolved', resolutionNote: 'Confirmed with the employer.', resolvedAt: new Date() },
    });

    await extraction.extractDocument(a);

    const after = await db.reviewFlag.findUniqueOrThrow({ where: { id: flag.id } });
    expect(after.status).toBe('resolved');
    expect(after.resolutionNote).toBe('Confirmed with the employer.');
  });

  it('reopens a resolved finding when the evidence changes, and keeps the earlier note', async () => {
    const a = await addDocument('a.pdf', 'Contract sum: USD 250,000.00');
    const b = await addDocument('b.pdf', 'CHANGE ORDER\nContract sum: USD 262,500.00');
    await extraction.extractDocument(a);
    await extraction.extractDocument(b);
    const flag = await db.reviewFlag.findFirstOrThrow({ where: { projectId, dedupeKey: 'conflict:contract_value' } });
    await db.reviewFlag.update({ where: { id: flag.id }, data: { status: 'resolved', resolutionNote: 'Old note', resolvedAt: new Date() } });

    // A new revision of document b changes its value.
    await db.extractedField.updateMany({ where: { documentId: b, fieldKey: 'contract_value' }, data: { normalizedValue: 270000 } });
    await extraction.extractDocument(a);

    const reopened = await db.reviewFlag.findUniqueOrThrow({ where: { id: flag.id } });
    expect(reopened.status).toBe('open');
    expect(reopened.resolutionNote).toMatch(/Reopened/);
    expect(reopened.resolutionNote).toMatch(/Old note/);
  });

  it('closes a finding automatically, with an audit entry, when its values stop disagreeing', async () => {
    const a = await addDocument('a.pdf', 'Contract sum: USD 250,000.00');
    const b = await addDocument('b.pdf', 'CHANGE ORDER\nContract sum: USD 262,500.00');
    await extraction.extractDocument(a);
    await extraction.extractDocument(b);

    // Document b is corrected to agree with a, then extraction runs again.
    await db.documentPage.updateMany({ where: { documentId: b }, data: { text: 'CHANGE ORDER\nContract sum: USD 250,000.00' } });
    await extraction.extractDocument(b);

    const flag = await db.reviewFlag.findFirstOrThrow({ where: { projectId, dedupeKey: 'conflict:contract_value' } });
    expect(flag.status).toBe('resolved');
    expect(flag.resolutionNote).toMatch(/Closed automatically/);
    const audit = await db.auditEvent.findFirst({ where: { entityId: flag.id, action: 'flag.auto_closed' } });
    expect(audit).not.toBeNull();
  });

  it('refuses to re-extract a document that has reviewer corrections, so corrections are never detached', async () => {
    const a = await addDocument('a.pdf', 'Contract sum: USD 250,000.00');
    await extraction.extractDocument(a);
    const field = await db.extractedField.findFirstOrThrow({ where: { documentId: a, fieldKey: 'contract_value' } });
    await db.fieldCorrection.create({
      data: { projectId, extractedFieldId: field.id, previousValue: '250000', correctedValue: '255000', reason: 'typo check' },
    });

    await expect(extraction.extractDocument(a)).rejects.toMatchObject({ status: 409 });
  });
});
