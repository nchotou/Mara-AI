import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { RequestListener, Server } from 'node:http';
import { join, resolve } from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { createAgentRepo } from './agentsRepo.ts';
import { createApp } from './app.ts';
import { createAuthRepo } from './auth/authRepo.ts';
import { createAvatarSidecarClient } from './avatars/sidecarClient.ts';
import { createAvatarRepo } from './avatarsRepo.ts';
import { createBillingRepo } from './billing/billingRepo.ts';
import { createClaudeBrain } from './brain/claude.ts';
import { createBrain } from './brain/index.ts';
import { createChatBrain } from './brain/openaiCompatible.ts';
import { createChannelGateway } from './channels/channelGateway.ts';
import { createChannelRepo } from './channels/channelsRepo.ts';
import { loadConfig } from './config.ts';
import type { ServerConfig } from './config.ts';
import { openDatabase } from './db.ts';
import { createLogger, describeError } from './logger.ts';
import { createMemoryRepo } from './memoryRepo.ts';
import { createOrchestrator } from './orchestrator/orchestrator.ts';
import { createPacksRepo } from './packs/packsRepo.ts';
import { createConversationRepo } from './repo.ts';
import { createSkillRepo } from './skillsRepo.ts';
import { createToolSystem } from './tools/executor.ts';
import { createVoiceEngine } from './voice/voiceEngine.ts';
import { createVoiceRepo } from './voice/voiceRepo.ts';
import { createTradingRepo } from './trading/tradingRepo.ts';

/** Process entry point: wires storage, the brain, the API, and the pages onto one port. */

const API_PATH = /^\/api(\/|\?|$)/;
const HASHED_ASSET = /[\\/]assets[\\/]/;
const DIST_DIR = resolve('dist');
const SHUTDOWN_GRACE_MS = 400;

interface Pages {
  listener: RequestListener;
  close(): Promise<void>;
}

/** Built files plus a fallback to index.html so client-side routes load directly. */
function productionPages(): Pages {
  if (!existsSync(join(DIST_DIR, 'index.html'))) {
    throw new Error('No build found in dist/. Run "npm run build" before "npm start".');
  }
  const cacheControl = (path: string): string =>
    HASHED_ASSET.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache';
  const app = new Hono();
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
      permissionsPolicy: { camera: ['self'], microphone: ['self'] },
    }),
  );
  app.use('*', serveStatic({ root: DIST_DIR, onFound: (path, c) => c.header('Cache-Control', cacheControl(path)) }));
  app.get('*', serveStatic({ root: DIST_DIR, path: 'index.html', onFound: (_path, c) => c.header('Cache-Control', 'no-cache') }));
  return { listener: getRequestListener(app.fetch), close: async () => {} };
}

/** Vite serves and hot-reloads the client from source, sharing this server's port. */
async function developmentPages(server: Server): Promise<Pages> {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({ appType: 'spa', server: { middlewareMode: true, hmr: { server } } });
  const listener: RequestListener = (request, response) => {
    vite.middlewares(request, response, () => {
      response.statusCode = 404;
      response.end('Not found');
    });
  };
  return { listener, close: () => vite.close() };
}

function listen(server: Server, config: ServerConfig): Promise<void> {
  return new Promise((resolveListening, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => {
      server.off('error', reject);
      resolveListening();
    });
  });
}

async function main(): Promise<void> {
  const logger = createLogger();
  const config = loadConfig(process.env, process.argv.slice(2));
  const db = openDatabase(config.dbPath);
  const repo = createConversationRepo(db);
  const agents = createAgentRepo(db);
  const memories = createMemoryRepo(db);
  const skills = createSkillRepo(db);
  const auth = createAuthRepo(db);
  const billing = createBillingRepo(db);
  const tools = createToolSystem({ db, memories, billing });
  const avatars = createAvatarRepo(db);
  const avatarSidecar = createAvatarSidecarClient(process.env.TANDEM_AVATAR_SIDECAR_URL);
  const voiceProfiles = createVoiceRepo(db);
  const trading = createTradingRepo(db);
  const voiceEngine = createVoiceEngine({
    voiceboxUrl: process.env.TANDEM_VOICEBOX_URL,
    personaplexUrl: process.env.TANDEM_PERSONAPLEX_URL,
    openaiApiKey: process.env.OPENAI_API_KEY,
  });
  const channels = createChannelRepo(db);
  const packs = createPacksRepo(db);
  const brain = createBrain({
    mode: config.brainMode,
    settings: { model: config.model, vision: config.vision, reasoningEffort: config.reasoningEffort },
    env: process.env,
    logger,
    // The development server only listens on this machine; a production build may face strangers.
    revealProblems: !config.production,
    createClaude: ({ model, sees }) => createClaudeBrain({ model, sees, logger }),
    createChat: (endpoint) => createChatBrain({ endpoint, logger }),
  });
  const channelGateway = createChannelGateway({ repo, agents, memories, skills, tools, channels, brain, logger });
  const orchestrator = createOrchestrator({ packs, agents, skills, tools, billing, brain, logger });
  const app = createApp({
    repo,
    agents,
    memories,
    skills,
    tools,
    avatars,
    avatarSidecar,
    voiceProfiles,
    trading,
    localBaseUrl: config.localBaseUrl,
    voiceEngine,
    channels,
    channelGateway,
    packs,
    orchestrator,
    auth,
    billing,
    stripeSecretKey: process.env.STRIPE_SECRET_KEY,
    stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
    brain,
    logger,
    sessionMinutes: config.sessionMinutes,
    turnsPerHour: config.turnsPerHour,
  });
  const api = getRequestListener(app.fetch);

  let pagesListener: RequestListener = (_request, response) => {
    response.statusCode = 503;
    response.end('Starting');
  };
  const server = createServer((request, response) => {
    const handle = API_PATH.test(request.url ?? '') ? api : pagesListener;
    void handle(request, response);
  });
  const pages = config.production ? productionPages() : await developmentPages(server);
  pagesListener = pages.listener;

  await listen(server, config);
  const url = `http://localhost:${config.port}`;
  logger.info('Tandem is listening', { url, mode: config.production ? 'production' : 'development', brain: brain.status() });
  process.stdout.write(`\n  Tandem is ready at ${url}\n  ${brain.status().note}\n\n`);

  const shutdown = (): void => {
    server.close();
    server.closeAllConnections();
    pages
      .close()
      .catch((error: unknown) => logger.error('Shutdown failed', { error: describeError(error) }))
      // Dropping the connections cuts off any reply in flight; give each one a
      // moment to store what it had produced before the database goes away.
      .finally(() => setTimeout(() => db.close(), SHUTDOWN_GRACE_MS));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  createLogger().error('Tandem failed to start', { error: describeError(error) });
  process.exitCode = 1;
});
