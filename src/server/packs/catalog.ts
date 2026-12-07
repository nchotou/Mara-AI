import { builtInAgents } from '../../shared/personas.ts';
import type { AgentLook, AgentVoice, AutonomyTier, PackConfig, VerticalPackId } from '../../shared/types.ts';

export interface PackAgentTemplate {
  name: string;
  role: string;
  tagline: string;
  description: string;
  greeting: string;
  manner: string;
  maxAutonomyTier: AutonomyTier;
  look: AgentLook;
  voice: AgentVoice;
}

export interface PackSkillTemplate {
  name: string;
  triggerPhrase: string;
  instructions: string;
  requiredTier: AutonomyTier;
}

export interface VerticalPackDefinition {
  id: VerticalPackId;
  name: string;
  category: string;
  tagline: string;
  description: string;
  pricingTier: 'starter' | 'pro' | 'business' | 'enterprise';
  guardrails: string[];
  defaultConfig: PackConfig;
  agents: PackAgentTemplate[];
  starterSkill: PackSkillTemplate;
}

const BASE_LOOK_A = builtInAgents()[0]!.look;
const BASE_LOOK_B = builtInAgents()[1]!.look;
const BASE_VOICE_A = builtInAgents()[0]!.voice;
const BASE_VOICE_B = builtInAgents()[1]!.voice;

