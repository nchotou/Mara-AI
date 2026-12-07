import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { AuditChainVerification, ConversationDetail, KillSwitchStatus, ToolExecutionRecord } from '../shared/types.ts';
import { IN_MEMORY, openDatabase } from './db.ts';
import { ALICE, BOB, call, createHarness, dataOf, errorOf, fakeBrain, readEvents, send } from './testkit.ts';
import { createAuditLog, redactArgs } from './tools/auditLog.ts';
import { createToolSystem } from './tools/executor.ts';
import { evaluatePolicy } from './tools/policyEngine.ts';
import { createBrowserWorker, validatePublicHttpUrl } from './workers/browserWorker.ts';
import { createOsBridge, resolveWorkspaceFile } from './workers/osBridge.ts';

describe('4-tier permission policy engine', () => {
  test('auto-allows Tier 0/1 within agent tier, requires OOB approval for Tier 2/3, and blocks on kill switch', () => {
    expect(evaluatePolicy({ toolTier: 0, agentMaxTier: 1, channel: 'voice', killSwitchActive: false }).action).toBe('allow');
    expect(evaluatePolicy({ toolTier: 1, agentMaxTier: 1, channel: 'voice', killSwitchActive: false }).action).toBe('allow');

    const tier2 = evaluatePolicy({ toolTier: 2, agentMaxTier: 3, channel: 'voice', killSwitchActive: false });
    expect(tier2).toMatchObject({ action: 'require_approval', requiresOutOfBandConfirm: true, requiresConfirmCode: false });

    const tier3 = evaluatePolicy({ toolTier: 3, agentMaxTier: 3, channel: 'web', killSwitchActive: false });
    expect(tier3).toMatchObject({ action: 'require_approval', requiresOutOfBandConfirm: true, requiresConfirmCode: true });

    const blocked = evaluatePolicy({ toolTier: 0, agentMaxTier: 3, channel: 'web', killSwitchActive: true });
    expect(blocked).toMatchObject({ action: 'block', reason: 'kill_switch_active' });
  });
});

describe('sandbox and SSRF security guards', () => {
  test('blocks private, loopback, metadata, and non-HTTP URLs', () => {
    expect(() => validatePublicHttpUrl('http://127.0.0.1:5180/api/status')).toThrow();
    expect(() => validatePublicHttpUrl('http://localhost:3000')).toThrow();
    expect(() => validatePublicHttpUrl('http://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => validatePublicHttpUrl('http://192.168.1.10/admin')).toThrow();
    expect(() => validatePublicHttpUrl('file:///C:/Windows/System32/drivers/etc/hosts')).toThrow();
    expect(validatePublicHttpUrl('https://example.com/docs').hostname).toBe('example.com');
  });

  test('blocks workspace path traversal and disallowed file extensions', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'tandem-ws-'));
    try {
      expect(() => resolveWorkspaceFile(tempRoot, ALICE, '../bob/secret.txt')).toThrow();
      expect(() => resolveWorkspaceFile(tempRoot, ALICE, 'C:\\Windows\\win.ini')).toThrow();

      const bridge = createOsBridge({ workspaceRoot: tempRoot, launchAppImpl: async () => {} });
      await expect(bridge.writeDraft(ALICE, 'payload.exe', 'bad')).rejects.toThrow();
      const saved = await bridge.writeDraft(ALICE, 'plan.md', '# Hello');
      expect(saved.bytes).toBe(7);
      const listed = await bridge.listFiles(ALICE);
      expect(listed).toEqual(['plan.md']);
      const readBack = await bridge.readFile(ALICE, 'plan.md');
      expect(readBack.content).toBe('# Hello');
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });
});

describe('hash-chained audit log and redaction', () => {
  test('redacts sensitive keys and detects tampering in the hash chain', () => {
    const redacted = redactArgs({ url: 'https://example.com', apiKey: 'sk-secret-123', nested: { token: 'abc' } });
    expect(redacted).not.toContain('sk-secret-123');
    expect(redacted).toContain('[REDACTED]');

    const db = openDatabase(IN_MEMORY);
    const audit = createAuditLog(db);
    const first = audit.create(ALICE, {
      conversationId: null,
      agentId: 'mara',
      toolName: 'workspace_list_files',
      tier: 0,
      summary: 'List workspace',
      argsJson: '{}',
      status: 'completed',
      requestedByChannel: 'web',
      requiresOutOfBandConfirm: false,
    });
    audit.create(ALICE, {
      conversationId: null,
      agentId: 'mara',
      toolName: 'browser_read_page',
      tier: 0,
      summary: 'Read page',
      argsJson: '{"url":"https://example.com"}',
      status: 'completed',
      requestedByChannel: 'web',
      requiresOutOfBandConfirm: false,
    });

    expect(audit.verifyChain(ALICE)).toEqual({ valid: true, checked: 2, brokenAtId: null });

    db.prepare('UPDATE tool_executions SET args_json = ? WHERE id = ?').run('{"tampered":true}', first.id);
    expect(audit.verifyChain(ALICE)).toEqual({ valid: false, checked: 2, brokenAtId: first.id });
  });
});

