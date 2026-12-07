import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { RequestListener, Server } from 'node:http';
import { join, resolve } from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { createApp } from './app.ts';
import { createClaudeBrain } from './brain/claude.ts';
import { createBrain } from './brain/index.ts';
import { loadConfig } from './config.ts';
import type { ServerConfig } from './config.ts';
import { openDatabase } from './db.ts';
import { createLogger, describeError } from './logger.ts';
import { createConversationRepo } from './repo.ts';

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
  const brain = createBrain({
    mode: config.brainMode,
    model: config.model,
    env: process.env,
    logger,
    createClaude: (model) => createClaudeBrain({ model, logger }),
  });
  const app = createApp({ repo, brain, logger, sessionMinutes: config.sessionMinutes, turnsPerHour: config.turnsPerHour });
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
