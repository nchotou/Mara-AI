import { Hono } from 'hono';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import { isUuid } from './owner.ts';
import { createVoiceProfileSchema, synthesizeVoiceSchema } from './schemas.ts';
import type { VoiceEngine } from './voice/voiceEngine.ts';
import { MAX_VOICE_PROFILES_PER_OWNER } from './voice/voiceRepo.ts';
import type { VoiceRepo } from './voice/voiceRepo.ts';

export function voiceRoutes(voiceProfiles: VoiceRepo, voiceEngine: VoiceEngine): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/status', async (c) => ok(c, await voiceEngine.status()));

  app.get('/profiles', (c) => ok(c, voiceProfiles.listByOwner(c.get('ownerId'))));

  app.post('/profiles', async (c) => {
    const parsed = createVoiceProfileSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const data = parsed.data;
    if (data.referenceAudioDataUrl && !data.cloningConsent) {
      return fail(c, 400, 'invalid_request');
    }
    const ownerId = c.get('ownerId');
    if (voiceProfiles.countByOwner(ownerId) >= MAX_VOICE_PROFILES_PER_OWNER) {
      return fail(c, 409, 'full');
    }
    const created = voiceProfiles.create(ownerId, data);
    return ok(c, created, 201);
  });

  app.delete('/profiles/:id', (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const removed = voiceProfiles.remove(c.get('ownerId'), id);
    if (!removed) return fail(c, 403, 'not_shared');
    return ok(c, { id });
  });

  app.post('/synthesize', async (c) => {
    const parsed = synthesizeVoiceSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const result = await voiceEngine.synthesize(parsed.data);
    return ok(c, result);
  });

  return app;
}
