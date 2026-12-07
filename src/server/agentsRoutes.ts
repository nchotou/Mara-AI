import { Hono } from 'hono';
import { isPersonaId } from '../shared/personas.ts';
import { MAX_AGENTS_PER_OWNER } from './agentsRepo.ts';
import type { AgentRepo } from './agentsRepo.ts';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import { isUuid } from './owner.ts';
import { createAgentSchema, updateAgentSchema } from './schemas.ts';

export function agentRoutes(agents: AgentRepo): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/', (c) => ok(c, agents.listForOwner(c.get('ownerId'))));

  app.post('/', async (c) => {
    const parsed = createAgentSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    if (agents.countCustomByOwner(ownerId) >= MAX_AGENTS_PER_OWNER) return fail(c, 409, 'full');
    const created = agents.create(ownerId, parsed.data);
    return ok(c, created, 201);
  });

  app.get('/:id', (c) => {
    const id = c.req.param('id');
    if (!isPersonaId(id) && !isUuid(id)) return fail(c, 403, 'not_shared');
    const agent = agents.findForOwner(c.get('ownerId'), id);
    if (!agent) return fail(c, 403, 'not_shared');
    return ok(c, agent);
  });

  app.patch('/:id', async (c) => {
    const id = c.req.param('id');
    if (isPersonaId(id)) return fail(c, 400, 'invalid_request');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const existing = agents.findForOwner(c.get('ownerId'), id);
    if (!existing) return fail(c, 403, 'not_shared');
    const parsed = updateAgentSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const updated = agents.update(c.get('ownerId'), id, parsed.data);
    if (!updated) return fail(c, 403, 'not_shared');
    return ok(c, updated);
  });

  app.delete('/:id', (c) => {
    const id = c.req.param('id');
    if (isPersonaId(id)) return fail(c, 400, 'invalid_request');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const removed = agents.remove(c.get('ownerId'), id);
    if (!removed) return fail(c, 403, 'not_shared');
    return ok(c, { id });
  });

  return app;
}
