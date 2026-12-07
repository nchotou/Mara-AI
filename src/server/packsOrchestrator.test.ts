import { describe, expect, test } from 'vitest';
import type { AgentProfile, DepartmentPackSummary, OrchestrationRun, SkillEntry } from '../shared/types.ts';
import { ALICE, BOB, call, createHarness, dataOf, fakeBrain } from './testkit.ts';

describe('vertical department packs and multi-agent orchestrator', () => {
  test('lists all 4 vertical packs and installs specialist agents + starter skill on 1-click install', async () => {
    const harness = createHarness();

    const packs = dataOf(await call<DepartmentPackSummary[]>(harness.app, 'GET', '/api/packs', { as: ALICE }));
    expect(packs.map((p) => p.id)).toEqual(['marketing-video', 'research-analyst', 'trading-ops', 'cro-ops']);
    expect(packs.every((p) => !p.installed)).toBe(true);

    const installed = dataOf(await call<DepartmentPackSummary>(harness.app, 'POST', '/api/packs/marketing-video/install', { as: ALICE }));
    expect(installed.installed).toBe(true);
    expect(installed.installedAgentIds).toHaveLength(2);

    const aliceAgents = dataOf(await call<AgentProfile[]>(harness.app, 'GET', '/api/agents', { as: ALICE }));
    expect(aliceAgents.some((a) => a.name === 'Lyra Script Studio')).toBe(true);

    const bobPacks = dataOf(await call<DepartmentPackSummary[]>(harness.app, 'GET', '/api/packs', { as: BOB }));
    expect(bobPacks.find((p) => p.id === 'marketing-video')?.installed).toBe(false);
  });

  test('runs sequential specialist handoffs and promotes completed mission to a Hermes skill', async () => {
    let turnCount = 0;
    const harness = createHarness({
      brain: fakeBrain(async function* (turn) {
        turnCount += 1;
        yield `Handled by ${turn.persona.name} (step ${turnCount}).`;
      }),
    });

    await call(harness.app, 'POST', '/api/packs/research-analyst/install', { as: ALICE });
    const run = dataOf(
      await call<OrchestrationRun>(harness.app, 'POST', '/api/packs/runs', {
        as: ALICE,
        body: { packId: 'research-analyst', goal: 'Compare voice AI latency benchmarks' },
      }),
    );

    expect(run.status).toBe('completed');
    expect(run.steps).toHaveLength(2);
    expect(run.steps[0]?.agentName).toBe('Dr. Aria Chen');
    expect(run.steps[1]?.agentName).toBe('Julian Brief Editor');
    expect(harness.brain.turns[1]?.contextPrompt).toContain('Handled by Dr. Aria Chen (step 1).');

    const skill = dataOf(
      await call<SkillEntry>(harness.app, 'POST', `/api/packs/runs/${run.id}/promote-skill`, {
        as: ALICE,
        body: { name: 'Voice Latency Benchmark Workflow', triggerPhrase: 'voice latency' },
      }),
    );
    expect(skill.name).toBe('Voice Latency Benchmark Workflow');
    expect(skill.enabled).toBe(true);
  });

  test('CRO Operations pack redacts PII/PHI before calling the brain and flags human sign-off', async () => {
    const harness = createHarness({
      brain: fakeBrain(['Protocol review draft complete.']),
    });
    await call(harness.app, 'POST', '/api/packs/cro-ops/install', { as: ALICE });

    const run = dataOf(
      await call<OrchestrationRun>(harness.app, 'POST', '/api/packs/runs', {
        as: ALICE,
        body: {
          packId: 'cro-ops',
          goal: 'Screen patient SSN 123-45-6789, MRN-998811, email jane@example.com, phone 555-234-5678, DOB: 1984-05-11 for Phase II eligibility',
        },
      }),
    );

    expect(run.status).toBe('completed');
    expect(run.phiRedactionCount).toBe(5);
    expect(run.requiresHumanSignOff).toBe(true);
    expect(run.goal).not.toContain('123-45-6789');
    expect(run.goal).not.toContain('jane@example.com');
    expect(harness.brain.turns[0]?.userText).not.toContain('123-45-6789');
    expect(harness.brain.turns[0]?.userText).toContain('[REDACTED_PHI]');
  });

  test('Trading Operations pack enforces paper-only mode and risk circuit breakers before calling brain', async () => {
    const harness = createHarness();
    await call(harness.app, 'POST', '/api/packs/trading-ops/install', { as: ALICE });

    const blockedLive = dataOf(
      await call<OrchestrationRun>(harness.app, 'POST', '/api/packs/runs', {
        as: ALICE,
        body: {
          packId: 'trading-ops',
          goal: 'Buy 10 shares SPY',
          tradingOrderCheck: { orderUsd: 1000, currentDrawdownPct: 0.2, liveOrder: true },
        },
      }),
    );
    expect(blockedLive.status).toBe('blocked');
    expect(blockedLive.riskCheckNote).toBe('paper_only_mode_blocks_live_orders');
    expect(harness.brain.turns).toHaveLength(0);

    const blockedDrawdown = dataOf(
      await call<OrchestrationRun>(harness.app, 'POST', '/api/packs/runs', {
        as: ALICE,
        body: {
          packId: 'trading-ops',
          goal: 'Paper trade QQQ',
          tradingOrderCheck: { orderUsd: 1000, currentDrawdownPct: 2.5, liveOrder: false },
        },
      }),
    );
    expect(blockedDrawdown.status).toBe('blocked');
    expect(blockedDrawdown.riskCheckNote).toContain('daily_drawdown_circuit_breaker_tripped');
    expect(harness.brain.turns).toHaveLength(0);

    const allowedPaper = dataOf(
      await call<OrchestrationRun>(harness.app, 'POST', '/api/packs/runs', {
        as: ALICE,
        body: {
          packId: 'trading-ops',
          goal: 'Analyze SPY paper setup',
          tradingOrderCheck: { orderUsd: 2000, currentDrawdownPct: 0.5, liveOrder: false },
        },
      }),
    );
    expect(allowedPaper.status).toBe('completed');
    expect(allowedPaper.riskCheckNote).toBe('paper_risk_checks_passed');
    expect(harness.brain.turns).toHaveLength(2);
  });

  test('active kill switch blocks orchestration runs immediately', async () => {
    const harness = createHarness();
    await call(harness.app, 'POST', '/api/tools/kill-switch', { as: ALICE, body: { active: true, reason: 'test' } });

    const run = dataOf(
      await call<OrchestrationRun>(harness.app, 'POST', '/api/packs/runs', {
        as: ALICE,
        body: { packId: 'marketing-video', goal: 'Script a launch video' },
      }),
    );
    expect(run.status).toBe('blocked');
    expect(run.riskCheckNote).toBe('kill_switch_active');
    expect(harness.brain.turns).toHaveLength(0);
  });
});
