import { Hono } from 'hono';
import type { AgentRepo } from './agentsRepo.ts';
import type { AvatarSidecarClient } from './avatars/sidecarClient.ts';
import { MAX_AVATARS_PER_OWNER } from './avatarsRepo.ts';
import type { AvatarRepo } from './avatarsRepo.ts';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import { isUuid } from './owner.ts';
import { createAvatarSchema } from './schemas.ts';

export function avatarRoutes(avatars: AvatarRepo, sidecar?: AvatarSidecarClient, agents?: AgentRepo): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/status', async (c) => {
    const status = sidecar
      ? await sidecar.status()
      : { connected: false, endpoint: null, engine: 'browser_local' as const, capabilities: ['svg', 'stylized_3d_canvas'] };
    return ok(c, status);
  });

  app.get('/', (c) => ok(c, avatars.listByOwner(c.get('ownerId'))));

  app.post('/', async (c) => {
    const parsed = createAvatarSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    if (avatars.countByOwner(ownerId) >= MAX_AVATARS_PER_OWNER) return fail(c, 409, 'full');

    const { agentId, name, mode, photos, palette, consentAttested, styleSeed } = parsed.data;
    const primaryPhotoDataUrl = photos[0] ?? null;

    if (agentId && agents) {
      const existing = agents.findForOwner(ownerId, agentId);
      if (!existing || existing.builtIn) return fail(c, 400, 'invalid_request');
      agents.update(ownerId, agentId, {
        avatarMode: mode,
        avatarPhotoUrl: primaryPhotoDataUrl,
        look: palette,
      });
    }

    const created = avatars.create(ownerId, {
      agentId: agentId ?? null,
      name,
      mode,
      photoCount: photos.length,
      primaryPhotoDataUrl,
      palette,
      styleSeed,
      consentAttested,
    });
    return ok(c, created, 201);
  });

  app.delete('/:id', (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const removed = avatars.remove(c.get('ownerId'), id);
    if (!removed) return fail(c, 403, 'not_shared');
    return ok(c, { id });
  });

  return app;
}
