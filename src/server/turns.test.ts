import { describe, expect, test } from 'vitest';
import { getPersona } from '../shared/personas.ts';
import { parseSse } from '../shared/sse.ts';
import type { ConversationDetail, TurnEvent } from '../shared/types.ts';
import { ALICE, call, createGate, createHarness, dataOf, errorOf, fakeBrain, readEvents, send, waitFor } from './testkit.ts';
import type { Harness } from './testkit.ts';

const GREETING = getPersona('mara').greeting;

async function startConversation(harness: Harness): Promise<string> {
  const created = dataOf(await call<ConversationDetail>(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'mara' } }));
  return created.id;
}

function turn(harness: Harness, id: string, body: unknown): Promise<Response> {
  return send(harness.app, 'POST', `/api/conversations/${id}/turns`, { as: ALICE, body });
}

const texts = (harness: Harness, id: string): string[] => harness.repo.listMessages(id).map((message) => message.text);

describe('a turn', () => {
  test('streams the caller’s message, the reply in pieces, then the stored reply', async () => {
    const harness = createHarness({ brain: fakeBrain(['Good ', 'to hear', ' it.']) });
    const id = await startConversation(harness);

    const response = await turn(harness, id, { text: '  I got the job  ' });
    const events = await readEvents(response);

    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(events.map((event) => event.type)).toEqual(['user', 'delta', 'delta', 'delta', 'done']);
    expect(events[0]).toMatchObject({ type: 'user', message: { role: 'user', text: 'I got the job' } });
    expect(events.at(-1)).toMatchObject({ type: 'done', message: { role: 'assistant', text: 'Good to hear it.', interrupted: false } });
    expect(texts(harness, id)).toEqual([GREETING, 'I got the job', 'Good to hear it.']);
  });

  test('gives the brain the persona, the earlier turns, and the new words', async () => {
    const harness = createHarness();
    const id = await startConversation(harness);

    await readEvents(await turn(harness, id, { text: 'Hello Mara' }));
    await readEvents(await turn(harness, id, { text: 'Tell me more', frame: { mediaType: 'image/jpeg', data: 'QUJD' } }));

    const second = harness.brain.turns[1];
    expect(second?.persona.id).toBe('mara');
    expect(second?.userText).toBe('Tell me more');
    expect(second?.frame).toEqual({ mediaType: 'image/jpeg', data: 'QUJD' });
    expect(second?.history.map((entry) => entry.text)).toEqual([GREETING, 'Hello Mara', 'Sure thing.']);
  });

  test('titles the conversation from the caller’s first words only', async () => {
    const harness = createHarness();
    const id = await startConversation(harness);

    await readEvents(await turn(harness, id, { text: 'planning a trip to Lisbon.' }));
    await readEvents(await turn(harness, id, { text: 'actually, Porto' }));

    expect(harness.repo.findById(id)?.title).toBe('Planning a trip to Lisbon');
  });

  test('trims the previous reply to what the caller heard before they cut in', async () => {
    const harness = createHarness();
    const id = await startConversation(harness);

    await readEvents(await turn(harness, id, { text: 'Wait, stop', interrupted: { heardText: "Hey, I'm Mara." } }));

    const stored = harness.repo.listMessages(id);
    expect(stored[0]).toMatchObject({ text: "Hey, I'm Mara.", interrupted: true });
    expect(harness.brain.turns[0]?.history).toEqual([{ role: 'assistant', text: "Hey, I'm Mara.", interrupted: true }]);
  });

  test('ignores heard text that the previous reply never contained', async () => {
    const harness = createHarness();
    const id = await startConversation(harness);

    await readEvents(await turn(harness, id, { text: 'Hello', interrupted: { heardText: 'I never said this' } }));

    expect(harness.repo.listMessages(id)[0]).toMatchObject({ text: GREETING, interrupted: false });
  });

  test.each([
    [{ text: '' }],
    [{ text: 'x'.repeat(2001) }],
    [{ text: 'hi', frame: { mediaType: 'image/png', data: 'QUJD' } }],
    [{ text: 'hi', frame: { mediaType: 'image/jpeg', data: 'not base64!' } }],
    [{ text: 'hi', interrupted: { messageId: 'x' } }],
  ])('rejects the invalid turn %o without calling the brain', async (body) => {
    const harness = createHarness();
    const id = await startConversation(harness);

    const response = await turn(harness, id, body);

    expect(response.status).toBe(400);
    expect(harness.brain.turns).toHaveLength(0);
    expect(texts(harness, id)).toEqual([GREETING]);
  });

  test('refuses turns once the conversation has ended', async () => {
    const harness = createHarness();
    const id = await startConversation(harness);
    harness.repo.end(id);

    const result = await call(harness.app, 'POST', `/api/conversations/${id}/turns`, { as: ALICE, body: { text: 'Still there?' } });

    expect(result.status).toBe(409);
    expect(errorOf(result)).toBe('ended');
  });

  test('refuses turns once the conversation is at its message cap', async () => {
    const harness = createHarness();
    const id = await startConversation(harness);
    for (let count = 0; count < 400; count += 1) harness.repo.addMessage({ conversationId: id, role: 'user', text: 'filler' });

    const result = await call(harness.app, 'POST', `/api/conversations/${id}/turns`, { as: ALICE, body: { text: 'One more' } });

    expect(errorOf(result)).toBe('full');
  });

  test('refuses a second turn while a reply is still in flight, then accepts the next', async () => {
    const gate = createGate();
    const brain = fakeBrain(async function* () {
      yield 'Thinking';
      await gate.wait;
      yield ' done.';
    });
    const harness = createHarness({ brain });
    const id = await startConversation(harness);

    const first = await turn(harness, id, { text: 'One' });
    const overlapping = await call(harness.app, 'POST', `/api/conversations/${id}/turns`, { as: ALICE, body: { text: 'Two' } });
    gate.open();
    await readEvents(first);
    const afterwards = await turn(harness, id, { text: 'Three' });

    expect(errorOf(overlapping)).toBe('busy');
    expect(afterwards.status).toBe(200);
    await readEvents(afterwards);
  });

  test('stops answering once every caller together has used the hour’s replies', async () => {
    const harness = createHarness({ turnsPerHour: 1 });
    const id = await startConversation(harness);
    await readEvents(await turn(harness, id, { text: 'One' }));

    const second = await call(harness.app, 'POST', `/api/conversations/${id}/turns`, { as: ALICE, body: { text: 'Two' }, address: '10.0.0.9' });

    expect(second.status).toBe(429);
    expect(errorOf(second)).toBe('over_budget');
    expect(Number(second.response.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(texts(harness, id)).toEqual([GREETING, 'One', 'Sure thing.']);
  });

  test('spends none of the shared hourly budget on a turn it turns away', async () => {
    const harness = createHarness({ turnsPerHour: 1 });
    const id = await startConversation(harness);

    const rejected = await turn(harness, id, { text: '' });
    const accepted = await turn(harness, id, { text: 'Hello' });

    expect(rejected.status).toBe(400);
    expect(accepted.status).toBe(200);
    await readEvents(accepted);
  });

  test('refuses a turn when the call was ended while its body was still arriving', async () => {
    const harness = createHarness();
    const id = await startConversation(harness);
    const findById = harness.repo.findById.bind(harness.repo);
    let lookups = 0;
    // The first lookup authorises the caller; the call ends before the body has been read.
    harness.repo.findById = (conversationId) => {
      const found = findById(conversationId);
      lookups += 1;
      if (lookups === 1) harness.repo.end(id);
      return found;
    };

    const result = await call(harness.app, 'POST', `/api/conversations/${id}/turns`, { as: ALICE, body: { text: 'Still there?' } });

    expect(errorOf(result)).toBe('ended');
    expect(harness.brain.turns).toHaveLength(0);
  });
});

describe('a turn that goes wrong', () => {
  test('reports a failed reply and keeps the part that was produced, marked as cut off', async () => {
    const brain = fakeBrain(async function* () {
      yield 'I was saying';
      throw new Error('upstream closed with key sk-secret');
    });
    const harness = createHarness({ brain });
    const id = await startConversation(harness);

    const events = await readEvents(await turn(harness, id, { text: 'Go on' }));

    expect(events.at(-1)).toEqual({ type: 'error', error: 'reply_failed' });
    expect(JSON.stringify(events)).not.toContain('sk-secret');
    expect(harness.repo.listMessages(id).at(-1)).toMatchObject({ role: 'assistant', text: 'I was saying', interrupted: true });
  });

  test('reports a reply that failed before any words, storing nothing for it', async () => {
    const brain = fakeBrain(async function* () {
      throw new Error('no capacity');
    });
    const harness = createHarness({ brain });
    const id = await startConversation(harness);

    const events = await readEvents(await turn(harness, id, { text: 'Go on' }));

    expect(events.map((event) => event.type)).toEqual(['user', 'error']);
    expect(texts(harness, id)).toEqual([GREETING, 'Go on']);
  });

  test('reports an empty reply instead of storing a blank message', async () => {
    const harness = createHarness({ brain: fakeBrain(['  ', '\n']) });
    const id = await startConversation(harness);

    const events = await readEvents(await turn(harness, id, { text: 'Hello?' }));

    expect(events.at(-1)).toEqual({ type: 'error', error: 'no_reply' });
    expect(texts(harness, id)).toEqual([GREETING, 'Hello?']);
  });

  test('stops the brain and keeps the partial reply when the caller disconnects', async () => {
    const gate = createGate();
    const brain = fakeBrain(async function* () {
      yield 'Well,';
      await gate.wait;
      yield ' as I was saying';
    });
    const harness = createHarness({ brain });
    const id = await startConversation(harness);

    const response = await turn(harness, id, { text: 'Tell me everything' });
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    await waitFor(() => harness.brain.turns[0]?.signal.aborted === true);
    gate.open();
    await waitFor(() => harness.repo.listMessages(id).length === 3);

    expect(harness.repo.listMessages(id).at(-1)).toMatchObject({ text: 'Well,', interrupted: true });
  });

  test('reports a storage failure during the stream without leaking it', async () => {
    const harness = createHarness();
    const id = await startConversation(harness);
    const addMessage = harness.repo.addMessage.bind(harness.repo);
    harness.repo.addMessage = (input) => {
      if (input.role === 'assistant') throw new Error('database is locked at C:\\data');
      return addMessage(input);
    };

    const raw = await (await turn(harness, id, { text: 'Hi' })).text();
    const events = parseSse(raw).payloads.map((payload) => JSON.parse(payload) as TurnEvent);
    const retry = await turn(harness, id, { text: 'Again' });

    expect(events.at(-1)).toEqual({ type: 'error', error: 'server_error' });
    expect(raw).not.toContain('database is locked');
    expect(retry.status).toBe(200);
    await readEvents(retry);
  });
});

describe('hanging up in the middle of a reply', () => {
  const end = (harness: Harness, id: string, body?: unknown) =>
    call<ConversationDetail>(harness.app, 'POST', `/api/conversations/${id}/end`, { as: ALICE, body });

  test('trims the last reply to what the caller had heard', async () => {
    const harness = createHarness({ brain: fakeBrain(['Once there was a fox. ', 'It lived by a river.']) });
    const id = await startConversation(harness);
    await readEvents(await turn(harness, id, { text: 'Tell me a story' }));

    const ended = dataOf(await end(harness, id, { interrupted: { heardText: 'Once there was a fox.' } }));

    expect(ended.status).toBe('ended');
    expect(ended.messages.at(-1)).toMatchObject({ role: 'assistant', text: 'Once there was a fox.', interrupted: true });
  });

  test('waits for a reply that is still being written, then trims it', async () => {
    const gate = createGate();
    const brain = fakeBrain(async function* () {
      yield 'Well, as I';
      await gate.wait;
      yield ' was saying';
    });
    const harness = createHarness({ brain });
    const id = await startConversation(harness);
    const response = await turn(harness, id, { text: 'Go on' });
    const reader = response.body?.getReader();
    await reader?.read();

    const ended = await end(harness, id, { interrupted: { heardText: 'Well,' } });
    await reader?.cancel();
    await waitFor(() => harness.brain.turns[0]?.signal.aborted === true);
    gate.open();
    await waitFor(() => harness.repo.listMessages(id).at(-1)?.text === 'Well,');

    expect(ended.status).toBe(200);
    expect(harness.repo.listMessages(id).at(-1)).toMatchObject({ role: 'assistant', interrupted: true });
    expect(harness.repo.findById(id)?.status).toBe('ended');
  });

  test('drops a reply the caller heard none of', async () => {
    const harness = createHarness();
    const id = await startConversation(harness);
    await readEvents(await turn(harness, id, { text: 'Quick question' }));

    await end(harness, id, { interrupted: { heardText: '' } });

    expect(texts(harness, id)).toEqual([GREETING, 'Quick question']);
  });

  test('rejects a malformed hang-up and leaves the call open', async () => {
    const harness = createHarness();
    const id = await startConversation(harness);

    const result = await end(harness, id, { interrupted: { heard: 'Hey' } });

    expect(result.status).toBe(400);
    expect(errorOf(result)).toBe('invalid_request');
    expect(harness.repo.findById(id)?.status).toBe('live');
  });

  test('survives a storage failure while trimming, without failing the stream', async () => {
    const gate = createGate();
    const brain = fakeBrain(async function* () {
      yield 'Well, as I';
      await gate.wait;
    });
    const harness = createHarness({ brain });
    const id = await startConversation(harness);
    harness.repo.truncateLastAssistant = () => {
      throw new Error('database is locked at C:\\data');
    };
    const response = await turn(harness, id, { text: 'Go on' });

    await end(harness, id, { interrupted: { heardText: 'Well,' } });
    gate.open();
    const raw = await response.text();
    const retry = await call(harness.app, 'POST', `/api/conversations/${id}/turns`, { as: ALICE, body: { text: 'Again' } });

    expect(raw).not.toContain('database is locked');
    expect(errorOf(retry)).toBe('ended');
  });
});