describe('tools API, approval gates, kill switch, and turn directives', () => {
  test('requires approval for Tier 2 and CONFIRM code for Tier 3, and isolates by owner', async () => {
    const harness = createHarness();

    const tier2 = dataOf(
      await call<ToolExecutionRecord>(harness.app, 'POST', '/api/tools/execute', {
        as: ALICE,
        body: {
          toolName: 'browser_submit_action',
          args: { url: 'https://example.com', actionLabel: 'Publish', payloadSummary: 'Post update' },
        },
      }),
    );
    expect(tier2.status).toBe('pending_approval');

    const bobApprove = await call(harness.app, 'POST', `/api/tools/executions/${tier2.id}/approve`, { as: BOB, body: {} });
    expect(bobApprove.status).toBe(403);
    expect(errorOf(bobApprove)).toBe('not_shared');

    const approved2 = dataOf(
      await call<ToolExecutionRecord>(harness.app, 'POST', `/api/tools/executions/${tier2.id}/approve`, { as: ALICE, body: {} }),
    );
    expect(approved2.status).toBe('completed');

    const tier3 = dataOf(
      await call<ToolExecutionRecord>(harness.app, 'POST', '/api/tools/execute', {
        as: ALICE,
        body: {
          toolName: 'critical_execute_order',
          args: { domain: 'trading', description: 'Buy 1 share SPY', amountOrScope: '$500' },
        },
      }),
    );
    expect(tier3.status).toBe('pending_approval');

    const missingCode = await call(harness.app, 'POST', `/api/tools/executions/${tier3.id}/approve`, { as: ALICE, body: {} });
    expect(missingCode.status).toBe(400);
    expect(errorOf(missingCode)).toBe('confirmation_required');

    const approved3 = dataOf(
      await call<ToolExecutionRecord>(harness.app, 'POST', `/api/tools/executions/${tier3.id}/approve`, {
        as: ALICE,
        body: { confirmCode: 'CONFIRM' },
      }),
    );
    expect(approved3.status).toBe('completed');

    const verify = dataOf(await call<AuditChainVerification>(harness.app, 'GET', '/api/tools/audit/verify', { as: ALICE }));
    expect(verify.valid).toBe(true);
    expect(verify.checked).toBe(2);
  });

  test('executes safe workspace/browser directives from brain replies and pauses Tier 2 directives', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'tandem-turn-tools-'));
    try {
      const db = openDatabase(IN_MEMORY);
      const tools = createToolSystem({
        db,
        browser: createBrowserWorker({
          fetchImpl: async () => new Response('<html><title>Public Docs</title><body>Hello world</body></html>', { status: 200 }),
          openUrlImpl: async () => {},
        }),
        osBridge: createOsBridge({ workspaceRoot: tempRoot, launchAppImpl: async () => {} }),
      });

      const harness = createHarness({
        tools,
        brain: fakeBrain([
          'I checked that page and staged the action. ',
          '[[TOOL:browser_read_page|{"url":"https://example.com"}]] ',
          '[[TOOL:browser_submit_action|{"url":"https://example.com","actionLabel":"Submit Form","payloadSummary":"Send contact inquiry"}]]',
        ]),
      });

      const conv = dataOf(
        await call<ConversationDetail>(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'mara' } }),
      );
      const res = await send(harness.app, 'POST', `/api/conversations/${conv.id}/turns`, {
        as: ALICE,
        body: { text: 'Read example.com and submit the form' },
      });
      const events = await readEvents(res);
      const toolEvents = events.filter((event) => event.type === 'tool_event');
      expect(toolEvents).toHaveLength(2);
      expect(toolEvents[0]?.execution.status).toBe('completed');
      expect(toolEvents[0]?.execution.resultSummary).toContain('Public Docs');
      expect(toolEvents[1]?.execution.status).toBe('pending_approval');
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  test('spoken kill switch aborts pending approvals and blocks subsequent executions until reset', async () => {
    const harness = createHarness();
    const conv = dataOf(
      await call<ConversationDetail>(harness.app, 'POST', '/api/conversations', { as: ALICE, body: { personaId: 'mara' } }),
    );

    await call<ToolExecutionRecord>(harness.app, 'POST', '/api/tools/execute', {
      as: ALICE,
      body: {
        toolName: 'browser_submit_action',
        args: { url: 'https://example.com', actionLabel: 'Post', payloadSummary: 'Draft post' },
      },
    });

    const killRes = await send(harness.app, 'POST', `/api/conversations/${conv.id}/turns`, {
      as: ALICE,
      body: { text: 'Emergency stop all agents right now' },
    });
    const events = await readEvents(killRes);
    expect(events.at(-1)?.type).toBe('done');
    expect(harness.brain.turns).toHaveLength(0);

    const blockedExec = dataOf(
      await call<ToolExecutionRecord>(harness.app, 'POST', '/api/tools/execute', {
        as: ALICE,
        body: { toolName: 'workspace_list_files', args: {} },
      }),
    );
    expect(blockedExec.status).toBe('aborted');
    expect(blockedExec.error).toBe('kill_switch_active');

    const reset = dataOf(
      await call<KillSwitchStatus>(harness.app, 'POST', '/api/tools/kill-switch', { as: ALICE, body: { active: false } }),
    );
    expect(reset.active).toBe(false);
  });
});
