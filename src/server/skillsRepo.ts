import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AutonomyTier, SkillEntry } from '../shared/types.ts';
import type { RepoOptions } from './repo.ts';

export const MAX_SKILLS_PER_OWNER = 100;

export interface NewSkillInput {
  agentId?: string | null;
  name: string;
  triggerPhrase: string;
  instructions: string;
  requiredTier?: AutonomyTier;
  enabled?: boolean;
}

export interface UpdateSkillInput {
  agentId?: string | null;
  name?: string;
  triggerPhrase?: string;
  instructions?: string;
  requiredTier?: AutonomyTier;
  enabled?: boolean;
}

export interface SkillRepo {
  listByOwner(ownerId: string, agentId?: string): SkillEntry[];
  countByOwner(ownerId: string): number;
  create(ownerId: string, input: NewSkillInput): SkillEntry;
  update(ownerId: string, id: string, patch: UpdateSkillInput): SkillEntry | null;
  remove(ownerId: string, id: string): boolean;
  matchForTurn(ownerId: string, agentId: string, userText: string, limit?: number): SkillEntry[];
}

interface SkillRow {
  id: string;
  owner_id: string;
  agent_id: string | null;
  name: string;
  trigger_phrase: string;
  instructions: string;
  required_tier: number;
  enabled: number;
  usage_count: number;
  created_at: number;
  updated_at: number;
}

function toSkillEntry(row: SkillRow): SkillEntry {
  return {
    id: row.id,
    agentId: row.agent_id,
    name: row.name,
    triggerPhrase: row.trigger_phrase,
    instructions: row.instructions,
    requiredTier: row.required_tier as AutonomyTier,
    enabled: row.enabled === 1,
    usageCount: row.usage_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function meaningfulWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3);
}

export function createSkillRepo(db: DatabaseSync, options: RepoOptions = {}): SkillRepo {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const findOwned = (ownerId: string, id: string): SkillEntry | null => {
    const row = db.prepare('SELECT * FROM skills WHERE id = ? AND owner_id = ?').get(id, ownerId) as SkillRow | undefined;
    return row ? toSkillEntry(row) : null;
  };

  return {
    listByOwner(ownerId, agentId) {
      const rows = (
        agentId
          ? db
              .prepare('SELECT * FROM skills WHERE owner_id = ? AND (agent_id IS NULL OR agent_id = ?) ORDER BY updated_at DESC')
              .all(ownerId, agentId)
          : db.prepare('SELECT * FROM skills WHERE owner_id = ? ORDER BY updated_at DESC').all(ownerId)
      ) as unknown as SkillRow[];
      return rows.map(toSkillEntry);
    },

    countByOwner(ownerId) {
      const row = db.prepare('SELECT COUNT(*) AS count FROM skills WHERE owner_id = ?').get(ownerId) as { count: number };
      return row.count;
    },

    create(ownerId, input) {
      const id = newId();
      const timestamp = now();
      db.prepare(
        `INSERT INTO skills (
          id, owner_id, agent_id, name, trigger_phrase, instructions,
          required_tier, enabled, usage_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      ).run(
        id,
        ownerId,
        input.agentId ?? null,
        input.name,
        input.triggerPhrase,
        input.instructions,
        input.requiredTier ?? 0,
        input.enabled === false ? 0 : 1,
        timestamp,
        timestamp,
      );
      const created = findOwned(ownerId, id);
      if (!created) throw new Error('Skill was not saved.');
      return created;
    },

    update(ownerId, id, patch) {
      const existing = findOwned(ownerId, id);
      if (!existing) return null;
      const updated: SkillEntry = {
        ...existing,
        agentId: patch.agentId !== undefined ? patch.agentId : existing.agentId,
        name: patch.name ?? existing.name,
        triggerPhrase: patch.triggerPhrase ?? existing.triggerPhrase,
        instructions: patch.instructions ?? existing.instructions,
        requiredTier: patch.requiredTier ?? existing.requiredTier,
        enabled: patch.enabled ?? existing.enabled,
        updatedAt: now(),
      };
      db.prepare(
        `UPDATE skills SET
          agent_id = ?, name = ?, trigger_phrase = ?, instructions = ?,
          required_tier = ?, enabled = ?, updated_at = ?
        WHERE id = ? AND owner_id = ?`,
      ).run(
        updated.agentId,
        updated.name,
        updated.triggerPhrase,
        updated.instructions,
        updated.requiredTier,
        updated.enabled ? 1 : 0,
        updated.updatedAt,
        id,
        ownerId,
      );
      return findOwned(ownerId, id);
    },

    remove(ownerId, id) {
      const result = db.prepare('DELETE FROM skills WHERE id = ? AND owner_id = ?').run(id, ownerId);
      return Number(result.changes) > 0;
    },

    matchForTurn(ownerId, agentId, userText, limit = 3) {
      const rows = db
        .prepare('SELECT * FROM skills WHERE owner_id = ? AND enabled = 1 AND (agent_id IS NULL OR agent_id = ?) ORDER BY usage_count DESC, updated_at DESC')
        .all(ownerId, agentId) as unknown as SkillRow[];
      if (rows.length === 0) return [];
      const normalized = userText.toLowerCase();
      const userWords = new Set(meaningfulWords(userText));
      const matched: Array<{ skill: SkillEntry; score: number }> = [];

      for (const row of rows) {
        const skill = toSkillEntry(row);
        const trigger = skill.triggerPhrase.trim().toLowerCase();
        if (!trigger) continue;
        if (normalized.includes(trigger)) {
          matched.push({ skill, score: 10 + (skill.agentId === agentId ? 2 : 0) });
          continue;
        }
        const triggerWords = meaningfulWords(trigger);
        if (triggerWords.length === 0) continue;
        const hits = triggerWords.filter((w) => userWords.has(w)).length;
        if (hits / triggerWords.length >= 0.5) {
          matched.push({ skill, score: hits + (skill.agentId === agentId ? 1 : 0) });
        }
      }

      const selected = matched
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((item) => item.skill);

      const bump = db.prepare('UPDATE skills SET usage_count = usage_count + 1 WHERE id = ? AND owner_id = ?');
      return selected.map((skill) => {
        bump.run(skill.id, ownerId);
        return { ...skill, usageCount: skill.usageCount + 1 };
      });
    },
  };
}
