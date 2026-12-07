import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { ServerStatus } from '../shared/types.ts';
import { conversationRoutes } from './conversations.ts';
import { rateLimited } from './deps.ts';
import type { AppDeps, AppLimiters } from './deps.ts';
import { fail, ok } from './http.ts';
import type { AppEnv } from './http.ts';
import { describeError } from './logger.ts';
import { ownerSession, sameOriginOnly } from './owner.ts';
import { createRateLimiter } from './rateLimit.ts';

/** A turn can carry one camera frame, so the cap sits just above the frame limit. */
const MAX_BODY_BYTES = 600 * 1024;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const DEFAULT_TURNS_PER_HOUR = 600;

function defaultLimiters(turnsPerHour: number): AppLimiters {
  return {
    general: createRateLimiter({ limit: 300, windowMs: MINUTE_MS }),
    create: createRateLimiter({ limit: 30, windowMs: HOUR_MS }),
    turns: createRateLimiter({ limit: 40, windowMs: MINUTE_MS }),
    allTurns: createRateLimiter({ limit: turnsPerHour, windowMs: HOUR_MS }),
  };
}

const apiHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'same-origin');
  return next();
};

/** The JSON and event-stream API, mounted at /api. */
export function createApp(deps: AppDeps): Hono<AppEnv> {
  const limiters: AppLimiters = { ...defaultLimiters(deps.turnsPerHour ?? DEFAULT_TURNS_PER_HOUR), ...deps.limiters };
  const app = new Hono<AppEnv>().basePath('/api');

  app.use('*', apiHeaders);
  app.use('*', rateLimited(limiters.general));
  app.use('*', sameOriginOnly());
  app.use('*', bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => fail(c, 413, 'too_large') }));
  app.use('*', ownerSession(deps.newOwnerId));

  app.get('/ping', (c) => ok(c, { pong: true }));
  app.get('/status', (c) => {
    const status: ServerStatus = { brain: deps.brain.status(), sessionMinutes: deps.sessionMinutes };
    return ok(c, status);
  });
  app.route('/conversations', conversationRoutes(deps, limiters));

  app.notFound((c) => fail(c, 404, 'not_found'));
  app.onError((error, c) => {
    // The detail stays in the log; callers only learn that something broke.
    deps.logger.error('Unhandled API error', { path: c.req.path, error: describeError(error) });
    return fail(c, 500, 'server_error');
  });
  return app;
}