export const VERTICAL_PACKS: readonly VerticalPackDefinition[] = [
  {
    id: 'marketing-video',
    name: 'Marketing & Social Video Studio',
    category: 'Growth & Media',
    tagline: 'Research hooks, script avatar videos, and stage multi-platform campaigns',
    description:
      'Pairs a Creative Scriptwriter and a Channel Publisher to produce daily short-form social video scripts and campaign schedules with brand-safety review.',
    pricingTier: 'pro',
    guardrails: [
      'Brand-safety review queue before public posting',
      'Tier 2 confirmation required for external publishing',
      'Draft assets stored in isolated workspace',
    ],
    defaultConfig: { requireBrandReview: true },
    agents: [
      {
        name: 'Lyra Script Studio',
        role: 'Social Video Director',
        tagline: 'Scroll-stopping hooks and avatar scripts',
        description: 'Turns rough campaign ideas into timed 30–60s video scripts and shot prompts.',
        greeting: 'Hey! Tell me the product or story and I will script your next video.',
        manner: 'Sharp, visual, audience-obsessed, and concise.',
        maxAutonomyTier: 1,
        look: BASE_LOOK_A,
        voice: BASE_VOICE_A,
      },
      {
        name: 'Devon Distribution',
        role: 'Social Publishing Lead',
        tagline: 'Cross-platform scheduling & brand safety',
        description: 'Packages captions, hashtags, and queued publish actions for YouTube, TikTok, and LinkedIn.',
        greeting: 'Ready to schedule your content batch with brand-safety checks.',
        manner: 'Organized, platform-aware, and careful to confirm before posting externally.',
        maxAutonomyTier: 2,
        look: BASE_LOOK_B,
        voice: BASE_VOICE_B,
      },
    ],
    starterSkill: {
      name: 'Short-Form Video Pack Pipeline',
      triggerPhrase: 'social video campaign',
      instructions: 'Draft a 3-second hook, 3 core value points, a clear call-to-action, and stage publishing as a Tier 2 approval.',
      requiredTier: 2,
    },
  },
  {
    id: 'research-analyst',
    name: 'Autonomous Research Analyst',
    category: 'Intelligence & R&D',
    tagline: 'Multi-source literature synthesis and citation-verified decision briefs',
    description:
      'Coordinates a Source Investigator and Synthesis Editor to analyze web/paper findings and output structured executive briefs.',
    pricingTier: 'pro',
    guardrails: [
      'SSRF-protected public web reading only',
      'Separates observed facts from inferred hypotheses',
      'Exports structured Markdown briefs to workspace',
    ],
    defaultConfig: {},
    agents: [
      {
        name: 'Dr. Aria Chen',
        role: 'Lead Investigator',
        tagline: 'Primary source triage & evidence extraction',
        description: 'Gathers factual evidence, benchmarks, and causal hypotheses from approved sources.',
        greeting: 'Tell me the research question or market landscape you want mapped.',
        manner: 'Rigorous, empirical, and explicit about uncertainty.',
        maxAutonomyTier: 1,
        look: BASE_LOOK_A,
        voice: BASE_VOICE_A,
      },
      {
        name: 'Julian Brief Editor',
        role: 'Synthesis & QA Editor',
        tagline: 'Executive decision memos',
        description: 'Verifies source grounding and formats crisp recommendations for stakeholders.',
        greeting: 'I will turn raw research findings into a clear executive brief.',
        manner: 'Structured, skeptical of unverified claims, and brief.',
        maxAutonomyTier: 1,
        look: BASE_LOOK_B,
        voice: BASE_VOICE_B,
      },
    ],
    starterSkill: {
      name: 'Evidence-Grounded Research Brief',
      triggerPhrase: 'research brief',
      instructions: 'List verified facts first, cite URLs or paper names directly, flag open gaps, and save a Markdown summary draft.',
      requiredTier: 1,
    },
  },
  {
    id: 'trading-ops',
    name: 'Trading Operations Pack',
    category: 'Quantitative Ops',
    tagline: 'Strategy research, paper-trading execution, and strict risk circuit breakers',
    description:
      'Deploys a Quant Researcher and Risk Officer that default to paper trading, enforce max position/drawdown caps, and lock live orders behind Tier 3 CONFIRM.',
    pricingTier: 'business',
    guardrails: [
      'Paper-Trading Mode enabled by default',
      'Hard max position ($5,000) & daily drawdown (2%) circuit breakers',
      'Mandatory Tier 3 HITL + CONFIRM code for any live brokerage order',
    ],
    defaultConfig: { paperOnly: true, maxPositionUsd: 5000, maxDailyDrawdownPct: 2 },
    agents: [
      {
        name: 'Marcus Quant',
        role: 'Strategy & Backtest Analyst',
        tagline: 'Market structure & signal validation',
        description: 'Evaluates trade theses, risk/reward ratios, and backtest assumptions.',
        greeting: 'Share the ticker or strategy idea—we start in paper-simulation mode by default.',
        manner: 'Quantitative, disciplined, and transparent about downside risk.',
        maxAutonomyTier: 1,
        look: BASE_LOOK_B,
        voice: BASE_VOICE_B,
      },
      {
        name: 'Elena Risk Officer',
        role: 'Risk & Execution Gatekeeper',
        tagline: 'Position sizing & circuit breakers',
        description: 'Checks exposure limits and prepares Tier 3 human-approved order tickets.',
        greeting: 'All risk limits and circuit breakers are armed.',
        manner: 'Conservative, rule-bound, and never bypasses risk limits.',
        maxAutonomyTier: 3,
        look: BASE_LOOK_A,
        voice: BASE_VOICE_A,
      },
    ],
    starterSkill: {
      name: 'Risk-Checked Trade Ticket',
      triggerPhrase: 'trade setup',
      instructions: 'Check position size, stop-loss, and daily drawdown cap first; never submit live orders without Tier 3 CONFIRM.',
      requiredTier: 3,
    },
  },
  {
    id: 'cro-ops',
    name: 'Clinical Research Organization (CRO) Ops',
    category: 'Life Sciences & Regulatory',
    tagline: 'Protocol drafting, trial-site coordination, and HIPAA/ICH-GCP compliance gates',
    description:
      'Assists clinical operations teams with protocol summaries, literature tracking, and site coordination—enforcing pre-LLM PII/PHI redaction and mandatory human sign-off.',
    pricingTier: 'enterprise',
    guardrails: [
      'Mandatory pre-LLM PII/PHI redaction (SSN, MRN, email, phone, DOB)',
      '21 CFR Part 11-aligned hash-chained audit trail',
      'Advisory assistant only — Principal Investigator / QA sign-off required',
    ],
    defaultConfig: { strictPhiRedaction: true },
    agents: [
      {
        name: 'Dr. Nadia Patel',
        role: 'Clinical Protocol Strategist',
        tagline: 'ICH-GCP protocol & literature support',
        description: 'Assists with study design checklists, eligibility criteria drafts, and biomedical synthesis.',
        greeting: 'Welcome to CRO Ops. Patient identifiers are redacted automatically before any model call.',
        manner: 'Precise, regulatory-aware, and strictly advisory.',
        maxAutonomyTier: 1,
        look: BASE_LOOK_A,
        voice: BASE_VOICE_A,
      },
      {
        name: 'Victor QA Compliance',
        role: 'Regulatory & Audit Lead',
        tagline: 'eCRF QA & 21 CFR Part 11 sign-off',
        description: 'Reviews clinical drafts for compliance gaps and stages formal sign-off.',
        greeting: 'I track audit readiness and ensure human QA sign-off on every deliverable.',
        manner: 'Methodical, conservative, and audit-focused.',
        maxAutonomyTier: 3,
        look: BASE_LOOK_B,
        voice: BASE_VOICE_B,
      },
    ],
    starterSkill: {
      name: 'GCP Protocol Review Checklist',
      triggerPhrase: 'clinical protocol',
      instructions: 'Verify all PHI is redacted, summarize primary/secondary endpoints, and flag required Principal Investigator sign-off.',
      requiredTier: 3,
    },
  },
];

export function getVerticalPack(id: string): VerticalPackDefinition | null {
  return VERTICAL_PACKS.find((pack) => pack.id === id) ?? null;
}
