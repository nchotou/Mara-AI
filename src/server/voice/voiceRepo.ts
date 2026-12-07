import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { VoiceEngineProvider, VoiceProfile } from '../../shared/types.ts';
import type { RepoOptions } from '../repo.ts';

export const MAX_VOICE_PROFILES_PER_OWNER = 30;

export interface NewVoiceProfileInput {
  agentId?: string | null;
  name: string;
  provider?: VoiceEngineProvider;
  voiceName: string;
  referenceAudioDataUrl?: string | null;
  cloningConsent?: boolean;
  pitch?: number;
  rate?: number;
  domainVocabulary?: string[];
}

export interface VoiceRepo {
  listByOwner(ownerId: string): VoiceProfile[];
  countByOwner(ownerId: string): number;
  findOwned(ownerId: string, id: string): VoiceProfile | null;
  create(ownerId: string, input: NewVoiceProfileInput): VoiceProfile;
  remove(ownerId: string, id: string): boolean;
}

interface VoiceRow {
  id: string;
  owner_id: string;
  agent_id: string | null;
  name: string;
  provider: string;
  voice_name: string;
  reference_audio_data_url: string | null;
  cloning_consent: number;
  pitch: number;
  rate: number;
  domain_vocab_json: string;
  created_at: number;
  updated_at: number;
}

function toVoiceProfile(row: VoiceRow): VoiceProfile {
  return {
    id: row.id,
    agentId: row.agent_id,
    name: row.name,
    provider: row.provider as VoiceEngineProvider,
    voiceName: row.voice_name,
    referenceAudioDataUrl: row.reference_audio_data_url,
    cloningConsent: row.cloning_consent === 1,
    pitch: row.pitch,
    rate: row.rate,
    domainVocabulary: JSON.parse(row.domain_vocab_json) as string[],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createVoiceRepo(db: DatabaseSync, options: RepoOptions = {}): VoiceRepo {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const findOwned = (ownerId: string, id: string): VoiceProfile | null => {
    const row = db
      .prepare('SELECT * FROM voice_profiles WHERE id = ? AND owner_id = ?')
      .get(id, ownerId) as VoiceRow | undefined;
    return row ? toVoiceProfile(row) : null;
  };

  return {
    listByOwner(ownerId) {
      const rows = db
        .prepare('SELECT * FROM voice_profiles WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC')
        .all(ownerId) as unknown as VoiceRow[];
      return rows.map(toVoiceProfile);
    },

    countByOwner(ownerId) {
      const row = db.prepare('SELECT COUNT(*) AS count FROM voice_profiles WHERE owner_id = ?').get(ownerId) as { count: number };
      return row.count;
    },

    findOwned,

    create(ownerId, input) {
      const id = newId();
      const timestamp = now();
      db.prepare(
        `INSERT INTO voice_profiles (
          id, owner_id, agent_id, name, provider, voice_name,
          reference_audio_data_url, cloning_consent, pitch, rate, domain_vocab_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        ownerId,
        input.agentId ?? null,
        input.name,
        input.provider ?? 'browser',
        input.voiceName,
        input.referenceAudioDataUrl ?? null,
        input.cloningConsent ? 1 : 0,
        input.pitch ?? 1,
        input.rate ?? 1,
        JSON.stringify(input.domainVocabulary ?? []),
        timestamp,
        timestamp,
      );
      const created = findOwned(ownerId, id);
      if (!created) throw new Error('Voice profile was not saved.');
      return created;
    },

    remove(ownerId, id) {
      const result = db.prepare('DELETE FROM voice_profiles WHERE id = ? AND owner_id = ?').run(id, ownerId);
      return Number(result.changes) > 0;
    },
  };
}
