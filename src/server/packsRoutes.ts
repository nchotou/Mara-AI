import { Hono } from 'hono';
import type { VerticalPackId } from '../shared/types.ts';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import type { Orchestrator } from './orchestrator/orchestrator.ts';
import { isUuid } from './owner.ts';
import { getVerticalPack } from './packs/catalog.ts';
import type { PacksRepo } from './packs/packsRepo.ts';
import { packConfigPatchSchema, promoteSkillSchema, runMissionSchema } from './schemas.ts';

export function packRoutes(packs: PacksRepo, orchestrator: Orchestrator): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/', (c) => ok(c, packs.listPacksForOwner(c.get('ownerId'))));

  app.get('/runs', (c) => ok(c, packs.listRuns(c.get('ownerId'))));

  app.post('/runs', async (c) => {
    const parsed = runMissionSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const run = await orchestrator.runMission(c.get('ownerId'), parsed.data);
    return ok(c, run, run.status === 'blocked' ? 200 : 201);
  });

  app.post('/runs/:id/promote-skill', async (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const parsed = promoteSkillSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const skill = orchestrator.promoteRunToSkill(c.get('ownerId'), id, parsed.data);
    if (!skill) return fail(c, 404, 'not_found');
    return ok(c, skill, 201);
  });

  app.post('/:packId/install', (c) => {
    const packId = c.req.param('packId');
    if (!getVerticalPack(packId)) return fail(c, 404, 'not_found');
    const installed = orchestrator.installPack(c.get('ownerId'), packId as VerticalPackId);
    if (!installed) return fail(c, 404, 'not_found');
    return ok(c, installed, 201);
  });

  app.patch('/:packId/config', async (c) => {
    const packId = c.req.param('packId');
    if (!getVerticalPack(packId)) return fail(c, 404, 'not_found');
    const parsed = packConfigPatchSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const updated = packs.updatePackConfig(c.get('ownerId'), packId as VerticalPackId, parsed.data);
    if (!updated) return fail(c, 404, 'not_found');
    return ok(c, updated);
  });

  app.delete('/:packId', (c) => {
    const packId = c.req.param('packId');
    if (!getVerticalPack(packId)) return fail(c, 404, 'not_found');
    const removed = orchestrator.uninstallPack(c.get('ownerId'), packId as VerticalPackId);
    if (!removed) return fail(c, 404, 'not_found');
    return ok(c, { id: packId });
  });

  return app;
}
