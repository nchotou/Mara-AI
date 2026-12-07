import { describe, expect, test } from 'vitest';
import { getPersona } from '../shared/personas.ts';
import { UNTITLED } from '../shared/title.ts';
import type { Conversation, ConversationDetail, ServerStatus } from '../shared/types.ts';
import { isSameOrigin, OWNER_COOKIE } from './owner.ts';
import { createRateLimiter } from './rateLimit.ts';
import type { ConversationRepo } from './repo.ts';
import { ALICE, BASE_URL, BOB, call, createHarness, dataOf, errorOf } from './testkit.ts';
import type { Harness } from './testkit.ts';

const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999';

async function startConversation(harness: Harness, as: string = ALICE): Promise<ConversationDetail> {
  return dataOf(await call<ConversationDetail>(harness.app, 'POST', '/api/conversations', { as, body: { personaId: 'mara' } }));
}

describe('owner session', () => {
  test('gives a new browser an httpOnly, same-site owner cookie', async () => {
    const harness = createHarness({ newOwnerId: () => ALICE });

    const { response } = await call<ServerStatus>(harness.app, 'GET', '/api/status');

    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${OWNER_COOKIE}=${ALICE}`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).not.toContain('Secure');
  });

  test('marks the cookie Secure when the request arrived over https', async () => {
    const harness = createHarness();

    const { response } = await call(harness.app, 'GET', '/api/ping', { headers: { 'x-forwarded-proto': 'https' } });

    expect(response.headers.get('set-cookie')).toContain('Secure');
  });

  test('keeps a valid cookie and replaces a malformed one', async () => {
    const harness = createHarness();

    const kept = await call(harness.app, 'GET', '/api/ping', { as: ALICE });
    const replaced = await call(harness.app, 'GET', '/api/ping', { as: 'not-a-uuid' });

    expect(kept.response.headers.get('set-cookie')).toBeNull();
    expect(replaced.response.headers.get('set-cookie')).toContain(OWNER_COOKIE);
  });
});

describe('status', () => {
  test('reports the brain in use and the session length', async () => {
    const harness = createHarness({ sessionMinutes: 15 });

    const result = await call<ServerStatus>(harness.app, 'GET', '/api/status');

    expect(dataOf(result)).toEqual({
      brain: { provider: 'scripted', label: 'Demo', model: null, sees: false, destination: null, note: 'fake' },
      sessionMinutes: 15,
    });
    expect(result.response.headers.get('cache-control')).toBe('no-store');
    expect(result.response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  test('answers unknown API paths with a 404 envelope', async () => {
    const harness = createHarness();

    const result = await call(harness.app, 'GET', '/api/nope');

    expect(result.status).toBe(404);
    expect(errorOf(result)).toBe('not_found');
  });
});

describe('conversations', () => {
  test('starts a conversation that opens with the persona’s greeting', async () => {
    const harness = createHarness();

    const result = await call<ConversationDetail>(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'idris' } });

    const created = dataOf(result);
    expect(result.status).toBe(201);
    expect(created).toMatchObject({ personaId: 'idris', title: UNTITLED, status: 'live', shared: false, isOwner: true });
    expect(created.messages.map((message) => message.text)).toEqual([getPersona('idris').greeting]);
    expect(created).not.toHaveProperty('ownerId');
  });

  test.each([[{ personaId: 'nobody' }], [{ personaId: 'mara', extra: true }], [undefined]])('rejects the invalid body %o', async (body) => {
    const harness = createHarness();

    const result = await call(harness.app, 'POST', '/api/conversations', { as: ALICE, body });

    expect(result.status).toBe(400);
    expect(errorOf(result)).toBe('invalid_request');
  });

  test('rejects a body that is not JSON', async () => {
    const harness = createHarness();

    const result = await call(harness.app, 'POST', '/api/conversations', { as: ALICE, rawBody: '{oops' });

    expect(errorOf(result)).toBe('invalid_request');
  });

  test('lists only the caller’s own conversations', async () => {
    const harness = createHarness();
    const mine = await startConversation(harness, ALICE);
    await startConversation(harness, BOB);

    const listed = dataOf(await call<Conversation[]>(harness.app, 'GET', '/api/conversations', { as: ALICE }));

    expect(listed.map((conversation) => conversation.id)).toEqual([mine.id]);
  });

  test('stops one browser from storing an unbounded number of conversations', async () => {
    const harness = createHarness();
    for (let count = 0; count < 200; count += 1) harness.repo.create({ ownerId: ALICE, personaId: 'mara', greeting: 'Hi' });

    const result = await call(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'mara' } });

    expect(result.status).toBe(409);
    expect(errorOf(result)).toBe('full');
  });

  test('renames a conversation, trimming the title', async () => {
    const harness = createHarness();
    const { id } = await startConversation(harness);

    const result = await call<ConversationDetail>(harness.app, 'PATCH', `/api/conversations/${id}`, { as: ALICE, body: { title: '  Trip   plans ' } });

    expect(dataOf(result).title).toBe('Trip plans');
  });

  test.each([[{}], [{ title: '   ' }], [{ shared: 'yes' }], [{ title: 'x'.repeat(81) }]])('rejects the invalid change %o', async (body) => {
    const harness = createHarness();
    const { id } = await startConversation(harness);

    const result = await call(harness.app, 'PATCH', `/api/conversations/${id}`, { as: ALICE, body });

    expect(result.status).toBe(400);
  });

  test('ends a conversation', async () => {
    const harness = createHarness();
    const { id } = await startConversation(harness);

    const ended = dataOf(await call<ConversationDetail>(harness.app, 'POST', `/api/conversations/${id}/end`, { as: ALICE }));

    expect(ended.status).toBe('ended');
    expect(ended.endedAt).not.toBeNull();
  });

  test('deletes a conversation', async () => {
    const harness = createHarness();
    const { id } = await startConversation(harness);

    const removed = await call<{ id: string }>(harness.app, 'DELETE', `/api/conversations/${id}`, { as: ALICE });
    const after = await call(harness.app, 'GET', `/api/conversations/${id}`, { as: ALICE });

    expect(dataOf(removed)).toEqual({ id });
    expect(after.status).toBe(403);
  });
});

describe('sharing and access', () => {
  test('gives the same answer for private, unknown, and malformed ids', async () => {
    const harness = createHarness();
    const { id } = await startConversation(harness, ALICE);

    const hidden = await call(harness.app, 'GET', `/api/conversations/${id}`, { as: BOB });
    const unknown = await call(harness.app, 'GET', `/api/conversations/${UNKNOWN_ID}`, { as: BOB });
    const malformed = await call(harness.app, 'GET', '/api/conversations/whatever', { as: BOB });

    expect([hidden.status, unknown.status, malformed.status]).toEqual([403, 403, 403]);
    expect(hidden.body).toEqual({ success: false, error: 'not_shared' });
    expect(unknown.body).toEqual(hidden.body);
    expect(malformed.body).toEqual(hidden.body);
  });

  test('lets anyone read a shared conversation, as a viewer', async () => {
    const harness = createHarness();
    const { id } = await startConversation(harness, ALICE);
    await call(harness.app, 'PATCH', `/api/conversations/${id}`, { as: ALICE, body: { shared: true } });

    const viewed = dataOf(await call<ConversationDetail>(harness.app, 'GET', `/api/conversations/${id}`, { as: BOB }));

    expect(viewed).toMatchObject({ id, shared: true, isOwner: false });
    expect(viewed.messages).toHaveLength(1);
  });

  test('hides the conversation again once sharing is turned off', async () => {
    const harness = createHarness();
    const { id } = await startConversation(harness, ALICE);
    await call(harness.app, 'PATCH', `/api/conversations/${id}`, { as: ALICE, body: { shared: true } });
    await call(harness.app, 'PATCH', `/api/conversations/${id}`, { as: ALICE, body: { shared: false } });

    const result = await call(harness.app, 'GET', `/api/conversations/${id}`, { as: BOB });

    expect(errorOf(result)).toBe('not_shared');
  });

  test.each([
    ['PATCH', '', { title: 'Mine now' }],
    ['DELETE', '', undefined],
    ['POST', '/end', undefined],
    ['POST', '/turns', { text: 'hello' }],
  ])('a viewer cannot %s%s a shared conversation', async (method, suffix, body) => {
    const harness = createHarness();
    const { id } = await startConversation(harness, ALICE);
    await call(harness.app, 'PATCH', `/api/conversations/${id}`, { as: ALICE, body: { shared: true } });

    const result = await call(harness.app, method, `/api/conversations/${id}${suffix}`, { as: BOB, body });

    expect(result.status).toBe(403);
    expect(errorOf(result)).toBe('not_shared');
    expect(harness.repo.findById(id)).toMatchObject({ title: UNTITLED, status: 'live', messageCount: 1 });
  });
});

describe('request guards', () => {
  test('refuses a state-changing request sent from another site', async () => {
    const harness = createHarness();

    const crossOrigin = await call(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'mara' }, headers: { origin: 'https://evil.example' } });
    const crossSite = await call(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'mara' }, headers: { 'sec-fetch-site': 'cross-site' } });

    expect([crossOrigin.status, crossSite.status]).toEqual([403, 403]);
    expect(errorOf(crossOrigin)).toBe('bad_origin');
    expect(harness.repo.listByOwner(ALICE)).toEqual([]);
  });

  test('accepts the same request from the app’s own origin', async () => {
    const harness = createHarness();

    const result = await call(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'mara' }, headers: { origin: BASE_URL, 'sec-fetch-site': 'same-origin' } });

    expect(result.status).toBe(201);
  });

  test('judges origins by host, and treats an unparseable origin as foreign', () => {
    expect(isSameOrigin({ origin: 'http://tandem.test', fetchSite: undefined, host: 'tandem.test' })).toBe(true);
    expect(isSameOrigin({ origin: 'http://tandem.test:81', fetchSite: undefined, host: 'tandem.test' })).toBe(false);
    expect(isSameOrigin({ origin: 'null', fetchSite: undefined, host: 'tandem.test' })).toBe(false);
    expect(isSameOrigin({ origin: undefined, fetchSite: 'none', host: 'tandem.test' })).toBe(true);
    expect(isSameOrigin({ origin: undefined, fetchSite: 'same-site', host: 'tandem.test' })).toBe(false);
  });

  test('rate limits by socket address and says when to retry', async () => {
    const harness = createHarness({ limiters: { general: createRateLimiter({ limit: 1, windowMs: 30_000, now: () => 0 }) } });

    const first = await call(harness.app, 'GET', '/api/ping', { address: '10.0.0.1' });
    const second = await call(harness.app, 'GET', '/api/ping', { address: '10.0.0.1' });
    const other = await call(harness.app, 'GET', '/api/ping', { address: '10.0.0.2' });

    expect([first.status, second.status, other.status]).toEqual([200, 429, 200]);
    expect(errorOf(second)).toBe('rate_limited');
    expect(second.response.headers.get('retry-after')).toBe('30');
  });

  test('limits how fast conversations can be started', async () => {
    const harness = createHarness({ limiters: { create: createRateLimiter({ limit: 1, windowMs: 60_000 }) } });
    await startConversation(harness);

    const result = await call(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'mara' } });

    expect(result.status).toBe(429);
  });

  test('refuses a body larger than one turn could need', async () => {
    const harness = createHarness();
    const { id } = await startConversation(harness);

    const result = await call(harness.app, 'POST', `/api/conversations/${id}/turns`, { as: ALICE, rawBody: JSON.stringify({ text: 'x'.repeat(700 * 1024) }) });

    expect(result.status).toBe(413);
    expect(errorOf(result)).toBe('too_large');
  });

  test('hides the cause of an unexpected failure from the caller', async () => {
    const broken = { listByOwner: () => { throw new Error('disk is on fire at /secret/path'); } } as unknown as ConversationRepo;
    const errors: Array<Record<string, unknown> | undefined> = [];
    const logger = { info: () => {}, warn: () => {}, error: (_message: string, fields?: Record<string, unknown>) => errors.push(fields) };
    const harness = createHarness({ repo: broken, logger });

    const result = await call(harness.app, 'GET', '/api/conversations', { as: ALICE });

    expect(result.status).toBe(500);
    expect(result.body).toEqual({ success: false, error: 'server_error' });
    expect(errors[0]?.error).toContain('disk is on fire');
  });
});
