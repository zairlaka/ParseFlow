import { Router } from 'express';
import { DataAdminConfirmSchema } from '@parseflow/shared';
import { parse } from '../../common/http.js';
import type { Principal } from '../access/principal.js';
import type { DataAdminService } from './data-admin.service.js';

/** Reset and sample loading. Each action needs the exact confirmation phrase in its body. */
export function dataAdminRouter(service: DataAdminService): Router {
  const router = Router();

  router.get('/status', async (req, res) => {
    res.json({ data: await service.status(req.principal as Principal) });
  });

  router.post('/reset', async (req, res) => {
    const { confirm } = parse(DataAdminConfirmSchema, req.body);
    res.json({ data: await service.reset(req.principal as Principal, confirm) });
  });

  router.post('/seed', async (req, res) => {
    const { confirm } = parse(DataAdminConfirmSchema, req.body);
    res.status(201).json({ data: await service.seed(req.principal as Principal, confirm) });
  });

  return router;
}
