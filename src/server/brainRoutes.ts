import { Hono } from 'hono';
import type { LocalModelsReport } from '../shared/types.ts';
import { probeLocalModels } from './brain/localModels.ts';
import { ok } from './http.ts';
import type { AppEnv } from './http.ts';

/**
 * Reports which language models are already installed on this machine, so the
 * console can offer them by name instead of asking anyone to type a model id.
 * Read-only: it probes the configured address and never changes a setting.
 */
export function brainRoutes(localBaseUrl: string): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/local', async (c) => {
    const report: LocalModelsReport = await probeLocalModels({ baseUrl: localBaseUrl });
    return ok(c, report);
  });

  return app;
}
