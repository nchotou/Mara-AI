import { Hono } from 'hono';
import { agentToPersona, isPersonaId } from '../shared/personas.ts';
import type { AgentRepo } from './agentsRepo.ts';
import { buildTwimlResponse } from './channels/channelGateway.ts';
import type { ChannelGateway } from './channels/channelGateway.ts';
import { MAX_CHANNELS_PER_OWNER } from './channels/channelsRepo.ts';
import type { ChannelRepo } from './channels/channelsRepo.ts';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import { isUuid } from './owner.ts';
import { createChannelSchema, inboundMessageSchema, updateChannelSchema } from './schemas.ts';

export interface ChannelRouteDeps {
  channels: ChannelRepo;
  gateway: ChannelGateway;
  agents?: AgentRepo;
}

export function channelRoutes({ channels, gateway, agents }: ChannelRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/', (c) => ok(c, channels.listByOwner(c.get('ownerId'))));

  app.post('/', async (c) => {
    const parsed = createChannelSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    if (channels.countByOwner(ownerId) >= MAX_CHANNELS_PER_OWNER) return fail(c, 409, 'full');

    const agentExists = Boolean(agents?.findForOwner(ownerId, parsed.data.agentId)) || isPersonaId(parsed.data.agentId);
    if (!agentExists) return fail(c, 400, 'invalid_request');

    const created = channels.create(ownerId, parsed.data);
    return ok(c, created, 201);
  });

  app.patch('/:id', async (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const parsed = updateChannelSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    if (parsed.data.agentId) {
      const validAgent = Boolean(agents?.findForOwner(ownerId, parsed.data.agentId)) || isPersonaId(parsed.data.agentId);
      if (!validAgent) return fail(c, 400, 'invalid_request');
    }
    const updated = channels.update(ownerId, id, parsed.data);
    if (!updated) return fail(c, 403, 'not_shared');
    return ok(c, updated);
  });

  app.delete('/:id', (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const removed = channels.remove(c.get('ownerId'), id);
    if (!removed) return fail(c, 403, 'not_shared');
    return ok(c, { id });
  });

  app.post('/:id/simulate', async (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const ownerId = c.get('ownerId');
    const binding = channels.findOwned(ownerId, id);
    if (!binding) return fail(c, 403, 'not_shared');
    if (!binding.enabled) return fail(c, 409, 'conflict');

    const parsed = inboundMessageSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');

    const result = await gateway.processInbound({
      ownerId,
      binding,
      senderHandle: parsed.data.senderHandle,
      text: parsed.data.text,
      mode: parsed.data.mode,
    });
    return ok(c, result);
  });

  app.post('/webhook/:id', async (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const secret = c.req.header('x-tandem-webhook-secret') ?? '';
    const record = channels.findByIdWithAuth(id);
    if (!record || !channels.verifySecret(record, secret) || !record.enabled) {
      return fail(c, 403, 'not_shared');
    }
    const parsed = inboundMessageSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');

    const result = await gateway.processInbound({
      ownerId: record.ownerId,
      binding: record,
      senderHandle: parsed.data.senderHandle,
      text: parsed.data.text,
      mode: parsed.data.mode,
    });
    return ok(c, result);
  });

  app.post('/webhook/:id/twilio-voice', async (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const secret = c.req.header('x-tandem-webhook-secret') ?? c.req.query('secret') ?? '';
    const record = channels.findByIdWithAuth(id);
    if (!record || !channels.verifySecret(record, secret) || !record.enabled) {
      return fail(c, 403, 'not_shared');
    }

    let spokenText = '';
    const contentType = c.req.header('content-type') ?? '';
    if (contentType.includes('application/json')) {
      const json = (await readJson(c)) as { SpeechResult?: unknown; text?: unknown } | undefined;
      if (typeof json?.SpeechResult === 'string') spokenText = json.SpeechResult;
      else if (typeof json?.text === 'string') spokenText = json.text;
    } else {
      const formText = await c.req.text();
      const params = new URLSearchParams(formText);
      spokenText = params.get('SpeechResult') ?? params.get('text') ?? '';
    }

    if (!spokenText.trim()) {
      const agent = agents?.findForOwner(record.ownerId, record.agentId);
      const greeting = agent ? agentToPersona(agent).greeting : 'Hello, how can I help you today?';
      return c.body(buildTwimlResponse(greeting, `/api/channels/webhook/${record.id}/twilio-voice`), 200, {
        'content-type': 'application/xml; charset=utf-8',
      });
    }

    const result = await gateway.processInbound({
      ownerId: record.ownerId,
      binding: record,
      text: spokenText,
      mode: 'voice_call',
    });
    const twiml = buildTwimlResponse(
      result.replyText || 'Done.',
      `/api/channels/webhook/${record.id}/twilio-voice`,
    );
    return c.body(twiml, 200, { 'content-type': 'application/xml; charset=utf-8' });
  });

  return app;
}
