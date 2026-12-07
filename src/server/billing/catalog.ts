import type { PlanCatalogEntry, PlanTier, UsageMetric } from '../../shared/types.ts';

export const PLAN_CATALOG: readonly PlanCatalogEntry[] = [
  {
    tier: 'free_local',
    name: 'Free Local',
    monthlyPriceUsd: 0,
    monthlyTurnQuota: 500,
    monthlyToolQuota: 250,
    monthlyOrchestrationQuota: 40,
    highlights: [
      'Full local execution & browser worker',
      '2 custom photo avatars & voice cloning profiles',
      '500 metered agent turns per month',
    ],
  },
  {
    tier: 'pro',
    name: 'Pro Creator',
    monthlyPriceUsd: 29,
    monthlyTurnQuota: 5_000,
    monthlyToolQuota: 2_500,
    monthlyOrchestrationQuota: 300,
    highlights: [
      '5,000 monthly agent turns & 2,500 tool runs',
      'Full-duplex Voicebox & PersonaPlex sidecar support',
      'Omnichannel WhatsApp, Slack, Discord & Phone connectors',
    ],
  },
  {
    tier: 'business',
    name: 'Business Ops',
    monthlyPriceUsd: 149,
    monthlyTurnQuota: 25_000,
    monthlyToolQuota: 15_000,
    monthlyOrchestrationQuota: 2_000,
    highlights: [
      'All 4 vertical packs (Marketing, Research, Trading, CRO)',
      'Team RBAC & cryptographic hash-chained audit verification',
      '25,000 turns & 2,000 multi-agent missions / month',
    ],
  },
  {
    tier: 'enterprise',
    name: 'Enterprise Sovereign',
    monthlyPriceUsd: 499,
    monthlyTurnQuota: 250_000,
    monthlyToolQuota: 150_000,
    monthlyOrchestrationQuota: 20_000,
    highlights: [
      'PostgreSQL + pgvector migration & dedicated GPU clusters',
      'Strict PHI redaction & trading circuit-breaker SLAs',
      '250,000 turns & priority desktop deployment',
    ],
  },
];

export const UNIT_COSTS_USD: Record<UsageMetric, number> = {
  llm_turns: 0.004,
  voice_seconds: 0.0005,
  avatar_gpu_seconds: 0.002,
  tool_runs: 0.001,
  orchestration_runs: 0.025,
};

export function getPlanDefinition(tier: PlanTier): PlanCatalogEntry {
  return PLAN_CATALOG.find((plan) => plan.tier === tier) ?? PLAN_CATALOG[0]!;
}
