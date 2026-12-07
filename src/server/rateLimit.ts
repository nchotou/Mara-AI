export interface RateDecision {
  allowed: boolean;
  /** Milliseconds until the caller may try again; 0 when allowed. */
  retryAfterMs: number;
}

export interface RateLimiter {
  take(key: string): RateDecision;
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  now?: () => number;
}

interface WindowCount {
  startedAt: number;
  count: number;
}

/** Entries are pruned once the table grows past this many keys. */
const PRUNE_AT = 5000;

/** Fixed-window limiter held in memory; enough for a single-process server. */
export function createRateLimiter({ limit, windowMs, now = Date.now }: RateLimiterOptions): RateLimiter {
  const windows = new Map<string, WindowCount>();

  const prune = (time: number): void => {
    for (const [key, window] of windows) {
      if (time - window.startedAt >= windowMs) windows.delete(key);
    }
  };

  return {
    take(key) {
      const time = now();
      if (windows.size > PRUNE_AT) prune(time);
      const current = windows.get(key);
      if (!current || time - current.startedAt >= windowMs) {
        windows.set(key, { startedAt: time, count: 1 });
        return { allowed: true, retryAfterMs: 0 };
      }
      if (current.count >= limit) {
        return { allowed: false, retryAfterMs: current.startedAt + windowMs - time };
      }
      windows.set(key, { startedAt: current.startedAt, count: current.count + 1 });
      return { allowed: true, retryAfterMs: 0 };
    },
  };
}
