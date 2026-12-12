import { Router } from 'express';
import { AiSettingsPatchSchema } from '@parseflow/shared';
import { parse } from '../../common/http.js';
import type { Principal } from '../access/principal.js';
import type { SettingsService } from './settings.service.js';

export function settingsRouter(service: SettingsService): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json({ data: await service.view() });
  });

  router.patch('/ai', async (req, res) => {
    const principal = req.principal as Principal;
    const patch = parse(AiSettingsPatchSchema, req.body);
    res.json({ data: await service.updateAi(principal, patch) });
  });

  return router;
}
