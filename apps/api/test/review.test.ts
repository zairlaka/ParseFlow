import request from 'supertest';
import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import { createTestApp, resetDatabase, type TestApp } from './helpers/testApp.js';
import { silentLogger } from '../src/common/logger.js';
import { createAuditService } from '../src/modules/audit/audit.service.js';
import { createConflictsService } from '../src/modules/conflicts/conflicts.service.js';
import { createExtractionService } from '../src/modules/extraction/extraction.service.js';

/** Review workflow over HTTP against the test database: resolution, corrections, notes, audit, exports, reprocess. */
describe('review, corrections and exports', () => {
  let t: TestApp;
  let projectId: string;
  let contractId: string;
  let changeId: string;
  let flagId: string;
  const admin = {};

  beforeAll(() => {
    t = createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  async function addDocument(name: string, text: string, extraction: ReturnType<typeof createExtractionService>): Promise<string> {
    const doc = await t.db.document.create({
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
    await t.db.documentPage.create({ data: { documentId: doc.id, pageNumber: 1, text, parserName: 'test', ocrApplied: false } });
    await extraction.extractDocument(doc.id);
    return doc.id;
  }

  beforeEach(async () => {
    await resetDatabase(t.db);
    projectId = (await t.db.project.create({ data: { name: 'Review project' } })).id;
    const conflicts = createConflictsService({ db: t.db, audit: createAuditService(t.db), logger: silentLogger });
    const extraction = createExtractionService({ db: t.db, logger: silentLogger, conflicts });
    contractId = await addDocument('construction_contract.pdf', 'CONSTRUCTION CONTRACT\nContract sum: USD 250,000.00\nEffective date: 01/03/2026', extraction);
    changeId = await addDocument('change_order.pdf', 'CHANGE ORDER\nContract sum: USD 262,500.00', extraction);
    const flag = await t.db.reviewFlag.findFirstOrThrow({ where: { projectId, dedupeKey: 'conflict:contract_value' } });
    flagId = flag.id;
  });

  const base = () => `/api/projects/${projectId}`;

  it('lists open findings and filters them by status and type', async () => {
    const open = (await request(t.app).get(`${base()}/flags?status=open`).expect(200)).body as { data: { id: string; type: string }[] };
    expect(open.data.some((f) => f.id === flagId)).toBe(true);
    const resolved = (await request(t.app).get(`${base()}/flags?status=resolved`).expect(200)).body as { data: unknown[] };
    expect(resolved.data).toHaveLength(0);
    const byType = (await request(t.app).get(`${base()}/flags?type=conflict`).expect(200)).body as { data: { type: string }[] };
    expect(byType.data.every((f) => f.type === 'conflict')).toBe(true);
  });

  it('rejects an unknown filter value rather than ignoring it', async () => {
    await request(t.app).get(`${base()}/flags?status=dismissed`).expect(422);
  });

  it('requires a note of at least three characters to resolve', async () => {
    await request(t.app).post(`${base()}/flags/${flagId}/resolve`).send({ note: 'ok' }).expect(422);
    await request(t.app).post(`${base()}/flags/${flagId}/resolve`).send({}).expect(422);
  });

  it('resolves with a note, without changing any extracted value', async () => {
    const res = await request(t.app).post(`${base()}/flags/${flagId}/resolve`).send({ note: 'Change order 007 is the current sum.' }).expect(200);
    expect(res.body.data.status).toBe('resolved');
    expect(res.body.data.resolutionNote).toBe('Change order 007 is the current sum.');
    const field = await t.db.extractedField.findFirstOrThrow({ where: { documentId: changeId, fieldKey: 'contract_value' } });
    expect(field.rawValue).toBe('USD 262,500.00');
  });

  it('refuses to resolve the same finding twice', async () => {
    await request(t.app).post(`${base()}/flags/${flagId}/resolve`).send({ note: 'First decision.' }).expect(200);
    await request(t.app).post(`${base()}/flags/${flagId}/resolve`).send({ note: 'Second decision.' }).expect(409);
  });

  it('stores a valid correction separately, keeps the original, and shows both in the field listing', async () => {
    const field = await t.db.extractedField.findFirstOrThrow({ where: { documentId: changeId, fieldKey: 'contract_value' } });
    await request(t.app)
      .post(`${base()}/flags/${flagId}/resolve`)
      .send({ note: 'Confirmed against the signed variation.', correction: { extractedFieldId: field.id, correctedValue: 'USD 262,500.00', reason: 'Signed variation' } })
      .expect(200);

    const stored = await t.db.fieldCorrection.findFirstOrThrow({ where: { extractedFieldId: field.id } });
    expect(stored).toMatchObject({ previousValue: 'USD 262,500.00', correctedValue: 'USD 262,500.00', reason: 'Signed variation' });
    const original = await t.db.extractedField.findUniqueOrThrow({ where: { id: field.id } });
    expect(original.rawValue).toBe('USD 262,500.00');

    const listing = await request(t.app).get(`${base()}/fields?documentId=${changeId}`).expect(200);
    const row = (listing.body.data as { fieldKey: string; correction: unknown; effectiveValue: string }[]).find((f) => f.fieldKey === 'contract_value');
    expect(row?.correction).not.toBeNull();
    expect(row?.effectiveValue).toBe('USD 262,500.00');
  });

  it('refuses an invalid correction and stores nothing, so the finding stays open', async () => {
    const field = await t.db.extractedField.findFirstOrThrow({ where: { documentId: changeId, fieldKey: 'contract_value' } });
    const res = await request(t.app)
      .post(`${base()}/flags/${flagId}/resolve`)
      .send({ note: 'Trying a bad value.', correction: { extractedFieldId: field.id, correctedValue: 'about two hundred' } })
      .expect(422);
    expect(res.body.error.code).toBe('validation_failed');
    expect(await t.db.fieldCorrection.count()).toBe(0);
    expect((await t.db.reviewFlag.findUniqueOrThrow({ where: { id: flagId } })).status).toBe('open');
  });

  it('refuses a correction that targets a field outside the finding', async () => {
    const other = await t.db.extractedField.findFirstOrThrow({ where: { documentId: contractId, fieldKey: 'effective_date' } });
    await request(t.app)
      .post(`${base()}/flags/${flagId}/resolve`)
      .send({ note: 'Wrong target.', correction: { extractedFieldId: other.id, correctedValue: '2026-03-01' } })
      .expect(422);
  });

  it('adds reviewer notes, rejects an empty one, and returns the notes with the finding', async () => {
    await request(t.app).post(`${base()}/flags/${flagId}/notes`).send({ body: '   ' }).expect(422);
    const res = await request(t.app).post(`${base()}/flags/${flagId}/notes`).send({ body: 'Ask the employer which sum applies.' }).expect(201);
    expect(res.body.data.body).toBe('Ask the employer which sum applies.');
    const detail = (await request(t.app).get(`${base()}/flags/${flagId}`).expect(200)).body as { data: { notes: { body: string }[] } };
    expect(detail.data.notes.map((n) => n.body)).toEqual(['Ask the employer which sum applies.']);
  });

  it('records the decision in the activity log without copying document values into it', async () => {
    const field = await t.db.extractedField.findFirstOrThrow({ where: { documentId: changeId, fieldKey: 'contract_value' } });
    await request(t.app)
      .post(`${base()}/flags/${flagId}/resolve`)
      .send({ note: 'Checked.', correction: { extractedFieldId: field.id, correctedValue: 'USD 262,500.00' } })
      .expect(200);
    const res = await request(t.app).get(`${base()}/activity`).expect(200);
    const actions = (res.body.data as { action: string }[]).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['flag.resolved', 'field.corrected']));
    expect(JSON.stringify(res.body.data)).not.toMatch(/262,500|250,000/);
  });

  it('exports JSON with the original, the correction and the effective value side by side', async () => {
    const field = await t.db.extractedField.findFirstOrThrow({ where: { documentId: changeId, fieldKey: 'contract_value' } });
    await request(t.app)
      .post(`${base()}/flags/${flagId}/resolve`)
      .send({ note: 'Checked.', correction: { extractedFieldId: field.id, correctedValue: 'USD 262,500.00', reason: 'signed' } })
      .expect(200);
    const res = await request(t.app).get(`${base()}/export?format=json`).expect(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    const row = (res.body.fields as { document: string; original: { value: string }; correction: { correctedValue: string } | null; effectiveValue: string }[]).find(
      (f) => f.document === 'change_order.pdf',
    );
    expect(row?.original.value).toBe('USD 262,500.00');
    expect(row?.correction?.correctedValue).toBe('USD 262,500.00');
    expect(res.body.notice).toMatch(/original_value|original/);
  });

  it('exports CSV with a header row and one row per field', async () => {
    const res = await request(t.app).get(`${base()}/export?format=csv`).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toBe(
      'document,page,field,subject,original_value,normalized_value,currency,unit,confidence,ocr_confidence,method,validation_status,corrected_value,correction_reason,effective_value',
    );
    expect(lines.length).toBeGreaterThan(3);
  });

  it('rejects an unknown export format', async () => {
    await request(t.app).get(`${base()}/export?format=xlsx`).expect(400);
  });

  it('refuses to reprocess a document that has reviewer corrections', async () => {
    const field = await t.db.extractedField.findFirstOrThrow({ where: { documentId: changeId, fieldKey: 'contract_value' } });
    await request(t.app)
      .post(`${base()}/flags/${flagId}/resolve`)
      .send({ note: 'Checked.', correction: { extractedFieldId: field.id, correctedValue: 'USD 262,500.00' } })
      .expect(200);
    const res = await request(t.app).post(`${base()}/documents/${changeId}/reprocess`).set(admin).expect(409);
    expect(res.body.error.message).toMatch(/corrections/);
  });

  it('reports the number of corrections on each document, so the list can lock reprocessing before the click', async () => {
    const field = await t.db.extractedField.findFirstOrThrow({ where: { documentId: changeId, fieldKey: 'contract_value' } });
    await request(t.app)
      .post(`${base()}/flags/${flagId}/resolve`)
      .send({ note: 'Checked.', correction: { extractedFieldId: field.id, correctedValue: 'USD 262,500.00' } })
      .expect(200);
    const list = (await request(t.app).get(`${base()}/documents`).set(admin).expect(200)).body as { data: { id: string; reviewerCorrections: number }[] };
    expect(list.data.find((d) => d.id === changeId)?.reviewerCorrections).toBe(1);
    expect(list.data.find((d) => d.id === contractId)?.reviewerCorrections).toBe(0);
    const one = await request(t.app).get(`${base()}/documents/${changeId}`).set(admin).expect(200);
    expect(one.body.data.reviewerCorrections).toBe(1);
  });

  it('queues a reprocess for a document without corrections', async () => {
    t.queue.enqueued.length = 0;
    const res = await request(t.app).post(`${base()}/documents/${changeId}/reprocess`).set(admin).expect(202);
    expect(res.body.data.status).toBe('queued');
    expect(t.queue.enqueued).toHaveLength(1);
  });

  it('sets and clears a per-project AI override, and rejects an unknown mode', async () => {
    const set = await request(t.app).patch(base()).set(admin).send({ aiMode: 'enhanced' }).expect(200);
    expect(set.body.data.aiMode).toBe('enhanced');
    const cleared = await request(t.app).patch(base()).set(admin).send({ aiMode: null }).expect(200);
    expect(cleared.body.data.aiMode).toBeNull();
    await request(t.app).patch(base()).set(admin).send({ aiMode: 'turbo' }).expect(422);
  });

  it('defers an open finding with a reason, and reopens it, keeping each change in the notes and audit', async () => {
    const deferred = await request(t.app).post(`${base()}/flags/${flagId}/status`).send({ status: 'deferred', note: 'Waiting for the signed contract' }).expect(200);
    expect(deferred.body.data.status).toBe('deferred');

    const list = (await request(t.app).get(`${base()}/flags?status=deferred`).expect(200)).body as { data: { id: string }[] };
    expect(list.data.map((f) => f.id)).toContain(flagId);

    await request(t.app).post(`${base()}/flags/${flagId}/status`).send({ status: 'open', note: 'The signed contract arrived' }).expect(200);
    const notes = await t.db.reviewNote.findMany({ where: { flagId }, orderBy: { createdAt: 'asc' } });
    expect(notes.map((n) => n.body)).toEqual([
      'open → deferred: Waiting for the signed contract',
      'deferred → open: The signed contract arrived',
    ]);
    const events = await t.db.auditEvent.findMany({ where: { action: 'flag.status_changed' } });
    expect(events).toHaveLength(2);
  });

  it('refuses a change without a reason, and refuses to defer a finding that is not open', async () => {
    await request(t.app).post(`${base()}/flags/${flagId}/status`).send({ status: 'deferred', note: 'x' }).expect(422);

    await request(t.app).post(`${base()}/flags/${flagId}/resolve`).send({ note: 'Checked against the signed contract' }).expect(200);
    const res = await request(t.app).post(`${base()}/flags/${flagId}/status`).send({ status: 'deferred', note: 'Not needed now' }).expect(409);
    expect(res.body.error.message).toMatch(/Reopen it first/);
  });

  it('reopens a resolved finding through the status change, which clears its resolution', async () => {
    await request(t.app).post(`${base()}/flags/${flagId}/resolve`).send({ note: 'Checked against the signed contract' }).expect(200);
    const res = await request(t.app).post(`${base()}/flags/${flagId}/status`).send({ status: 'open', note: 'Another look is needed' }).expect(200);
    expect(res.body.data.status).toBe('open');
    expect(res.body.data.resolvedAt).toBeNull();
  });
});
