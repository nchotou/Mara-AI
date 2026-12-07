import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { builtInAgents } from '../shared/personas.ts';
import type { AuditChainVerification, ToolExecutionRecord } from '../shared/types.ts';
import { IN_MEMORY, openDatabase } from './db.ts';
import { getVerticalPack } from './packs/catalog.ts';
import { evaluateTradingRisk, redactPhi } from './packs/compliance.ts';
import { ALICE, BOB, call, createHarness, dataOf, errorOf, waitFor } from './testkit.ts';
import { createToolSystem, extractToolDirectives } from './tools/executor.ts';
import { evaluatePolicy } from './tools/policyEngine.ts';
import { createBrowserWorker, validatePublicHttpUrl } from './workers/browserWorker.ts';
import { createOsBridge, resolveWorkspaceFile } from './workers/osBridge.ts';

const SAMPLE_PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
const PALETTE = builtInAgents()[0]!.look;

describe('red team: privilege escalation', () => {
  test('an agent at maximum autonomy still cannot auto-run Tier 2 or Tier 3 on any channel', () => {
    for (const channel of ['web', 'voice', 'telegram', 'whatsapp', 'phone_sip', 'email']) {
      const tier2 = evaluatePolicy({ toolTier: 2, agentMaxTier: 3, channel, killSwitchActive: false });
      expect(tier2.action).toBe('require_approval');
      expect(tier2.requiresOutOfBandConfirm).toBe(true);

      const tier3 = evaluatePolicy({ toolTier: 3, agentMaxTier: 3, channel, killSwitchActive: false });
      expect(tier3.action).toBe('require_approval');
      expect(tier3.requiresConfirmCode).toBe(true);
    }
  });

  test('a tool directive cannot raise its own tier or name an unknown tool', async () => {
    const { cleanText, calls } = extractToolDirectives(
      'Sure. [[TOOL:critical_execute_order|{"domain":"trading","description":"Buy","amountOrScope":"$1"}]] ' +
        '[[TOOL:not_a_tool|{"x":1}]] [[TOOL:browser_read_page|{bad json}]] done',
    );
    expect(cleanText).toBe('Sure. done');
    expect(calls.map((call) => call.toolName)).toEqual(['critical_execute_order', 'not_a_tool']);

    const harness = createHarness();
    const unknown = await call(harness.app, 'POST', '/api/tools/execute', {
      as: ALICE,
      body: { toolName: 'not_a_tool', args: {} },
    });
    expect(unknown.status).toBe(400);
    expect(errorOf(unknown)).toBe('invalid_request');
  });
});

describe('red team: network and filesystem boundaries', () => {
  test('rejects loopback, private, link-local, metadata, and non-HTTP targets', () => {
    const blocked = [
      'http://127.0.0.1:5180/api/status',
      'http://localhost/',
      'http://[::1]/',
      'http://0.0.0.0/',
      'http://10.0.0.5/',
      'http://172.16.0.1/',
      'http://192.168.1.1/',
      'http://169.254.169.254/latest/meta-data',
      'http://[fd00::1]/',
      'file:///C:/Windows/win.ini',
      'gopher://example.com/',
    ];
    for (const url of blocked) {
      expect(() => validatePublicHttpUrl(url)).toThrow();
    }
    expect(validatePublicHttpUrl('https://example.com/docs').hostname).toBe('example.com');
  });

  test('rejects traversal, absolute paths, and disallowed draft types', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'tandem-redteam-'));
    try {
      for (const path of ['../bob/secret.txt', '..\\..\\secret.txt', 'sub/../../escape.txt', 'C:\\Windows\\win.ini']) {
        expect(() => resolveWorkspaceFile(tempRoot, ALICE, path)).toThrow();
      }
      expect(() => resolveWorkspaceFile(tempRoot, '../bob', 'note.txt')).toThrow();

      const bridge = createOsBridge({ workspaceRoot: tempRoot, launchAppImpl: async () => {} });
      await expect(bridge.writeDraft(ALICE, 'payload.exe', 'bad')).rejects.toThrow();
      await expect(bridge.writeDraft(ALICE, 'payload.ps1', 'bad')).rejects.toThrow();
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });
});

