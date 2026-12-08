import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { ServerStatus } from '../shared/types.ts';
import { agentRoutes } from './agentsRoutes.ts';
import { authRoutes } from './authRoutes.ts';
import { avatarRoutes } from './avatarsRoutes.ts';
import { billingRoutes } from './billingRoutes.ts';
import { brainRoutes } from './brainRoutes.ts';
import { getVerticalPack } from './packs/catalog.ts';
import { tradingRoutes } from './tradingRoutes.ts';
import { channelRoutes } from './channelsRoutes.ts';
import { conversationRoutes } from './conversations.ts';
import { rateLimited } from './deps.ts';
import type { AppDeps, AppLimiters } from './deps.ts';
import { fail, ok } from './http.ts';
import type { AppEnv } from './http.ts';
import { describeError } from './logger.ts';
import { memoryRoutes } from './memoryRoutes.ts';
import { ownerSession, sameOriginOnly } from './owner.ts';
import { packRoutes } from './packsRoutes.ts';
import { createRateLimiter } from './rateLimit.ts';
import { skillRoutes } from './skillsRoutes.ts';
import { toolRoutes } from './toolsRoutes.ts';
import { voiceRoutes } from './voiceRoutes.ts';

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
  if (deps.localBaseUrl) app.route('/brain', brainRoutes(deps.localBaseUrl));
  app.route('/trading', tradingRoutes(deps.trading, getVerticalPack('trading-ops')?.defaultConfig ?? {}));
  if (deps.agents) app.route('/agents', agentRoutes(deps.agents));
  if (deps.memories) app.route('/memories', memoryRoutes(deps.memories));
  if (deps.skills) app.route('/skills', skillRoutes(deps.skills));
  if (deps.tools) app.route('/tools', toolRoutes(deps.tools, deps.agents));
  if (deps.avatars) app.route('/avatars', avatarRoutes(deps.avatars, deps.avatarSidecar, deps.agents));
  if (deps.voiceProfiles && deps.voiceEngine) app.route('/voice', voiceRoutes(deps.voiceProfiles, deps.voiceEngine));
  if (deps.channels && deps.channelGateway) {
    app.route('/channels', channelRoutes({ channels: deps.channels, gateway: deps.channelGateway, agents: deps.agents }));
  }
  if (deps.packs && deps.orchestrator) {
    app.route('/packs', packRoutes(deps.packs, deps.orchestrator));
  }
  if (deps.auth) app.route('/auth', authRoutes(deps.auth));
  if (deps.billing) {
    app.route(
      '/billing',
      billingRoutes({
        billing: deps.billing,
        stripeSecretKey: deps.stripeSecretKey,
        stripeWebhookSecret: deps.stripeWebhookSecret,
        brain: deps.brain,
        tools: deps.tools,
        avatarSidecar: deps.avatarSidecar,
        voiceEngine: deps.voiceEngine,
      }),
    );
  }

  app.notFound((c) => fail(c, 404, 'not_found'));
  app.onError((error, c) => {
    // The detail stays in the log; callers only learn that something broke.
    deps.logger.error('Unhandled API error', { path: c.req.path, error: describeError(error) });
    return fail(c, 500, 'server_error');
  });
  return app;
}
