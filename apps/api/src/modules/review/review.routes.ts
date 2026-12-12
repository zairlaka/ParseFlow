import { Router } from 'express';
import { z } from 'zod';
import { ChangeFlagStatusSchema, FlagStatusSchema, ResolveFlagSchema, ReviewNoteSchema, SeveritySchema, FlagTypeSchema } from '@parseflow/shared';
import { parse } from '../../common/http.js';
import { errors } from '../../common/errors.js';
import type { ReviewService } from './review.service.js';
import type { ExportService, ExportFormat } from '../exports/export.service.js';
import type { Principal } from '../access/principal.js';

function principalOf(req: { principal?: Principal }): Principal {
  if (!req.principal) throw new Error('principalMiddleware must run before routes');
  return req.principal;
}

const FlagQuerySchema = z.object({
  status: FlagStatusSchema.optional(),
  severity: SeveritySchema.optional(),
  type: FlagTypeSchema.optional(),
  documentId: z.uuid().optional(),
});

/** Mounted at /api/projects/:projectId. Every route checks access in the service layer. */
export function reviewRouter(deps: { review: ReviewService; exporter: ExportService }): Router {
  const router = Router({ mergeParams: true });
  const projectOf = (req: { params: unknown }) => (req.params as { projectId: string }).projectId;
  const flagOf = (req: { params: unknown }) => (req.params as { flagId: string }).flagId;

  router.get('/flags', async (req, res) => {
    const filters = parse(FlagQuerySchema, req.query);
    res.json({ data: await deps.review.listFlags(principalOf(req), projectOf(req), filters) });
  });

  router.get('/flags/:flagId', async (req, res) => {
    res.json({ data: await deps.review.getFlag(principalOf(req), projectOf(req), flagOf(req)) });
  });

  router.post('/flags/:flagId/resolve', async (req, res) => {
    const input = parse(ResolveFlagSchema, req.body);
    res.json({ data: await deps.review.resolveFlag(principalOf(req), projectOf(req), flagOf(req), input) });
  });

  router.post('/flags/:flagId/status', async (req, res) => {
    const input = parse(ChangeFlagStatusSchema, req.body);
    res.json({ data: await deps.review.changeStatus(principalOf(req), projectOf(req), flagOf(req), input) });
  });

  router.post('/flags/:flagId/notes', async (req, res) => {
    const input = parse(ReviewNoteSchema, req.body);
    res.status(201).json({ data: await deps.review.addNote(principalOf(req), projectOf(req), flagOf(req), input.body) });
  });

  router.get('/fields', async (req, res) => {
    const documentId = typeof req.query.documentId === 'string' ? req.query.documentId : undefined;
    res.json({ data: await deps.review.listFields(principalOf(req), projectOf(req), documentId) });
  });

  router.get('/activity', async (req, res) => {
    res.json({ data: await deps.review.activity(principalOf(req), projectOf(req)) });
  });

  router.get('/export', async (req, res) => {
    const raw = req.query.format ?? 'json';
    if (raw !== 'json' && raw !== 'csv') throw errors.badRequest('format must be json or csv');
    const format: ExportFormat = raw;
    const file = await deps.exporter.build(principalOf(req), projectOf(req), format);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.body);
  });

  return router;
}
