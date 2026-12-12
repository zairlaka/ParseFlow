import { Router } from 'express';
import { ProjectCreateSchema } from '@parseflow/shared';
import { parse } from '../../common/http.js';
import type { ProjectsService } from './projects.service.js';
import type { Principal } from '../access/principal.js';

function principalOf(req: { principal?: Principal }): Principal {
  if (!req.principal) throw new Error('principalMiddleware must run before routes');
  return req.principal;
}

export function projectsRouter(service: ProjectsService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json({ data: await service.list(principalOf(req)) });
  });

  router.post('/', async (req, res) => {
    const input = parse(ProjectCreateSchema, req.body);
    res.status(201).json({ data: await service.create(principalOf(req), input) });
  });

  router.get('/:projectId', async (req, res) => {
    res.json({ data: await service.get(principalOf(req), req.params.projectId) });
  });

  return router;
}
