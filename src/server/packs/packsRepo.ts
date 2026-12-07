import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  DepartmentPackSummary,
  OrchestrationRun,
  OrchestrationStep,
  PackConfig,
  VerticalPackId,
} from '../../shared/types.ts';
import type { RepoOptions } from '../repo.ts';
import { getVerticalPack, VERTICAL_PACKS } from './catalog.ts';

interface InstalledPackRow {
  owner_id: string;
  pack_id: string;
  agent_ids_json: string;
  config_json: string;
  installed_at: number;
  updated_at: number;
}

interface RunRow {
  id: string;
  owner_id: string;
  pack_id: string | null;
  goal: string;
  status: string;
  steps_json: string;
  phi_redaction_count: number;
  risk_check_note: string | null;
  requires_human_signoff: number;
  promoted_skill_id: string | null;
  created_at: number;
  completed_at: number | null;
}

export interface InstalledPackRecord {
  packId: VerticalPackId;
  agentIds: string[];
  config: PackConfig;
  installedAt: number;
  updatedAt: number;
}

export interface NewOrchestrationRun {
  packId: VerticalPackId | null;
  goal: string;
  status: OrchestrationRun['status'];
  steps: OrchestrationStep[];
  phiRedactionCount: number;
  riskCheckNote: string | null;
  requiresHumanSignOff: boolean;
  completedAt: number | null;
}

export interface PacksRepo {
  listPacksForOwner(ownerId: string): DepartmentPackSummary[];
  getInstalledPack(ownerId: string, packId: VerticalPackId): InstalledPackRecord | null;
  saveInstalledPack(ownerId: string, packId: VerticalPackId, agentIds: string[], config: PackConfig): void;
  updatePackConfig(ownerId: string, packId: VerticalPackId, patch: PackConfig): DepartmentPackSummary | null;
  removeInstalledPack(ownerId: string, packId: VerticalPackId): boolean;
  saveRun(ownerId: string, run: NewOrchestrationRun): OrchestrationRun;
  listRuns(ownerId: string): OrchestrationRun[];
  findRunOwned(ownerId: string, id: string): OrchestrationRun | null;
  markSkillPromoted(ownerId: string, runId: string, skillId: string): OrchestrationRun | null;
}

function toInstalledRecord(row: InstalledPackRow): InstalledPackRecord {
  return {
    packId: row.pack_id as VerticalPackId,
    agentIds: JSON.parse(row.agent_ids_json) as string[],
    config: JSON.parse(row.config_json) as PackConfig,
    installedAt: row.installed_at,
    updatedAt: row.updated_at,
  };
}

function toRun(row: RunRow): OrchestrationRun {
  return {
    id: row.id,
    packId: (row.pack_id as VerticalPackId | null) ?? null,
    goal: row.goal,
    status: row.status as OrchestrationRun['status'],
    steps: JSON.parse(row.steps_json) as OrchestrationStep[],
    phiRedactionCount: row.phi_redaction_count,
    riskCheckNote: row.risk_check_note,
    requiresHumanSignOff: row.requires_human_signoff === 1,
    promotedSkillId: row.promoted_skill_id,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

export function createPacksRepo(db: DatabaseSync, options: RepoOptions = {}): PacksRepo {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const getInstalledPack = (ownerId: string, packId: VerticalPackId): InstalledPackRecord | null => {
    const row = db
      .prepare('SELECT * FROM installed_packs WHERE owner_id = ? AND pack_id = ?')
      .get(ownerId, packId) as InstalledPackRow | undefined;
    return row ? toInstalledRecord(row) : null;
  };

  const listPacksForOwner = (ownerId: string): DepartmentPackSummary[] => {
    const rows = db
      .prepare('SELECT * FROM installed_packs WHERE owner_id = ?')
      .all(ownerId) as unknown as InstalledPackRow[];
    const byId = new Map(rows.map((row) => [row.pack_id, toInstalledRecord(row)]));
    return VERTICAL_PACKS.map((def) => {
      const installed = byId.get(def.id);
      return {
        id: def.id,
        name: def.name,
        category: def.category,
        tagline: def.tagline,
        description: def.description,
        pricingTier: def.pricingTier,
        guardrails: def.guardrails,
        specialistRoles: def.agents.map((a) => `${a.name} (${a.role})`),
        installed: Boolean(installed),
        installedAgentIds: installed?.agentIds ?? [],
        config: installed?.config ?? def.defaultConfig,
      };
    });
  };

  const findRunOwned = (ownerId: string, id: string): OrchestrationRun | null => {
    const row = db
      .prepare('SELECT * FROM orchestration_runs WHERE id = ? AND owner_id = ?')
      .get(id, ownerId) as RunRow | undefined;
    return row ? toRun(row) : null;
  };

  return {
    listPacksForOwner,
    getInstalledPack,

    saveInstalledPack(ownerId, packId, agentIds, config) {
      const ts = now();
      db.prepare(
        `INSERT INTO installed_packs (owner_id, pack_id, agent_ids_json, config_json, installed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (owner_id, pack_id) DO UPDATE SET
           agent_ids_json = excluded.agent_ids_json,
           config_json = excluded.config_json,
           updated_at = excluded.updated_at`,
      ).run(ownerId, packId, JSON.stringify(agentIds), JSON.stringify(config), ts, ts);
    },

    updatePackConfig(ownerId, packId, patch) {
      const def = getVerticalPack(packId);
      const existing = getInstalledPack(ownerId, packId);
      if (!def || !existing) return null;
      const merged: PackConfig = { ...existing.config, ...patch };
      db.prepare('UPDATE installed_packs SET config_json = ?, updated_at = ? WHERE owner_id = ? AND pack_id = ?').run(
        JSON.stringify(merged),
        now(),
        ownerId,
        packId,
      );
      return listPacksForOwner(ownerId).find((item) => item.id === packId) ?? null;
    },

    removeInstalledPack(ownerId, packId) {
      const result = db.prepare('DELETE FROM installed_packs WHERE owner_id = ? AND pack_id = ?').run(ownerId, packId);
      return Number(result.changes) > 0;
    },

    saveRun(ownerId, run) {
      const id = newId();
      const createdAt = now();
      db.prepare(
        `INSERT INTO orchestration_runs (
          id, owner_id, pack_id, goal, status, steps_json,
          phi_redaction_count, risk_check_note, requires_human_signoff,
          promoted_skill_id, created_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      ).run(
        id,
        ownerId,
        run.packId,
        run.goal,
        run.status,
        JSON.stringify(run.steps),
        run.phiRedactionCount,
        run.riskCheckNote,
        run.requiresHumanSignOff ? 1 : 0,
        createdAt,
        run.completedAt,
      );
      const created = findRunOwned(ownerId, id);
      if (!created) throw new Error('Orchestration run was not saved.');
      return created;
    },

    listRuns(ownerId) {
      const rows = db
        .prepare('SELECT * FROM orchestration_runs WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 50')
        .all(ownerId) as unknown as RunRow[];
      return rows.map(toRun);
    },

    findRunOwned,

    markSkillPromoted(ownerId, runId, skillId) {
      db.prepare('UPDATE orchestration_runs SET promoted_skill_id = ? WHERE id = ? AND owner_id = ?').run(
        skillId,
        runId,
        ownerId,
      );
      return findRunOwned(ownerId, runId);
    },
  };
}
