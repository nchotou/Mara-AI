import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { BillingSubscription, PlanTier, UsageMetric, UsageSummary } from '../../shared/types.ts';
import { getPlanDefinition, UNIT_COSTS_USD } from './catalog.ts';

interface SubscriptionRow {
  owner_id: string;
  plan_tier: PlanTier;
  status: 'active' | 'past_due' | 'canceled';
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  monthly_turn_quota: number;
  monthly_tool_quota: number;
  monthly_orchestration_quota: number;
  updated_at: number;
}

interface UsageAggregateRow {
  metric: UsageMetric;
  total_qty: number | null;
  total_cost: number | null;
}

function toSubscription(row: SubscriptionRow): BillingSubscription {
  return {
    planTier: row.plan_tier,
    status: row.status,
    stripeCustomerId: row.stripe_customer_id,
    stripeSubscriptionId: row.stripe_subscription_id,
    monthlyTurnQuota: row.monthly_turn_quota,
    monthlyToolQuota: row.monthly_tool_quota,
    monthlyOrchestrationQuota: row.monthly_orchestration_quota,
    updatedAt: row.updated_at,
  };
}

function currentMonthStartUtc(nowMs: number): number {
  const date = new Date(nowMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0);
}

export type QuotaMetric = 'llm_turns' | 'tool_runs' | 'orchestration_runs';

export interface SetPlanMeta {
  status?: 'active' | 'past_due' | 'canceled';
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  customTurnQuota?: number;
}

export interface BillingRepo {
  getSubscription(ownerId: string): BillingSubscription;
  setPlan(ownerId: string, planTier: PlanTier, meta?: SetPlanMeta): BillingSubscription;
  recordUsage(ownerId: string, metric: UsageMetric, quantity: number, meta?: Record<string, unknown>): void;
  getUsageSummary(ownerId: string, periodStart?: number): UsageSummary;
  checkQuota(ownerId: string, metric: QuotaMetric): { allowed: boolean; used: number; limit: number };
  recordStripeEventIfNew(eventId: string, eventType: string): boolean;
  pingDb(): boolean;
}

export interface CreateBillingRepoOptions {
  now?: () => number;
  newId?: () => string;
}

export function createBillingRepo(db: DatabaseSync, options: CreateBillingRepoOptions = {}): BillingRepo {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const findSubStmt = db.prepare(
    `SELECT owner_id, plan_tier, status, stripe_customer_id, stripe_subscription_id,
            monthly_turn_quota, monthly_tool_quota, monthly_orchestration_quota, updated_at
       FROM subscriptions WHERE owner_id = ?`,
  );
  const upsertSubStmt = db.prepare(
    `INSERT INTO subscriptions (
       owner_id, plan_tier, status, stripe_customer_id, stripe_subscription_id,
       monthly_turn_quota, monthly_tool_quota, monthly_orchestration_quota, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (owner_id) DO UPDATE SET
       plan_tier = excluded.plan_tier,
       status = excluded.status,
       stripe_customer_id = excluded.stripe_customer_id,
       stripe_subscription_id = excluded.stripe_subscription_id,
       monthly_turn_quota = excluded.monthly_turn_quota,
       monthly_tool_quota = excluded.monthly_tool_quota,
       monthly_orchestration_quota = excluded.monthly_orchestration_quota,
       updated_at = excluded.updated_at`,
  );
  const insertUsageStmt = db.prepare(
    `INSERT INTO usage_events (id, owner_id, metric, quantity, unit_cost_usd, meta_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const sumUsageStmt = db.prepare(
    `SELECT metric, SUM(quantity) AS total_qty, SUM(quantity * unit_cost_usd) AS total_cost
       FROM usage_events
      WHERE owner_id = ? AND created_at >= ?
      GROUP BY metric`,
  );
  const insertStripeEventStmt = db.prepare(
    'INSERT OR IGNORE INTO stripe_webhook_events (event_id, event_type, processed_at) VALUES (?, ?, ?)',
  );
  const pingStmt = db.prepare('SELECT 1 AS ok');

  const getSubscription = (ownerId: string): BillingSubscription => {
    const row = findSubStmt.get(ownerId) as SubscriptionRow | undefined;
    if (row) return toSubscription(row);
    const base = getPlanDefinition('free_local');
    return {
      planTier: 'free_local',
      status: 'active',
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      monthlyTurnQuota: base.monthlyTurnQuota,
      monthlyToolQuota: base.monthlyToolQuota,
      monthlyOrchestrationQuota: base.monthlyOrchestrationQuota,
      updatedAt: now(),
    };
  };

  const getUsageSummary = (ownerId: string, periodStart?: number): UsageSummary => {
    const start = periodStart ?? currentMonthStartUtc(now());
    const rows = sumUsageStmt.all(ownerId, start) as unknown as UsageAggregateRow[];
    const totals: Record<UsageMetric, number> = {
      llm_turns: 0,
      voice_seconds: 0,
      avatar_gpu_seconds: 0,
      tool_runs: 0,
      orchestration_runs: 0,
    };
    let estimatedCostUsd = 0;
    for (const row of rows) {
      totals[row.metric] = Number(row.total_qty ?? 0);
      estimatedCostUsd += Number(row.total_cost ?? 0);
    }
    return {
      periodStart: start,
      totals,
      estimatedCostUsd: Math.round(estimatedCostUsd * 10_000) / 10_000,
    };
  };

  return {
    getSubscription,

    setPlan(ownerId, planTier, meta = {}) {
      const existing = findSubStmt.get(ownerId) as SubscriptionRow | undefined;
      const plan = getPlanDefinition(planTier);
      const updatedAt = now();
      const status = meta.status ?? 'active';
      const customerId = meta.stripeCustomerId !== undefined ? meta.stripeCustomerId : (existing?.stripe_customer_id ?? null);
      const subId =
        meta.stripeSubscriptionId !== undefined ? meta.stripeSubscriptionId : (existing?.stripe_subscription_id ?? null);
      const turnQuota = meta.customTurnQuota ?? plan.monthlyTurnQuota;
      upsertSubStmt.run(
        ownerId,
        planTier,
        status,
        customerId,
        subId,
        turnQuota,
        plan.monthlyToolQuota,
        plan.monthlyOrchestrationQuota,
        updatedAt,
      );
      return getSubscription(ownerId);
    },

    recordUsage(ownerId, metric, quantity, meta) {
      if (!Number.isFinite(quantity) || quantity <= 0) return;
      const unitCost = UNIT_COSTS_USD[metric] ?? 0;
      insertUsageStmt.run(newId(), ownerId, metric, quantity, unitCost, JSON.stringify(meta ?? {}), now());
    },

    getUsageSummary,

    checkQuota(ownerId, metric) {
      const sub = getSubscription(ownerId);
      const summary = getUsageSummary(ownerId);
      const used = summary.totals[metric];
      const limit =
        metric === 'llm_turns'
          ? sub.monthlyTurnQuota
          : metric === 'tool_runs'
            ? sub.monthlyToolQuota
            : sub.monthlyOrchestrationQuota;
      return {
        allowed: used < limit,
        used,
        limit,
      };
    },

    recordStripeEventIfNew(eventId, eventType) {
      const result = insertStripeEventStmt.run(eventId, eventType, now());
      return result.changes === 1;
    },

    pingDb() {
      try {
        const row = pingStmt.get() as { ok: number } | undefined;
        return row?.ok === 1;
      } catch {
        return false;
      }
    },
  };
}
