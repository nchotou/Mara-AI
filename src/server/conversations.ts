import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { agentToPersona, getPersona, isPersonaId } from '../shared/personas.ts';
import type { Persona } from '../shared/personas.ts';
import { clampTitle } from '../shared/title.ts';
import type { ConversationDetail, TurnEvent } from '../shared/types.ts';
import { rateLimited, tooMany } from './deps.ts';
import type { AppDeps, AppLimiters } from './deps.ts';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import { describeError } from './logger.ts';
import { isUuid } from './owner.ts';
import type { ConversationRecord, ConversationRepo } from './repo.ts';
import { createConversationSchema, endConversationSchema, turnSchema, updateConversationSchema } from './schemas.ts';
import { prepareTurn, streamReply } from './turns.ts';

/** Bounds on what one browser can store, so a script cannot fill the disk. */
const MAX_CONVERSATIONS_PER_OWNER = 200;
const MAX_MESSAGES_PER_CONVERSATION = 400;
/** The one key the shared turn budget is counted under. */
const EVERYONE = 'everyone';

function toDetail(repo: ConversationRepo, record: ConversationRecord, isOwner: boolean): ConversationDetail {
  const { ownerId: _ownerId, ...conversation } = record;
  return { ...conversation, messages: repo.listMessages(record.id), isOwner };
}

function resolveOwnerPersona(deps: AppDeps, ownerId: string, personaId: string): Persona | null {
  const custom = deps.agents?.findForOwner(ownerId, personaId);
  if (custom) return agentToPersona(custom);
  return isPersonaId(personaId) ? getPersona(personaId) : null;
}

/**
 * Every "you may not see this" case answers 403 not_shared, whether the id is
 * unknown, malformed, or simply private, so ids cannot be probed for existence.
 */
export function conversationRoutes(deps: AppDeps, limiters: AppLimiters): Hono<AppEnv> {
  const { repo, logger } = deps;
  const app = new Hono<AppEnv>();
  /** Conversations with a reply in flight; a second turn would interleave with it. */
  const activeTurns = new Set<string>();
  /** What a caller had heard when they hung up on a reply still being written; applied once it is stored. */
  const heardAtHangUp = new Map<string, string>();

  /** Must not throw: it runs as a stream closes, where an escaped error is written out to the caller. */
  const releaseTurn = (conversationId: string): void => {
    activeTurns.delete(conversationId);
    const heardText = heardAtHangUp.get(conversationId);
    if (heardText === undefined) return;
    heardAtHangUp.delete(conversationId);
    try {
      repo.truncateLastAssistant(conversationId, heardText);
    } catch (error) {
      logger.error('Could not trim the last reply', { conversationId, error: describeError(error) });
    }
  };

  const find = (id: string): ConversationRecord | null => (isUuid(id) ? repo.findById(id) : null);
  const findOwned = (id: string, ownerId: string): ConversationRecord | null => {
    const record = find(id);
    return record && record.ownerId === ownerId ? record : null;
  };

  app.get('/', (c) => ok(c, repo.listByOwner(c.get('ownerId'))));

  app.post('/', rateLimited(limiters.create), async (c) => {
    const parsed = createConversationSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    if (repo.listByOwner(ownerId).length >= MAX_CONVERSATIONS_PER_OWNER) return fail(c, 409, 'full');
    const persona = resolveOwnerPersona(deps, ownerId, parsed.data.personaId);
    if (!persona) return fail(c, 400, 'invalid_request');
    const record = repo.create({ ownerId, personaId: persona.id, greeting: persona.greeting });
    return ok(c, toDetail(repo, record, true), 201);
  });

  app.get('/:id', (c) => {
    const record = find(c.req.param('id'));
    const isOwner = record?.ownerId === c.get('ownerId');
    if (!record || (!isOwner && !record.shared)) return fail(c, 403, 'not_shared');
    return ok(c, toDetail(repo, record, isOwner));
  });

  app.patch('/:id', async (c) => {
    const record = findOwned(c.req.param('id'), c.get('ownerId'));
    if (!record) return fail(c, 403, 'not_shared');
    const parsed = updateConversationSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const title = parsed.data.title === undefined ? undefined : clampTitle(parsed.data.title);
    repo.update(record.id, { title, shared: parsed.data.shared });
    return ok(c, toDetail(repo, repo.findById(record.id) ?? record, true));
  });

  app.delete('/:id', (c) => {
    const record = findOwned(c.req.param('id'), c.get('ownerId'));
    if (!record) return fail(c, 403, 'not_shared');
    repo.remove(record.id);
    return ok(c, { id: record.id });
  });

  app.post('/:id/end', async (c) => {
    const record = findOwned(c.req.param('id'), c.get('ownerId'));
    if (!record) return fail(c, 403, 'not_shared');
    const parsed = endConversationSchema.safeParse((await readJson(c)) ?? {});
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const heardText = parsed.data.interrupted?.heardText;
    // Only a call still in progress can be trimmed; a finished transcript stays as it is.
    if (heardText !== undefined && record.status === 'live') {
      if (activeTurns.has(record.id)) heardAtHangUp.set(record.id, heardText);
      else repo.truncateLastAssistant(record.id, heardText);
    }
    repo.end(record.id);
    return ok(c, toDetail(repo, repo.findById(record.id) ?? record, true));
  });

  app.post('/:id/turns', rateLimited(limiters.turns), async (c) => {
    const ownerId = c.get('ownerId');
    if (!findOwned(c.req.param('id'), ownerId)) return fail(c, 403, 'not_shared');
    const parsed = turnSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    // Looked up again now the body is in: the call may have been ended or deleted while it arrived.
    const conversation = findOwned(c.req.param('id'), ownerId);
    if (!conversation) return fail(c, 403, 'not_shared');
    if (conversation.status !== 'live') return fail(c, 409, 'ended');
    if (conversation.messageCount >= MAX_MESSAGES_PER_CONVERSATION) return fail(c, 409, 'full');
    if (activeTurns.has(conversation.id)) return fail(c, 409, 'busy');
    if (deps.billing && !deps.billing.checkQuota(ownerId, 'llm_turns').allowed) {
      return fail(c, 429, 'quota_exceeded');
    }
    // Counted last, so only a turn that will reach the brain spends the shared budget.
    const budget = limiters.allTurns.take(EVERYONE);
    if (!budget.allowed) return tooMany(c, budget, 'over_budget');

    const prepared = prepareTurn(repo, conversation, parsed.data);
    activeTurns.add(conversation.id);
    const send = (stream: { writeSSE(message: { data: string }): Promise<void> }, event: TurnEvent): Promise<void> =>
      stream.writeSSE({ data: JSON.stringify(event) });

    return streamSSE(c, async (stream) => {
      const controller = new AbortController();
      stream.onAbort(() => controller.abort());
      try {
        const input = { conversation, prepared, body: parsed.data, signal: controller.signal };
        await streamReply(deps, input, (event) => send(stream, event));
      } catch (error) {
        // Caught here on purpose: an error that escapes is written to the
        // stream verbatim by the SSE helper, which would leak its message.
        logger.error('Turn stream failed', { conversationId: conversation.id, error: describeError(error) });
        await send(stream, { type: 'error', error: 'server_error' });
      } finally {
        releaseTurn(conversation.id);
      }
    });
  });

  return app;
}
