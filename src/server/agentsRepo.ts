import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { builtInAgents, isPersonaId } from '../shared/personas.ts';
import type { AgentLook, AgentProfile, AgentVoice, AutonomyTier, AvatarMode } from '../shared/types.ts';
import type { RepoOptions } from './repo.ts';

export const MAX_AGENTS_PER_OWNER = 50;

export interface NewAgentInput {
  name: string;
  role: string;
  tagline: string;
  description: string;
  greeting: string;
  manner: string;
  avatarMode?: AvatarMode;
  avatarPhotoUrl?: string | null;
  maxAutonomyTier?: AutonomyTier;
  look: AgentLook;
  voice: AgentVoice;
}

export interface UpdateAgentInput {
  name?: string;
  role?: string;
  tagline?: string;
  description?: string;
  greeting?: string;
  manner?: string;
  avatarMode?: AvatarMode;
  avatarPhotoUrl?: string | null;
  maxAutonomyTier?: AutonomyTier;
  look?: AgentLook;
  voice?: AgentVoice;
}

export interface AgentRepo {
  listForOwner(ownerId: string): AgentProfile[];
  countCustomByOwner(ownerId: string): number;
  findForOwner(ownerId: string, id: string): AgentProfile | null;
  create(ownerId: string, input: NewAgentInput): AgentProfile;
  update(ownerId: string, id: string, patch: UpdateAgentInput): AgentProfile | null;
  remove(ownerId: string, id: string): boolean;
}

interface AgentRow {
  id: string;
  owner_id: string;
  name: string;
  role: string;
  tagline: string;
  description: string;
  greeting: string;
  manner: string;
  avatar_mode: string;
  avatar_photo_url: string | null;
  max_autonomy_tier: number;
  look_json: string;
  voice_json: string;
  created_at: number;
  updated_at: number;
}

function toAgentProfile(row: AgentRow): AgentProfile {
  return {
    id: row.id,
    builtIn: false,
    name: row.name,
    role: row.role,
    tagline: row.tagline,
    description: row.description,
    greeting: row.greeting,
    manner: row.manner,
    avatarMode: row.avatar_mode as AvatarMode,
    avatarPhotoUrl: row.avatar_photo_url,
    maxAutonomyTier: row.max_autonomy_tier as AutonomyTier,
    look: JSON.parse(row.look_json) as AgentLook,
    voice: JSON.parse(row.voice_json) as AgentVoice,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createAgentRepo(db: DatabaseSync, options: RepoOptions = {}): AgentRepo {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const findCustomOwned = (ownerId: string, id: string): AgentProfile | null => {
    const row = db
      .prepare('SELECT * FROM agents WHERE id = ? AND owner_id = ?')
      .get(id, ownerId) as AgentRow | undefined;
    return row ? toAgentProfile(row) : null;
  };

  return {
    listForOwner(ownerId) {
      const rows = db
        .prepare('SELECT * FROM agents WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC')
        .all(ownerId) as unknown as AgentRow[];
      return [...builtInAgents(), ...rows.map(toAgentProfile)];
    },

    countCustomByOwner(ownerId) {
      const row = db.prepare('SELECT COUNT(*) AS count FROM agents WHERE owner_id = ?').get(ownerId) as { count: number };
      return row.count;
    },

    findForOwner(ownerId, id) {
      if (isPersonaId(id)) {
        return builtInAgents().find((agent) => agent.id === id) ?? null;
      }
      return findCustomOwned(ownerId, id);
    },

    create(ownerId, input) {
      const id = newId();
      const timestamp = now();
      db.prepare(
        `INSERT INTO agents (
          id, owner_id, name, role, tagline, description, greeting, manner,
          avatar_mode, avatar_photo_url, max_autonomy_tier, look_json, voice_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        ownerId,
        input.name,
        input.role,
        input.tagline,
        input.description,
        input.greeting,
        input.manner,
        input.avatarMode ?? 'svg',
        input.avatarPhotoUrl ?? null,
        input.maxAutonomyTier ?? 1,
        JSON.stringify(input.look),
        JSON.stringify(input.voice),
        timestamp,
        timestamp,
      );
      const created = findCustomOwned(ownerId, id);
      if (!created) throw new Error('Agent was not saved.');
      return created;
    },

    update(ownerId, id, patch) {
      if (isPersonaId(id)) return null;
      const existing = findCustomOwned(ownerId, id);
      if (!existing) return null;
      const updated: AgentProfile = {
        ...existing,
        name: patch.name ?? existing.name,
        role: patch.role ?? existing.role,
        tagline: patch.tagline ?? existing.tagline,
        description: patch.description ?? existing.description,
        greeting: patch.greeting ?? existing.greeting,
        manner: patch.manner ?? existing.manner,
        avatarMode: patch.avatarMode ?? existing.avatarMode,
        avatarPhotoUrl: patch.avatarPhotoUrl !== undefined ? patch.avatarPhotoUrl : existing.avatarPhotoUrl,
        maxAutonomyTier: patch.maxAutonomyTier ?? existing.maxAutonomyTier,
        look: patch.look ?? existing.look,
        voice: patch.voice ?? existing.voice,
        updatedAt: now(),
      };
      db.prepare(
        `UPDATE agents SET
          name = ?, role = ?, tagline = ?, description = ?, greeting = ?, manner = ?,
          avatar_mode = ?, avatar_photo_url = ?, max_autonomy_tier = ?,
          look_json = ?, voice_json = ?, updated_at = ?
        WHERE id = ? AND owner_id = ?`,
      ).run(
        updated.name,
        updated.role,
        updated.tagline,
        updated.description,
        updated.greeting,
        updated.manner,
        updated.avatarMode,
        updated.avatarPhotoUrl,
        updated.maxAutonomyTier,
        JSON.stringify(updated.look),
        JSON.stringify(updated.voice),
        updated.updatedAt,
        id,
        ownerId,
      );
      return findCustomOwned(ownerId, id);
    },

    remove(ownerId, id) {
      if (isPersonaId(id)) return false;
      const result = db.prepare('DELETE FROM agents WHERE id = ? AND owner_id = ?').run(id, ownerId);
      return Number(result.changes) > 0;
    },
  };
}
