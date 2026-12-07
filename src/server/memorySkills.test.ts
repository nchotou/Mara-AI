import { describe, expect, test } from 'vitest';
import type { ConversationDetail, MemoryEntry, SkillEntry } from '../shared/types.ts';
import { ALICE, BOB, call, createHarness, dataOf, errorOf, readEvents, send } from './testkit.ts';

describe('memories and skills API', () => {
  test('creates, filters, isolates by owner, and deletes memories', async () => {
    const harness = createHarness();

    const mem = dataOf(
      await call<MemoryEntry>(harness.app, 'POST', '/api/memories', {
        as: ALICE,
        body: { agentId: 'mara', kind: 'preference', content: 'User prefers crisp bullet summaries.', importance: 5 },
      }),
    );
    expect(mem.content).toContain('bullet summaries');

    const bobList = dataOf(await call<MemoryEntry[]>(harness.app, 'GET', '/api/memories', { as: BOB }));
    expect(bobList).toEqual([]);

    const bobDelete = await call(harness.app, 'DELETE', `/api/memories/${mem.id}`, { as: BOB });
    expect(bobDelete.status).toBe(403);
    expect(errorOf(bobDelete)).toBe('not_shared');

    const search = dataOf(await call<MemoryEntry[]>(harness.app, 'GET', '/api/memories?q=bullet', { as: ALICE }));
    expect(search.map((m) => m.id)).toEqual([mem.id]);

    dataOf(await call<{ id: string }>(harness.app, 'DELETE', `/api/memories/${mem.id}`, { as: ALICE }));
    expect(dataOf(await call<MemoryEntry[]>(harness.app, 'GET', '/api/memories', { as: ALICE }))).toEqual([]);
  });

  test('injects relevant memories and triggered skills into the brain turn contextPrompt', async () => {
    const harness = createHarness();

    await call<MemoryEntry>(harness.app, 'POST', '/api/memories', {
      as: ALICE,
      body: { agentId: null, kind: 'goal', content: 'Launch the weekly YouTube product teardown every Tuesday.', importance: 5 },
    });

    const skill = dataOf(
      await call<SkillEntry>(harness.app, 'POST', '/api/skills', {
        as: ALICE,
        body: {
          agentId: 'mara',
          name: 'Morning Brief',
          triggerPhrase: 'morning brief',
          instructions: 'Give 3 focused priorities and ask which one to execute first.',
          requiredTier: 0,
          enabled: true,
        },
      }),
    );

    const conv = dataOf(
      await call<ConversationDetail>(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'mara' } }),
    );

    const res = await send(harness.app, 'POST', `/api/conversations/${conv.id}/turns`, {
      as: ALICE,
      body: { text: 'Give me my morning brief for YouTube' },
    });
    const events = await readEvents(res);
    expect(events.at(-1)?.type).toBe('done');

    const turn = harness.brain.turns[0]!;
    expect(turn.contextPrompt).toContain('Launch the weekly YouTube product teardown');
    expect(turn.contextPrompt).toContain('Morning Brief: Give 3 focused priorities');

    const skillsAfter = dataOf(await call<SkillEntry[]>(harness.app, 'GET', '/api/skills', { as: ALICE }));
    expect(skillsAfter.find((s) => s.id === skill.id)?.usageCount).toBe(1);
  });

  test('omits contextPrompt when no memories or enabled skills match', async () => {
    const harness = createHarness();

    await call<SkillEntry>(harness.app, 'POST', '/api/skills', {
      as: ALICE,
      body: {
        name: 'Disabled Skill',
        triggerPhrase: 'hello',
        instructions: 'Should not inject when disabled.',
        enabled: false,
      },
    });

    const conv = dataOf(
      await call<ConversationDetail>(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'mara' } }),
    );
    await readEvents(await send(harness.app, 'POST', `/api/conversations/${conv.id}/turns`, { as: ALICE, body: { text: 'hello' } }));

    expect(harness.brain.turns[0]?.contextPrompt).toBeUndefined();
  });
});
