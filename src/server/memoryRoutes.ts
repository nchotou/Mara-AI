import { Hono } from 'hono';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import { MAX_MEMORIES_PER_OWNER } from './memoryRepo.ts';
import type { MemoryRepo } from './memoryRepo.ts';
import { isUuid } from './owner.ts';
import { createMemorySchema, updateMemorySchema } from './schemas.ts';

export function memoryRoutes(memories: MemoryRepo): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/', (c) => {
    const agentId = c.req.query('agentId')?.trim() || undefined;
    const query = c.req.query('q')?.trim() || undefined;
    return ok(c, memories.listByOwner(c.get('ownerId'), { agentId, query }));
  });

  app.post('/', async (c) => {
    const parsed = createMemorySchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    if (memories.countByOwner(ownerId) >= MAX_MEMORIES_PER_OWNER) return fail(c, 409, 'full');
    const created = memories.create(ownerId, parsed.data);
    return ok(c, created, 201);
  });

  app.patch('/:id', async (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const parsed = updateMemorySchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const updated = memories.update(c.get('ownerId'), id, parsed.data);
    if (!updated) return fail(c, 403, 'not_shared');
    return ok(c, updated);
  });

  app.delete('/:id', (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const removed = memories.remove(c.get('ownerId'), id);
    if (!removed) return fail(c, 403, 'not_shared');
    return ok(c, { id });
  });

  return app;
}
