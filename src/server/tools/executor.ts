import type { DatabaseSync } from 'node:sqlite';
import type { AutonomyTier, ToolExecutionRecord } from '../../shared/types.ts';
import type { BillingRepo } from '../billing/billingRepo.ts';
import type { MemoryRepo } from '../memoryRepo.ts';
import { createBrowserWorker } from '../workers/browserWorker.ts';
import type { BrowserWorker } from '../workers/browserWorker.ts';
import { createOsBridge } from '../workers/osBridge.ts';
import type { OsBridge } from '../workers/osBridge.ts';
import { createAuditLog, redactArgs } from './auditLog.ts';
import type { AuditLog } from './auditLog.ts';
import { createKillSwitch } from './killSwitch.ts';
import type { KillSwitch } from './killSwitch.ts';
import { evaluatePolicy } from './policyEngine.ts';
import { createToolRegistry } from './registry.ts';
import type { ToolRegistry, ToolSpec } from './registry.ts';

const TOOL_DIRECTIVE_PATTERN = /\[\[TOOL:([a-z0-9_]+)\|(\{[\s\S]*?\})\]\]/g;

export interface ParsedToolDirective {
  toolName: string;
  args: Record<string, unknown>;
}

/** Extracts `[[TOOL:name|{...}]]` directives from a reply without altering ordinary text. */
export function extractToolDirectives(text: string): { cleanText: string; calls: ParsedToolDirective[] } {
  const calls: ParsedToolDirective[] = [];
  const cleanText = text
    .replace(TOOL_DIRECTIVE_PATTERN, (_full, toolName: string, rawJson: string) => {
      try {
        const parsed: unknown = JSON.parse(rawJson);
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          calls.push({ toolName, args: parsed as Record<string, unknown> });
        }
      } catch {
        // Malformed JSON directive is ignored safely.
      }
      return '';
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { cleanText, calls };
}

export interface RequestExecutionInput {
  ownerId: string;
  agentId: string;
  agentMaxTier: AutonomyTier;
  conversationId: string | null;
  channel: string;
  toolName: string;
  rawArgs: unknown;
}

export type ToolRequestErrorCode =
  | 'invalid_request'
  | 'not_shared'
  | 'kill_switch_active'
  | 'confirmation_required'
  | 'conflict'
  | 'quota_exceeded';

export class ToolRequestError extends Error {
  readonly code: ToolRequestErrorCode;
  readonly status: number;

  constructor(code: ToolRequestErrorCode, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export interface ToolExecutor {
  requestExecution(input: RequestExecutionInput): Promise<ToolExecutionRecord>;
  approveExecution(ownerId: string, id: string, confirmCode?: string): Promise<ToolExecutionRecord>;
  denyExecution(ownerId: string, id: string): ToolExecutionRecord;
}

export interface ToolSystem {
  registry: ToolRegistry;
  auditLog: AuditLog;
  killSwitch: KillSwitch;
  executor: ToolExecutor;
}

export interface CreateToolSystemOptions {
  db: DatabaseSync;
  memories?: MemoryRepo;
  billing?: BillingRepo;
  browser?: BrowserWorker;
  osBridge?: OsBridge;
  now?: () => number;
}

export function createToolSystem(options: CreateToolSystemOptions): ToolSystem {
  const now = options.now ?? Date.now;
  const auditLog = createAuditLog(options.db, { now });
  const killSwitch = createKillSwitch(auditLog, now);
  const browser = options.browser ?? createBrowserWorker();
  const osBridge = options.osBridge ?? createOsBridge();
  const registry = createToolRegistry({ browser, osBridge, memories: options.memories });

  const runTool = async (
    ownerId: string,
    record: ToolExecutionRecord,
    spec: ToolSpec,
    validArgs: Record<string, unknown>,
  ): Promise<ToolExecutionRecord> => {
    const controller = new AbortController();
    const untrack = killSwitch.trackTask(ownerId, controller);
    auditLog.update(ownerId, record.id, { status: 'running' });

    try {
      const resultSummary = await spec.execute(validArgs, {
        ownerId,
        agentId: record.agentId,
        conversationId: record.conversationId,
        signal: controller.signal,
      });
      if (controller.signal.aborted || killSwitch.isActive(ownerId)) {
        return (
          auditLog.update(ownerId, record.id, {
            status: 'aborted',
            error: 'kill_switch_aborted',
            completedAt: now(),
          }) ?? record
        );
      }
      options.billing?.recordUsage(ownerId, 'tool_runs', 1, { toolName: spec.name });
      return (
        auditLog.update(ownerId, record.id, {
          status: 'completed',
          resultSummary,
          completedAt: now(),
        }) ?? record
      );
    } catch (error) {
      const aborted = controller.signal.aborted || killSwitch.isActive(ownerId);
      const message = error instanceof Error ? error.message : 'Execution failed.';
      return (
        auditLog.update(ownerId, record.id, {
          status: aborted ? 'aborted' : 'failed',
          error: aborted ? 'kill_switch_aborted' : message,
          completedAt: now(),
        }) ?? record
      );
    } finally {
      untrack();
    }
  };

  const executor: ToolExecutor = {
    async requestExecution(input) {
      const spec = registry.get(input.toolName);
      if (!spec) throw new ToolRequestError('invalid_request', 400);
      const validArgs = spec.validate(input.rawArgs);
      if (!validArgs) throw new ToolRequestError('invalid_request', 400);
      if (options.billing && !options.billing.checkQuota(input.ownerId, 'tool_runs').allowed) {
        throw new ToolRequestError('quota_exceeded', 429);
      }

      const decision = evaluatePolicy({
        toolTier: spec.tier,
        agentMaxTier: input.agentMaxTier,
        channel: input.channel,
        killSwitchActive: killSwitch.isActive(input.ownerId),
      });

      const argsJson = redactArgs(validArgs);
      const summary = spec.summarize(validArgs);

      if (decision.action === 'block') {
        return auditLog.create(input.ownerId, {
          conversationId: input.conversationId,
          agentId: input.agentId,
          toolName: spec.name,
          tier: spec.tier,
          summary,
          argsJson,
          status: 'aborted',
          error: decision.reason,
          requestedByChannel: input.channel,
          requiresOutOfBandConfirm: decision.requiresOutOfBandConfirm,
          completedAt: now(),
        });
      }

      if (decision.action === 'require_approval') {
        return auditLog.create(input.ownerId, {
          conversationId: input.conversationId,
          agentId: input.agentId,
          toolName: spec.name,
          tier: spec.tier,
          summary,
          argsJson,
          status: 'pending_approval',
          requestedByChannel: input.channel,
          requiresOutOfBandConfirm: decision.requiresOutOfBandConfirm,
        });
      }

      const created = auditLog.create(input.ownerId, {
        conversationId: input.conversationId,
        agentId: input.agentId,
        toolName: spec.name,
        tier: spec.tier,
        summary,
        argsJson,
        status: 'approved',
        requestedByChannel: input.channel,
        requiresOutOfBandConfirm: false,
        decidedAt: now(),
      });
      return runTool(input.ownerId, created, spec, validArgs);
    },

    async approveExecution(ownerId, id, confirmCode) {
      const existing = auditLog.findOwned(ownerId, id);
      if (!existing) throw new ToolRequestError('not_shared', 403);
      if (existing.status !== 'pending_approval') throw new ToolRequestError('conflict', 409);
      if (killSwitch.isActive(ownerId)) throw new ToolRequestError('kill_switch_active', 409);
      if (existing.tier === 3 && confirmCode?.trim().toUpperCase() !== 'CONFIRM') {
        throw new ToolRequestError('confirmation_required', 400);
      }

      const spec = registry.get(existing.toolName);
      if (!spec) throw new ToolRequestError('invalid_request', 400);
      let parsedArgs: unknown = {};
      try {
        parsedArgs = JSON.parse(existing.argsJson);
      } catch {
        throw new ToolRequestError('invalid_request', 400);
      }
      const validArgs = spec.validate(parsedArgs);
      if (!validArgs) throw new ToolRequestError('invalid_request', 400);

      const approved =
        auditLog.update(ownerId, id, {
          status: 'approved',
          decidedAt: now(),
        }) ?? existing;
      return runTool(ownerId, approved, spec, validArgs);
    },

    denyExecution(ownerId, id) {
      const existing = auditLog.findOwned(ownerId, id);
      if (!existing) throw new ToolRequestError('not_shared', 403);
      if (existing.status !== 'pending_approval') throw new ToolRequestError('conflict', 409);
      return (
        auditLog.update(ownerId, id, {
          status: 'denied',
          decidedAt: now(),
          completedAt: now(),
        }) ?? existing
      );
    },
  };

  return { registry, auditLog, killSwitch, executor };
}
