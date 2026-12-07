import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { MemoryEntry, MemoryKind } from '../shared/types.ts';
import type { RepoOptions } from './repo.ts';

export const MAX_MEMORIES_PER_OWNER = 500;

export interface NewMemoryInput {
  agentId?: string | null;
  kind?: MemoryKind;
  content: string;
  importance?: number;
  sourceConversationId?: string | null;
}

export interface UpdateMemoryInput {
  kind?: MemoryKind;
  content?: string;
  importance?: number;
  agentId?: string | null;
}

export interface MemoryFilter {
  agentId?: string;
  query?: string;
}

export interface MemoryRepo {
  listByOwner(ownerId: string, filter?: MemoryFilter): MemoryEntry[];
  countByOwner(ownerId: string): number;
  create(ownerId: string, input: NewMemoryInput): MemoryEntry;
  update(ownerId: string, id: string, patch: UpdateMemoryInput): MemoryEntry | null;
  remove(ownerId: string, id: string): boolean;
  retrieveRelevant(ownerId: string, agentId: string, userText: string, limit?: number): MemoryEntry[];
}

interface MemoryRow {
  id: string;
  owner_id: string;
  agent_id: string | null;
  kind: string;
  content: string;
  importance: number;
  source_conversation_id: string | null;
  created_at: number;
  updated_at: number;
}

function toMemoryEntry(row: MemoryRow): MemoryEntry {
  return {
    id: row.id,
    agentId: row.agent_id,
    kind: row.kind as MemoryKind,
    content: row.content,
    importance: row.importance,
    sourceConversationId: row.source_conversation_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 3),
  );
}

export function createMemoryRepo(db: DatabaseSync, options: RepoOptions = {}): MemoryRepo {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const findOwned = (ownerId: string, id: string): MemoryEntry | null => {
    const row = db.prepare('SELECT * FROM memories WHERE id = ? AND owner_id = ?').get(id, ownerId) as MemoryRow | undefined;
    return row ? toMemoryEntry(row) : null;
  };

  return {
    listByOwner(ownerId, filter = {}) {
      const rows = (
        filter.agentId
          ? db
              .prepare(
                'SELECT * FROM memories WHERE owner_id = ? AND (agent_id IS NULL OR agent_id = ?) ORDER BY importance DESC, updated_at DESC',
              )
              .all(ownerId, filter.agentId)
          : db.prepare('SELECT * FROM memories WHERE owner_id = ? ORDER BY importance DESC, updated_at DESC').all(ownerId)
      ) as unknown as MemoryRow[];
      const entries = rows.map(toMemoryEntry);
      const q = filter.query?.trim().toLowerCase();
      return q ? entries.filter((entry) => entry.content.toLowerCase().includes(q)) : entries;
    },

    countByOwner(ownerId) {
      const row = db.prepare('SELECT COUNT(*) AS count FROM memories WHERE owner_id = ?').get(ownerId) as { count: number };
      return row.count;
    },

    create(ownerId, input) {
      const id = newId();
      const timestamp = now();
      db.prepare(
        `INSERT INTO memories (
          id, owner_id, agent_id, kind, content, importance, source_conversation_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        ownerId,
        input.agentId ?? null,
        input.kind ?? 'fact',
        input.content,
        input.importance ?? 3,
        input.sourceConversationId ?? null,
        timestamp,
        timestamp,
      );
      const created = findOwned(ownerId, id);
      if (!created) throw new Error('Memory was not saved.');
      return created;
    },

    update(ownerId, id, patch) {
      const existing = findOwned(ownerId, id);
      if (!existing) return null;
      const updated: MemoryEntry = {
        ...existing,
        kind: patch.kind ?? existing.kind,
        content: patch.content ?? existing.content,
        importance: patch.importance ?? existing.importance,
        agentId: patch.agentId !== undefined ? patch.agentId : existing.agentId,
        updatedAt: now(),
      };
      db.prepare('UPDATE memories SET agent_id = ?, kind = ?, content = ?, importance = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(
        updated.agentId,
        updated.kind,
        updated.content,
        updated.importance,
        updated.updatedAt,
        id,
        ownerId,
      );
      return findOwned(ownerId, id);
    },

    remove(ownerId, id) {
      const result = db.prepare('DELETE FROM memories WHERE id = ? AND owner_id = ?').run(id, ownerId);
      return Number(result.changes) > 0;
    },

    retrieveRelevant(ownerId, agentId, userText, limit = 6) {
      const rows = db
        .prepare('SELECT * FROM memories WHERE owner_id = ? AND (agent_id IS NULL OR agent_id = ?) ORDER BY importance DESC, updated_at DESC')
        .all(ownerId, agentId) as unknown as MemoryRow[];
      if (rows.length === 0) return [];
      const queryTokens = tokenize(userText);
      const scored = rows.map((row) => {
        const entry = toMemoryEntry(row);
        const contentTokens = tokenize(entry.content);
        let overlap = 0;
        for (const token of queryTokens) {
          if (contentTokens.has(token)) overlap += 1;
        }
        const agentBonus = entry.agentId === agentId ? 1.5 : 0;
        const score = overlap * 3 + agentBonus + entry.importance * 0.5;
        const keep = overlap > 0 || entry.importance >= 4;
        return { entry, score, keep };
      });
      return scored
        .filter((item) => item.keep)
        .sort((a, b) => b.score - a.score || b.entry.updatedAt - a.entry.updatedAt)
        .slice(0, limit)
        .map((item) => item.entry);
    },
  };
}
