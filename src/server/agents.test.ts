import { describe, expect, test } from 'vitest';
import { builtInAgents } from '../shared/personas.ts';
import type { AgentProfile, ConversationDetail } from '../shared/types.ts';
import { ALICE, BOB, call, createHarness, dataOf, errorOf, readEvents, send } from './testkit.ts';

const SAMPLE_AGENT = {
  name: 'Nova Strategist',
  role: 'Marketing Lead',
  tagline: 'Sharp hooks and campaign clarity',
  description: 'Helps plan video hooks and marketing sprints.',
  greeting: 'Hey! Nova here. Which campaign are we building today?',
  manner: 'Energetic, concise, and concrete.',
  avatarMode: 'svg' as const,
  maxAutonomyTier: 2 as const,
  look: builtInAgents()[0]!.look,
  voice: builtInAgents()[0]!.voice,
};

describe('agents API', () => {
  test('lists built-in personas Mara and Idris by default', async () => {
    const harness = createHarness();

    const list = dataOf(await call<AgentProfile[]>(harness.app, 'GET', '/api/agents', { as: ALICE }));

    expect(list.map((agent) => agent.id)).toEqual(['mara', 'idris']);
    expect(list.every((agent) => agent.builtIn)).toBe(true);
  });

  test('creates, updates, isolates by owner, and deletes custom agents', async () => {
    const harness = createHarness();

    const created = dataOf(await call<AgentProfile>(harness.app, 'POST', '/api/agents', { as: ALICE, body: SAMPLE_AGENT }));
    expect(created.builtIn).toBe(false);
    expect(created.name).toBe('Nova Strategist');
    expect(created.maxAutonomyTier).toBe(2);

    const aliceList = dataOf(await call<AgentProfile[]>(harness.app, 'GET', '/api/agents', { as: ALICE }));
    expect(aliceList.map((a) => a.id)).toContain(created.id);

    const bobRead = await call<AgentProfile>(harness.app, 'GET', `/api/agents/${created.id}`, { as: BOB });
    expect(bobRead.status).toBe(403);
    expect(errorOf(bobRead)).toBe('not_shared');

    const updated = dataOf(
      await call<AgentProfile>(harness.app, 'PATCH', `/api/agents/${created.id}`, { as: ALICE, body: { role: 'Chief Storyteller' } }),
    );
    expect(updated.role).toBe('Chief Storyteller');

    const deleted = dataOf(await call<{ id: string }>(harness.app, 'DELETE', `/api/agents/${created.id}`, { as: ALICE }));
    expect(deleted.id).toBe(created.id);

    const afterDelete = await call<AgentProfile>(harness.app, 'GET', `/api/agents/${created.id}`, { as: ALICE });
    expect(afterDelete.status).toBe(403);
  });

  test('refuses to edit or delete built-in personas', async () => {
    const harness = createHarness();

    const patchRes = await call(harness.app, 'PATCH', '/api/agents/mara', { as: ALICE, body: { name: 'Changed' } });
    const delRes = await call(harness.app, 'DELETE', '/api/agents/idris', { as: ALICE });

    expect(patchRes.status).toBe(400);
    expect(errorOf(patchRes)).toBe('invalid_request');
    expect(delRes.status).toBe(400);
    expect(errorOf(delRes)).toBe('invalid_request');
  });

  test('starts a conversation with a custom agent and forwards its persona to the brain', async () => {
    const harness = createHarness();
    const agent = dataOf(await call<AgentProfile>(harness.app, 'POST', '/api/agents', { as: ALICE, body: SAMPLE_AGENT }));

    const conv = dataOf(
      await call<ConversationDetail>(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: agent.id } }),
    );
    expect(conv.personaId).toBe(agent.id);
    expect(conv.messages[0]?.text).toBe(SAMPLE_AGENT.greeting);

    const response = await send(harness.app, 'POST', `/api/conversations/${conv.id}/turns`, {
      as: ALICE,
      body: { text: 'Let us plan Tuesday launch' },
    });
    const events = await readEvents(response);
    expect(events.at(-1)?.type).toBe('done');
    expect(harness.brain.turns[0]?.persona.name).toBe('Nova Strategist');
    expect(harness.brain.turns[0]?.persona.manner).toBe(SAMPLE_AGENT.manner);
  });
});
