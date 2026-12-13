import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetDatabase, type TestApp } from './helpers/testApp.js';

/** Reset and sample loading over HTTP. Off by default; each action needs its exact phrase. */
describe('data administration', () => {
  describe('when the server has not enabled it', () => {
    let t: TestApp;
    beforeAll(() => {
      t = createTestApp();
    });
    afterAll(async () => {
      await t.close();
    });
    beforeEach(async () => {
      await resetDatabase(t.db);
    });

    it('reports that it is off, and refuses reset and seed', async () => {
      const status = await request(t.app).get('/api/data-admin/status').expect(200);
      expect(status.body.data.enabled).toBe(false);
      await request(t.app).post('/api/data-admin/reset').send({ confirm: 'RESET' }).expect(403);
      await request(t.app).post('/api/data-admin/seed').send({ confirm: 'LOAD SAMPLES' }).expect(403);
    });

    it('leaves the data alone when refused', async () => {
      await t.db.project.create({ data: { name: 'Keep me' } });
      await request(t.app).post('/api/data-admin/reset').send({ confirm: 'RESET' }).expect(403);
      expect(await t.db.project.count()).toBe(1);
    });
  });

  describe('when the server has enabled it', () => {
    let t: TestApp;
    beforeAll(() => {
      t = createTestApp({ ALLOW_DATA_ADMIN: 'true' });
    });
    afterAll(async () => {
      await t.close();
    });
    beforeEach(async () => {
      await resetDatabase(t.db);
    });

    it('requires the exact phrase before it changes anything', async () => {
      await t.db.project.create({ data: { name: 'Keep me' } });
      await request(t.app).post('/api/data-admin/reset').send({ confirm: 'reset' }).expect(422);
      await request(t.app).post('/api/data-admin/reset').send({}).expect(422);
      expect(await t.db.project.count()).toBe(1);
    });

    it('resets: removes every project with its documents, and reports what it removed', async () => {
      const project = await t.db.project.create({ data: { name: 'Old project' } });
      await t.db.document.create({
        data: {
          projectId: project.id,
          originalFilename: 'a.pdf',
          storedFilename: 'a.pdf',
          extension: 'pdf',
          storageProvider: 'local',
          storageKey: 'missing/a.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1,
          sha256: 'a'.repeat(64),
          status: 'completed',
        },
      });
      const res = await request(t.app).post('/api/data-admin/reset').send({ confirm: 'RESET' }).expect(200);
      expect(res.body.data).toMatchObject({ projectsDeleted: 1, documentsDeleted: 1 });
      expect(await t.db.project.count()).toBe(0);
      expect(await t.db.document.count()).toBe(0);
    });

    it('loads the sample project once, and refuses to load it a second time', async () => {
      const first = await request(t.app).post('/api/data-admin/seed').send({ confirm: 'LOAD SAMPLES' }).expect(201);
      expect(first.body.data.uploaded).toBeGreaterThan(0);
      const sample = await t.db.project.findFirstOrThrow({ where: { name: 'Harbourview Commercial Tower' } });
      expect(sample.projectNumber).toBe('HCT-2026-014');
      const status = await request(t.app).get('/api/data-admin/status').expect(200);
      expect(status.body.data).toMatchObject({ enabled: true, sampleProjectExists: true });
      expect(status.body.data.sampleFiles).toBeGreaterThan(0);

      await request(t.app).post('/api/data-admin/seed').send({ confirm: 'LOAD SAMPLES' }).expect(409);
    });
  });
});
