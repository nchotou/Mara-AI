import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ChannelBinding, ChannelPlatform, CreatedChannelBinding } from '../../shared/types.ts';
import type { RepoOptions } from '../repo.ts';

export const MAX_CHANNELS_PER_OWNER = 30;

export interface ChannelRecord extends ChannelBinding {
  ownerId: string;
  secretHash: string;
}

export interface NewChannelInput {
  platform: ChannelPlatform;
  label: string;
  externalHandle: string;
  agentId: string;
  allowRemoteTools?: boolean;
  enabled?: boolean;
}

export interface UpdateChannelInput {
  label?: string;
  agentId?: string;
  allowRemoteTools?: boolean;
  enabled?: boolean;
}

export interface ChannelRepo {
  listByOwner(ownerId: string): ChannelBinding[];
  countByOwner(ownerId: string): number;
  findOwned(ownerId: string, id: string): ChannelBinding | null;
  findByIdWithAuth(id: string): ChannelRecord | null;
  verifySecret(record: ChannelRecord, secret: string): boolean;
  create(ownerId: string, input: NewChannelInput): CreatedChannelBinding;
  update(ownerId: string, id: string, patch: UpdateChannelInput): ChannelBinding | null;
  setLastConversation(id: string, conversationId: string): void;
  remove(ownerId: string, id: string): boolean;
}

interface ChannelRow {
  id: string;
  owner_id: string;
  platform: string;
  label: string;
  external_handle: string;
  agent_id: string;
  allow_remote_tools: number;
  enabled: number;
  secret_hash: string;
  last_conversation_id: string | null;
  created_at: number;
  updated_at: number;
}

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

function toRecord(row: ChannelRow): ChannelRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    platform: row.platform as ChannelPlatform,
    label: row.label,
    externalHandle: row.external_handle,
    agentId: row.agent_id,
    allowRemoteTools: row.allow_remote_tools === 1,
    enabled: row.enabled === 1,
    lastConversationId: row.last_conversation_id,
    webhookPath: `/api/channels/webhook/${row.id}`,
    secretHash: row.secret_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPublic(record: ChannelRecord): ChannelBinding {
  const { ownerId: _ownerId, secretHash: _secretHash, ...publicFields } = record;
  return publicFields;
}

export function createChannelRepo(db: DatabaseSync, options: RepoOptions = {}): ChannelRepo {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const findByIdWithAuth = (id: string): ChannelRecord | null => {
    const row = db.prepare('SELECT * FROM channel_bindings WHERE id = ?').get(id) as ChannelRow | undefined;
    return row ? toRecord(row) : null;
  };

  const findOwned = (ownerId: string, id: string): ChannelBinding | null => {
    const row = db
      .prepare('SELECT * FROM channel_bindings WHERE id = ? AND owner_id = ?')
      .get(id, ownerId) as ChannelRow | undefined;
    return row ? toPublic(toRecord(row)) : null;
  };

  return {
    listByOwner(ownerId) {
      const rows = db
        .prepare('SELECT * FROM channel_bindings WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC')
        .all(ownerId) as unknown as ChannelRow[];
      return rows.map((row) => toPublic(toRecord(row)));
    },

    countByOwner(ownerId) {
      const row = db.prepare('SELECT COUNT(*) AS count FROM channel_bindings WHERE owner_id = ?').get(ownerId) as { count: number };
      return row.count;
    },

    findOwned,
    findByIdWithAuth,

    verifySecret(record, secret) {
      if (!secret) return false;
      const candidate = Buffer.from(hashSecret(secret), 'hex');
      const expected = Buffer.from(record.secretHash, 'hex');
      if (candidate.length !== expected.length) return false;
      return timingSafeEqual(candidate, expected);
    },

    create(ownerId, input) {
      const id = newId();
      const timestamp = now();
      const webhookSecret = randomBytes(24).toString('hex');
      const secretHash = hashSecret(webhookSecret);
      db.prepare(
        `INSERT INTO channel_bindings (
          id, owner_id, platform, label, external_handle, agent_id,
          allow_remote_tools, enabled, secret_hash, last_conversation_id,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      ).run(
        id,
        ownerId,
        input.platform,
        input.label,
        input.externalHandle,
        input.agentId,
        input.allowRemoteTools === false ? 0 : 1,
        input.enabled === false ? 0 : 1,
        secretHash,
        timestamp,
        timestamp,
      );
      const created = findOwned(ownerId, id);
      if (!created) throw new Error('Channel binding was not saved.');
      return { ...created, webhookSecret };
    },

    update(ownerId, id, patch) {
      const existing = findByIdWithAuth(id);
      if (!existing || existing.ownerId !== ownerId) return null;
      const updatedAt = now();
      db.prepare(
        `UPDATE channel_bindings SET
          label = ?, agent_id = ?, allow_remote_tools = ?, enabled = ?, updated_at = ?
        WHERE id = ? AND owner_id = ?`,
      ).run(
        patch.label ?? existing.label,
        patch.agentId ?? existing.agentId,
        (patch.allowRemoteTools ?? existing.allowRemoteTools) ? 1 : 0,
        (patch.enabled ?? existing.enabled) ? 1 : 0,
        updatedAt,
        id,
        ownerId,
      );
      return findOwned(ownerId, id);
    },

    setLastConversation(id, conversationId) {
      db.prepare('UPDATE channel_bindings SET last_conversation_id = ?, updated_at = ? WHERE id = ?').run(
        conversationId,
        now(),
        id,
      );
    },

    remove(ownerId, id) {
      const result = db.prepare('DELETE FROM channel_bindings WHERE id = ? AND owner_id = ?').run(id, ownerId);
      return Number(result.changes) > 0;
    },
  };
}
