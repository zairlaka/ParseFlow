import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetDatabase, TEST_ADMIN_TOKEN, type TestApp } from './helpers/testApp.js';

describe('projects API', () => {
  let t: TestApp;

  beforeAll(() => {
    t = createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t.db);
  });
  afterAll(async () => {
    await t.close();
  });

  it('creates and lists a project', async () => {
    const created = await request(t.app)
      .post('/api/projects')
      .send({ name: 'ABC Commercial Tower', projectNumber: 'PRJ-001', location: 'Leeds' })
      .expect(201);
    expect(created.body.data).toMatchObject({ name: 'ABC Commercial Tower', projectNumber: 'PRJ-001', location: 'Leeds' });

    const list = await request(t.app).get('/api/projects').expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].id).toBe(created.body.data.id);
  });

  it('rejects an empty project name with field-level details', async () => {
    const res = await request(t.app).post('/api/projects').send({ name: '   ' }).expect(422);
    expect(res.body.error.code).toBe('validation_failed');
    expect(res.body.error.details[0].path).toBe('name');
  });

  it('returns 404 for an unknown project id without leaking internals', async () => {
    const res = await request(t.app).get('/api/projects/00000000-0000-4000-8000-000000000000').expect(404);
    expect(res.body.error.code).toBe('not_found');
    expect(JSON.stringify(res.body)).not.toMatch(/stack|prisma/i);
  });

  it('writes an audit event when a project is created', async () => {
    const created = await request(t.app).post('/api/projects').send({ name: 'Audited' }).expect(201);
    const events = await t.db.auditEvent.findMany({ where: { projectId: created.body.data.id } });
    expect(events.map((e) => e.action)).toEqual(['project.created']);
    expect(events[0]?.actorLabel).toBe('demo-reviewer');
  });
});

describe('settings API', () => {
  let t: TestApp;

  beforeAll(() => {
    t = createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t.db);
  });
  afterAll(async () => {
    await t.close();
  });

  it('reports AI as unavailable when no Gemini key is configured, and never returns secrets', async () => {
    const res = await request(t.app).get('/api/settings').expect(200);
    expect(res.body.data.aiConfigured).toBe(false);
    expect(res.body.data.ai.enabled).toBe(false);
    expect(res.body.data.aiUnavailableReason).toMatch(/GEMINI_API_KEY/);
    expect(JSON.stringify(res.body)).not.toMatch(/apiKey|GEMINI_API_KEY=|secret/i);
  });

  it('reports the settings as editable when the server has an admin token', async () => {
    const res = await request(t.app).get('/api/settings').expect(200);
    expect(res.body.data.aiEditable).toBe(true);
  });

  it('keeps the settings read-only, and says why, when the server has no admin token', async () => {
    const readOnly = createTestApp({ ADMIN_API_TOKEN: '' });
    try {
      const view = await request(readOnly.app).get('/api/settings').expect(200);
      expect(view.body.data.aiEditable).toBe(false);
      const res = await request(readOnly.app).patch('/api/settings/ai').send({ mode: 'fallback' }).expect(403);
      expect(res.body.error.message).toMatch(/read-only.*ADMIN_API_TOKEN/);
    } finally {
      await readOnly.close();
    }
  });

  it('refuses to enable AI when no API key is configured, even for an admin', async () => {
    const res = await request(t.app)
      .patch('/api/settings/ai')
      .set('Authorization', `Bearer ${TEST_ADMIN_TOKEN}`)
      .send({ enabled: true })
      .expect(503);
    expect(res.body.error.message).toMatch(/no Gemini API key/);
  });

  it('lets an admin change the non-secret AI mode and records an audit event', async () => {
    const res = await request(t.app)
      .patch('/api/settings/ai')
      .set('Authorization', `Bearer ${TEST_ADMIN_TOKEN}`)
      .send({ mode: 'fallback' })
      .expect(200);
    expect(res.body.data.ai.mode).toBe('disabled'); // AI is unconfigured, so the effective mode stays disabled
    const events = await t.db.auditEvent.findMany({ where: { action: 'settings.ai_updated' } });
    expect(events).toHaveLength(1);
    expect(events[0]?.actorLabel).toBe('admin-token');
  });
});
