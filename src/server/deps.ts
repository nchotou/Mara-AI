import type { MiddlewareHandler } from 'hono';
import type { Brain } from './brain/types.ts';
import { clientAddress, fail } from './http.ts';
import type { AppContext, AppEnv } from './http.ts';
import type { Logger } from './logger.ts';
import type { RateDecision, RateLimiter } from './rateLimit.ts';
import type { ConversationRepo } from './repo.ts';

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
  brain: Brain;
  logger: Logger;
  sessionMinutes: number;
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
