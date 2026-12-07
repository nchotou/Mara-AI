import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AgentLook, AvatarAsset, AvatarMode } from '../shared/types.ts';
import type { RepoOptions } from './repo.ts';

export const MAX_AVATARS_PER_OWNER = 30;

export interface NewAvatarInput {
  agentId?: string | null;
  name: string;
  mode: AvatarMode;
  photoCount: number;
  primaryPhotoDataUrl: string | null;
  palette: AgentLook;
  styleSeed?: number;
  consentAttested: boolean;
}

export interface AvatarRepo {
  listByOwner(ownerId: string): AvatarAsset[];
  countByOwner(ownerId: string): number;
  findOwned(ownerId: string, id: string): AvatarAsset | null;
  create(ownerId: string, input: NewAvatarInput): AvatarAsset;
  remove(ownerId: string, id: string): boolean;
}

interface AvatarRow {
  id: string;
  owner_id: string;
  agent_id: string | null;
  name: string;
  mode: string;
  photo_count: number;
  primary_photo_data_url: string | null;
  palette_json: string;
  style_seed: number;
  consent_attested: number;
  status: string;
  created_at: number;
  updated_at: number;
}

function toAvatarAsset(row: AvatarRow): AvatarAsset {
  return {
    id: row.id,
    agentId: row.agent_id,
    name: row.name,
    mode: row.mode as AvatarMode,
    photoCount: row.photo_count,
    primaryPhotoDataUrl: row.primary_photo_data_url,
    palette: JSON.parse(row.palette_json) as AgentLook,
    styleSeed: row.style_seed,
    consentAttested: row.consent_attested === 1,
    status: row.status as AvatarAsset['status'],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createAvatarRepo(db: DatabaseSync, options: RepoOptions = {}): AvatarRepo {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const findOwned = (ownerId: string, id: string): AvatarAsset | null => {
    const row = db
      .prepare('SELECT * FROM avatar_assets WHERE id = ? AND owner_id = ?')
      .get(id, ownerId) as AvatarRow | undefined;
    return row ? toAvatarAsset(row) : null;
  };

  return {
    listByOwner(ownerId) {
      const rows = db
        .prepare('SELECT * FROM avatar_assets WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC')
        .all(ownerId) as unknown as AvatarRow[];
      return rows.map(toAvatarAsset);
    },

    countByOwner(ownerId) {
      const row = db.prepare('SELECT COUNT(*) AS count FROM avatar_assets WHERE owner_id = ?').get(ownerId) as { count: number };
      return row.count;
    },

    findOwned,

    create(ownerId, input) {
      const id = newId();
      const timestamp = now();
      const seed = input.styleSeed ?? Math.max(1, (timestamp % 99_991) + 1);
      db.prepare(
        `INSERT INTO avatar_assets (
          id, owner_id, agent_id, name, mode, photo_count, primary_photo_data_url,
          palette_json, style_seed, consent_attested, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?)`,
      ).run(
        id,
        ownerId,
        input.agentId ?? null,
        input.name,
        input.mode,
        input.photoCount,
        input.primaryPhotoDataUrl,
        JSON.stringify(input.palette),
        seed,
        input.consentAttested ? 1 : 0,
        timestamp,
        timestamp,
      );
      const created = findOwned(ownerId, id);
      if (!created) throw new Error('Avatar asset was not saved.');
      return created;
    },

    remove(ownerId, id) {
      const result = db.prepare('DELETE FROM avatar_assets WHERE id = ? AND owner_id = ?').run(id, ownerId);
      return Number(result.changes) > 0;
    },
  };
}
