import type { MiddlewareHandler } from 'hono';
import type { AgentRepo } from './agentsRepo.ts';
import type { AuthRepo } from './auth/authRepo.ts';
import type { AvatarSidecarClient } from './avatars/sidecarClient.ts';
import type { AvatarRepo } from './avatarsRepo.ts';
import type { BillingRepo } from './billing/billingRepo.ts';
import type { Brain } from './brain/types.ts';
import type { TradingRepo } from './trading/tradingRepo.ts';
import type { ChannelGateway } from './channels/channelGateway.ts';
import type { ChannelRepo } from './channels/channelsRepo.ts';
import { clientAddress, fail } from './http.ts';
import type { AppContext, AppEnv } from './http.ts';
import type { Logger } from './logger.ts';
import type { MemoryRepo } from './memoryRepo.ts';
import type { Orchestrator } from './orchestrator/orchestrator.ts';
import type { PacksRepo } from './packs/packsRepo.ts';
import type { RateDecision, RateLimiter } from './rateLimit.ts';
import type { ConversationRepo } from './repo.ts';
import type { SkillRepo } from './skillsRepo.ts';
import type { ToolSystem } from './tools/executor.ts';
import type { VoiceEngine } from './voice/voiceEngine.ts';
import type { VoiceRepo } from './voice/voiceRepo.ts';

export interface AppLimiters {
  /** Every API request. */
  general: RateLimiter;
  /** Starting conversations. */
  create: RateLimiter;
  /** Turns, each of which may call the model. */
  turns: RateLimiter;
  /** Accepted turns from every caller together: a ceiling on what the model can be asked. */
  allTurns: RateLimiter;
}

export interface AppDeps {
  repo: ConversationRepo;
  agents?: AgentRepo;
  memories?: MemoryRepo;
  skills?: SkillRepo;
  tools?: ToolSystem;
  avatars?: AvatarRepo;
  avatarSidecar?: AvatarSidecarClient;
  voiceProfiles?: VoiceRepo;
  voiceEngine?: VoiceEngine;
  channels?: ChannelRepo;
  channelGateway?: ChannelGateway;
  packs?: PacksRepo;
  orchestrator?: Orchestrator;
  auth?: AuthRepo;
  billing?: BillingRepo;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  brain: Brain;
  logger: Logger;
  sessionMinutes: number;
  /** Paper-trading portfolios and order log. */
  trading: TradingRepo;
  /** Where a local runtime listens, so the console can list its installed models. */
  localBaseUrl?: string;
  /** Size of the shared hourly budget behind `limiters.allTurns`. */
  turnsPerHour?: number;
  limiters?: Partial<AppLimiters>;
  newOwnerId?: () => string;
}

/** Answers 429 and says how long to wait. */
export function tooMany(c: AppContext, decision: RateDecision, code: 'rate_limited' | 'over_budget'): Response {
  c.header('Retry-After', String(Math.ceil(decision.retryAfterMs / 1000)));
  return fail(c, 429, code);
}

/** Counts by socket address, which a caller cannot reset the way they can a cookie. */
export function rateLimited(limiter: RateLimiter): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const decision = limiter.take(clientAddress(c));
    return decision.allowed ? next() : tooMany(c, decision, 'rate_limited');
  };
}