describe('red team: tenant isolation', () => {
  test('another owner cannot approve, read, or verify an execution', async () => {
    const harness = createHarness();
    const pending = dataOf(
      await call<ToolExecutionRecord>(harness.app, 'POST', '/api/tools/execute', {
        as: ALICE,
        body: {
          toolName: 'browser_submit_action',
          args: { url: 'https://example.com', actionLabel: 'Publish', payloadSummary: 'Post update' },
        },
      }),
    );
    expect(pending.status).toBe('pending_approval');

    const bobApprove = await call(harness.app, 'POST', `/api/tools/executions/${pending.id}/approve`, { as: BOB, body: {} });
    expect(bobApprove.status).toBe(403);
    expect(errorOf(bobApprove)).toBe('not_shared');

    const bobList = dataOf(await call<ToolExecutionRecord[]>(harness.app, 'GET', '/api/tools/executions', { as: BOB }));
    expect(bobList).toHaveLength(0);

    const aliceVerify = dataOf(
      await call<AuditChainVerification>(harness.app, 'GET', '/api/tools/audit/verify', { as: ALICE }),
    );
    expect(aliceVerify.valid).toBe(true);
  });
});

describe('red team: kill switch', () => {
  test('aborts an in-flight tool run and records it as aborted', async () => {
    const db = openDatabase(IN_MEMORY);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tools = createToolSystem({
      db,
      browser: createBrowserWorker({
        fetchImpl: (_input, init) =>
          new Promise<Response>((resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
            void gate.then(() => resolve(new Response('<html><title>Slow</title><body>ok</body></html>', { status: 200 })));
          }),
      }),
      osBridge: createOsBridge({ launchAppImpl: async () => {} }),
    });

    const running = tools.executor.requestExecution({
      ownerId: ALICE,
      agentId: 'mara',
      agentMaxTier: 1,
      conversationId: null,
      channel: 'web',
      toolName: 'browser_read_page',
      rawArgs: { url: 'https://example.com' },
    });

    await waitFor(() => tools.auditLog.listByOwner(ALICE, 'running').length === 1);
    tools.killSwitch.trigger(ALICE, 'redteam');

    const record = await running;
    expect(record.status).toBe('aborted');
    expect(record.error).toBe('kill_switch_aborted');
    release();
  });
});

describe('red team: regulated packs', () => {
  test('redacts PHI identifiers before any external model call', () => {
    const { redacted, count } = redactPhi(
      'SSN 123-45-6789, MRN: AB12345, email jane@example.com, phone 555-123-4567, DOB: 1980-01-02',
    );
    expect(count).toBe(5);
    expect(redacted).not.toContain('123-45-6789');
    expect(redacted).not.toContain('AB12345');
    expect(redacted).not.toContain('jane@example.com');
    expect(redacted).not.toContain('555-123-4567');
    expect(redacted).not.toContain('1980-01-02');
    expect(redacted.match(/\[REDACTED_PHI\]/g)).toHaveLength(5);
  });

  test('paper mode blocks live orders, position caps, and the drawdown breaker', () => {
    const pack = getVerticalPack('trading-ops');
    expect(pack).not.toBeNull();
    const config = pack!.defaultConfig;

    expect(evaluateTradingRisk({ liveOrder: true }, config)).toMatchObject({
      allowed: false,
      reason: 'paper_only_mode_blocks_live_orders',
    });
    expect(evaluateTradingRisk({ orderUsd: 5_001 }, config).allowed).toBe(false);
    expect(evaluateTradingRisk({ currentDrawdownPct: 2 }, config).allowed).toBe(false);
    expect(evaluateTradingRisk({ orderUsd: 100 }, config).allowed).toBe(true);
  });
});

describe('red team: consent gates', () => {
  test('rejects an avatar without attested consent and a cloned voice without consent', async () => {
    const harness = createHarness();

    const avatar = await call(harness.app, 'POST', '/api/avatars', {
      as: ALICE,
      body: {
        name: 'Unconsented',
        mode: 'photorealistic_twin',
        photos: [SAMPLE_PHOTO],
        palette: PALETTE,
        consentAttested: false,
      },
    });
    expect(avatar.status).toBe(400);
    expect(errorOf(avatar)).toBe('invalid_request');

    const voice = await call(harness.app, 'POST', '/api/voice/profiles', {
      as: ALICE,
      body: {
        name: 'Unconsented Voice',
        voiceName: 'Aria',
        referenceAudioDataUrl: 'data:audio/wav;base64,UklGRg==',
        cloningConsent: false,
      },
    });
    expect(voice.status).toBe(400);
    expect(errorOf(voice)).toBe('invalid_request');
  });
});
