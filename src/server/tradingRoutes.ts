import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type { PackConfig } from '../shared/types.ts';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import { markPortfolio, submitPaperOrder, summarizePortfolio } from './trading/paperBroker.ts';
import type { TradingRepo } from './trading/tradingRepo.ts';

/**
 * Paper-trading endpoints. Every order goes through the engine, which applies
 * the pack's risk limits, so a limit breach is recorded as a rejected order
 * rather than silently dropped.
 */

const orderSchema = z.strictObject({
  symbol: z.string().trim().min(1).max(10),
  side: z.enum(['buy', 'sell']),
  quantity: z.number().positive().max(1_000_000),
  orderType: z.enum(['market', 'limit']).optional(),
  limitPriceUsd: z.number().positive().nullable().optional(),
  markPriceUsd: z.number().positive(),
});

const marksSchema = z.strictObject({
  marks: z.record(z.string().min(1).max(10), z.number().positive()),
});

const resetSchema = z.strictObject({
  startingCashUsd: z.number().positive().max(100_000_000).optional(),
});

export function tradingRoutes(repo: TradingRepo, config: PackConfig): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/portfolio', (c) => {
    const portfolio = repo.getPortfolio(c.get('ownerId'), Date.now());
    return ok(c, { portfolio, summary: summarizePortfolio(portfolio) });
  });

  app.get('/orders', (c) => {
    const raw = Number(c.req.query('limit') ?? 100);
    const limit = Number.isFinite(raw) ? raw : 100;
    return ok(c, repo.listOrders(c.get('ownerId'), limit));
  });

  app.post('/orders', async (c) => {
    const parsed = orderSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    const now = Date.now();
    const portfolio = repo.getPortfolio(ownerId, now);
    const result = submitPaperOrder({
      portfolio,
      orderId: randomUUID(),
      request: parsed.data,
      config,
      now,
    });
    if (result.order.status === 'filled') repo.savePortfolio(result.portfolio);
    repo.recordOrder(ownerId, result.order);
    return ok(c, { order: result.order, portfolio: result.portfolio, summary: summarizePortfolio(result.portfolio) }, 201);
  });

  app.post('/marks', async (c) => {
    const parsed = marksSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    const now = Date.now();
    const marked = markPortfolio(repo.getPortfolio(ownerId, now), parsed.data.marks, now);
    repo.savePortfolio(marked);
    return ok(c, { portfolio: marked, summary: summarizePortfolio(marked) });
  });

  app.post('/reset', async (c) => {
    const parsed = resetSchema.safeParse((await readJson(c)) ?? {});
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const portfolio = repo.resetPortfolio(c.get('ownerId'), Date.now(), parsed.data.startingCashUsd);
    return ok(c, { portfolio, summary: summarizePortfolio(portfolio) });
  });

  return app;
}
