import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AuditChainVerification, AutonomyTier, ToolExecutionRecord, ToolExecutionStatus } from '../../shared/types.ts';
import type { RepoOptions } from '../repo.ts';

const SECRET_KEY_PATTERN = /password|secret|token|apikey|api_key|authorization|cookie/i;
const GENESIS_HASH = 'GENESIS';

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY_PATTERN.test(k) ? '[REDACTED]' : sanitizeValue(v);
    }
    return out;
  }
  return value;
}

export function redactArgs(args: unknown): string {
  return JSON.stringify(sanitizeValue(args ?? {}));
}

export function computeEntryHash(
  prevHash: string,
  fields: { id: string; ownerId: string; toolName: string; tier: number; argsJson: string; createdAt: number },
): string {
  return createHash('sha256')
    .update(`${prevHash}|${fields.id}|${fields.ownerId}|${fields.toolName}|${fields.tier}|${fields.argsJson}|${fields.createdAt}`)
    .digest('hex');
}

export interface NewAuditExecution {
  conversationId: string | null;
  agentId: string;
  toolName: string;
  tier: AutonomyTier;
  summary: string;
  argsJson: string;
  status: ToolExecutionStatus;
  requestedByChannel: string;
  requiresOutOfBandConfirm: boolean;
  resultSummary?: string | null;
  error?: string | null;
  decidedAt?: number | null;
  completedAt?: number | null;
}

export interface AuditUpdatePatch {
  status?: ToolExecutionStatus;
  resultSummary?: string | null;
  error?: string | null;
  decidedAt?: number | null;
  completedAt?: number | null;
}

export interface AuditLog {
  create(ownerId: string, input: NewAuditExecution): ToolExecutionRecord;
  update(ownerId: string, id: string, patch: AuditUpdatePatch): ToolExecutionRecord | null;
  findOwned(ownerId: string, id: string): ToolExecutionRecord | null;
  listByOwner(ownerId: string, status?: ToolExecutionStatus): ToolExecutionRecord[];
  abortPendingAndRunning(ownerId: string, reason: string): number;
  verifyChain(ownerId: string): AuditChainVerification;
}

interface ExecutionRow {
  seq: number;
  id: string;
  owner_id: string;
  conversation_id: string | null;
  agent_id: string;
  tool_name: string;
  tier: number;
  summary: string;
  args_json: string;
  status: string;
  result_summary: string | null;
  error: string | null;
  requested_by_channel: string;
  requires_oob: number;
  created_at: number;
  decided_at: number | null;
  completed_at: number | null;
  prev_hash: string;
  entry_hash: string;
}

function toRecord(row: ExecutionRow): ToolExecutionRecord {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    agentId: row.agent_id,
    toolName: row.tool_name,
    tier: row.tier as AutonomyTier,
    summary: row.summary,
    argsJson: row.args_json,
    status: row.status as ToolExecutionStatus,
    resultSummary: row.result_summary,
    error: row.error,
    requestedByChannel: row.requested_by_channel,
    requiresOutOfBandConfirm: row.requires_oob === 1,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    completedAt: row.completed_at,
    prevHash: row.prev_hash,
    entryHash: row.entry_hash,
  };
}

export function createAuditLog(db: DatabaseSync, options: RepoOptions = {}): AuditLog {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const findOwned = (ownerId: string, id: string): ToolExecutionRecord | null => {
    const row = db
      .prepare('SELECT * FROM tool_executions WHERE id = ? AND owner_id = ?')
      .get(id, ownerId) as ExecutionRow | undefined;
    return row ? toRecord(row) : null;
  };

  return {
    create(ownerId, input) {
      const id = newId();
      const createdAt = now();
      const latest = db
        .prepare('SELECT entry_hash FROM tool_executions WHERE owner_id = ? ORDER BY seq DESC LIMIT 1')
        .get(ownerId) as { entry_hash: string } | undefined;
      const prevHash = latest?.entry_hash ?? GENESIS_HASH;
      const entryHash = computeEntryHash(prevHash, {
        id,
        ownerId,
        toolName: input.toolName,
        tier: input.tier,
        argsJson: input.argsJson,
        createdAt,
      });

      db.prepare(
        `INSERT INTO tool_executions (
          id, owner_id, conversation_id, agent_id, tool_name, tier, summary, args_json,
          status, result_summary, error, requested_by_channel, requires_oob,
          created_at, decided_at, completed_at, prev_hash, entry_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        ownerId,
        input.conversationId,
        input.agentId,
        input.toolName,
        input.tier,
        input.summary,
        input.argsJson,
        input.status,
        input.resultSummary ?? null,
        input.error ?? null,
        input.requestedByChannel,
        input.requiresOutOfBandConfirm ? 1 : 0,
        createdAt,
        input.decidedAt ?? null,
        input.completedAt ?? null,
        prevHash,
        entryHash,
      );
      const created = findOwned(ownerId, id);
      if (!created) throw new Error('Tool execution was not saved.');
      return created;
    },

    update(ownerId, id, patch) {
      const existing = findOwned(ownerId, id);
      if (!existing) return null;
      db.prepare(
        `UPDATE tool_executions SET
          status = ?, result_summary = ?, error = ?, decided_at = ?, completed_at = ?
        WHERE id = ? AND owner_id = ?`,
      ).run(
        patch.status ?? existing.status,
        patch.resultSummary !== undefined ? patch.resultSummary : existing.resultSummary,
        patch.error !== undefined ? patch.error : existing.error,
        patch.decidedAt !== undefined ? patch.decidedAt : existing.decidedAt,
        patch.completedAt !== undefined ? patch.completedAt : existing.completedAt,
        id,
        ownerId,
      );
      return findOwned(ownerId, id);
    },

    findOwned,

    listByOwner(ownerId, status) {
      const rows = (
        status
          ? db.prepare('SELECT * FROM tool_executions WHERE owner_id = ? AND status = ? ORDER BY seq DESC LIMIT 100').all(ownerId, status)
          : db.prepare('SELECT * FROM tool_executions WHERE owner_id = ? ORDER BY seq DESC LIMIT 100').all(ownerId)
      ) as unknown as ExecutionRow[];
      return rows.map(toRecord);
    },

    abortPendingAndRunning(ownerId, reason) {
      const ts = now();
      const result = db
        .prepare(
          `UPDATE tool_executions
           SET status = 'aborted', error = ?, completed_at = ?
           WHERE owner_id = ? AND status IN ('pending_approval', 'approved', 'running')`,
        )
        .run(reason, ts, ownerId);
      return Number(result.changes);
    },

    verifyChain(ownerId) {
      const rows = db
        .prepare('SELECT * FROM tool_executions WHERE owner_id = ? ORDER BY seq ASC')
        .all(ownerId) as unknown as ExecutionRow[];
      let expectedPrev = GENESIS_HASH;
      for (const row of rows) {
        if (row.prev_hash !== expectedPrev) {
          return { valid: false, checked: rows.length, brokenAtId: row.id };
        }
        const expectedHash = computeEntryHash(expectedPrev, {
          id: row.id,
          ownerId: row.owner_id,
          toolName: row.tool_name,
          tier: row.tier,
          argsJson: row.args_json,
          createdAt: row.created_at,
        });
        if (row.entry_hash !== expectedHash) {
          return { valid: false, checked: rows.length, brokenAtId: row.id };
        }
        expectedPrev = row.entry_hash;
      }
      return { valid: true, checked: rows.length, brokenAtId: null };
    },
  };
}
