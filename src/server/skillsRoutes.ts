import { Hono } from 'hono';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import { isUuid } from './owner.ts';
import { createSkillSchema, updateSkillSchema } from './schemas.ts';
import { MAX_SKILLS_PER_OWNER } from './skillsRepo.ts';
import type { SkillRepo } from './skillsRepo.ts';

export function skillRoutes(skills: SkillRepo): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/', (c) => {
    const agentId = c.req.query('agentId')?.trim() || undefined;
    return ok(c, skills.listByOwner(c.get('ownerId'), agentId));
  });

  app.post('/', async (c) => {
    const parsed = createSkillSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    if (skills.countByOwner(ownerId) >= MAX_SKILLS_PER_OWNER) return fail(c, 409, 'full');
    const created = skills.create(ownerId, parsed.data);
    return ok(c, created, 201);
  });

  app.patch('/:id', async (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const parsed = updateSkillSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const updated = skills.update(c.get('ownerId'), id, parsed.data);
    if (!updated) return fail(c, 403, 'not_shared');
    return ok(c, updated);
  });

  app.delete('/:id', (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const removed = skills.remove(c.get('ownerId'), id);
    if (!removed) return fail(c, 403, 'not_shared');
    return ok(c, { id });
  });

  return app;
}
