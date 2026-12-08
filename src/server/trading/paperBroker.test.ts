import { describe, expect, test } from 'vitest';
import type { PackConfig } from '../../shared/types.ts';
import { ALICE, BOB, call, createHarness, dataOf, errorOf } from '../testkit.ts';
import {
  DEFAULT_STARTING_CASH_USD,
  emptyPortfolio,
  markPortfolio,
  submitPaperOrder,
  summarizePortfolio,
  type PaperPortfolio,
} from './paperBroker.ts';

const CONFIG: PackConfig = { paperOnly: true, maxPositionUsd: 5000, maxDailyDrawdownPct: 2 };
const NOW = 1_800_000_000_000;

function buy(portfolio: PaperPortfolio, symbol: string, quantity: number, markPriceUsd: number, config = CONFIG) {
  return submitPaperOrder({
    portfolio,
    orderId: `order-${symbol}-${quantity}-${markPriceUsd}`,
    request: { symbol, side: 'buy', quantity, markPriceUsd },
    config,
    now: NOW,
  });
}

describe('paper trading engine', () => {
  test('a buy fills, spends cash and opens a position', () => {
    const start = emptyPortfolio(ALICE, NOW);
    const { portfolio, order } = buy(start, 'aapl', 10, 100);

    expect(order.status).toBe('filled');
    expect(order.fillPriceUsd).toBe(100);
    expect(order.notionalUsd).toBe(1000);
    expect(portfolio.cashUsd).toBe(DEFAULT_STARTING_CASH_USD - 1000);
    expect(portfolio.positions).toHaveLength(1);
    expect(portfolio.positions[0]).toMatchObject({ symbol: 'AAPL', quantity: 10, avgPriceUsd: 100, marketValueUsd: 1000 });
  });

  test('a second buy averages the cost basis', () => {
    const first = buy(emptyPortfolio(ALICE, NOW), 'AAPL', 10, 100).portfolio;
    const second = buy(first, 'AAPL', 10, 200).portfolio;

    expect(second.positions).toHaveLength(1);
    expect(second.positions[0]!.quantity).toBe(20);
    expect(second.positions[0]!.avgPriceUsd).toBe(150);
  });

  test('a sell realizes profit and closes the position', () => {
    const held = buy(emptyPortfolio(ALICE, NOW), 'AAPL', 10, 100).portfolio;
    const { portfolio, order } = submitPaperOrder({
      portfolio: held,
      orderId: 'sell-1',
      request: { symbol: 'AAPL', side: 'sell', quantity: 10, markPriceUsd: 150 },
      config: CONFIG,
      now: NOW,
    });

    expect(order.status).toBe('filled');
    expect(order.realizedPnlUsd).toBe(500);
    expect(portfolio.realizedPnlUsd).toBe(500);
    expect(portfolio.positions).toHaveLength(0);
    expect(portfolio.cashUsd).toBe(DEFAULT_STARTING_CASH_USD + 500);
  });

  test('a partial sell keeps the remainder at its original cost', () => {
    const held = buy(emptyPortfolio(ALICE, NOW), 'AAPL', 10, 100).portfolio;
    const { portfolio } = submitPaperOrder({
      portfolio: held,
      orderId: 'sell-2',
      request: { symbol: 'AAPL', side: 'sell', quantity: 4, markPriceUsd: 120 },
      config: CONFIG,
      now: NOW,
    });

    expect(portfolio.positions[0]).toMatchObject({ quantity: 6, avgPriceUsd: 100 });
    expect(portfolio.realizedPnlUsd).toBe(80);
  });

  test('rejects an order beyond cash, beyond the position, and beyond the position cap', () => {
    const start = emptyPortfolio(ALICE, NOW);

    expect(buy(start, 'AAPL', 2000, 100, { paperOnly: true, maxPositionUsd: 1_000_000 }).order).toMatchObject({
      status: 'rejected',
      reason: 'insufficient_cash',
    });

    const sellNothing = submitPaperOrder({
      portfolio: start,
      orderId: 'sell-none',
      request: { symbol: 'AAPL', side: 'sell', quantity: 1, markPriceUsd: 100 },
      config: CONFIG,
      now: NOW,
    });
    expect(sellNothing.order).toMatchObject({ status: 'rejected', reason: 'insufficient_position' });

    const tooBig = buy(start, 'AAPL', 60, 100);
    expect(tooBig.order.status).toBe('rejected');
    expect(tooBig.order.reason).toContain('order_exceeds_max_position_usd');
  });

  test('rejects a malformed symbol, quantity, or mark price', () => {
    const start = emptyPortfolio(ALICE, NOW);
    expect(buy(start, 'not a symbol', 1, 100).order.reason).toBe('invalid_symbol');
    expect(buy(start, 'AAPL', 0, 100).order.reason).toBe('invalid_quantity');
    expect(buy(start, 'AAPL', 1, -5).order.reason).toBe('invalid_mark_price');
  });

  test('a limit order fills only when it crosses the mark', () => {
    const start = emptyPortfolio(ALICE, NOW);
    const uncrossed = submitPaperOrder({
      portfolio: start,
      orderId: 'limit-1',
      request: { symbol: 'AAPL', side: 'buy', quantity: 1, orderType: 'limit', limitPriceUsd: 90, markPriceUsd: 100 },
      config: CONFIG,
      now: NOW,
    });
    expect(uncrossed.order).toMatchObject({ status: 'rejected', reason: 'limit_not_crossed' });

    const crossed = submitPaperOrder({
      portfolio: start,
      orderId: 'limit-2',
      request: { symbol: 'AAPL', side: 'buy', quantity: 1, orderType: 'limit', limitPriceUsd: 110, markPriceUsd: 100 },
      config: CONFIG,
      now: NOW,
    });
    expect(crossed.order.status).toBe('filled');
  });

  test('a rejected order leaves the portfolio untouched', () => {
    const start = emptyPortfolio(ALICE, NOW);
    const { portfolio } = buy(start, 'AAPL', 2000, 100);
    expect(portfolio).toBe(start);
    expect(portfolio.cashUsd).toBe(DEFAULT_STARTING_CASH_USD);
  });

  test('marks move unrealized P&L and equity without touching cash', () => {
    const held = buy(emptyPortfolio(ALICE, NOW), 'AAPL', 10, 100).portfolio;
    const marked = markPortfolio(held, { AAPL: 130 }, NOW + 1);
    const summary = summarizePortfolio(marked);

    expect(marked.cashUsd).toBe(held.cashUsd);
    expect(marked.positions[0]!.unrealizedPnlUsd).toBe(300);
    expect(summary.unrealizedPnlUsd).toBe(300);
    expect(summary.equityUsd).toBe(DEFAULT_STARTING_CASH_USD + 300);
    expect(summary.totalPnlUsd).toBe(300);
  });

  test('a mark for an unheld symbol changes nothing', () => {
    const held = buy(emptyPortfolio(ALICE, NOW), 'AAPL', 10, 100).portfolio;
    const marked = markPortfolio(held, { TSLA: 999 }, NOW + 1);
    expect(marked.positions).toEqual(held.positions);
  });
});

describe('paper trading API', () => {
  test('records a filled order and reports the portfolio', async () => {
    const harness = createHarness();

    const placed = await call<{ order: { status: string }; summary: { equityUsd: number } }>(
      harness.app,
      'POST',
      '/api/trading/orders',
      {
        as: ALICE,
        body: { symbol: 'AAPL', side: 'buy', quantity: 10, markPriceUsd: 100 },
      },
    );
    expect(placed.status).toBe(201);
    const body = dataOf<{ order: { status: string }; summary: { equityUsd: number } }>(placed);
    expect(body.order.status).toBe('filled');

    const portfolio = dataOf<{ summary: { cashUsd: number; positionsValueUsd: number } }>(
      await call(harness.app, 'GET', '/api/trading/portfolio', { as: ALICE }),
    );
    expect(portfolio.summary.positionsValueUsd).toBe(1000);
    expect(portfolio.summary.cashUsd).toBe(DEFAULT_STARTING_CASH_USD - 1000);

    const orders = dataOf<Array<{ symbol: string; status: string }>>(
      await call(harness.app, 'GET', '/api/trading/orders', { as: ALICE }),
    );
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ symbol: 'AAPL', status: 'filled' });
  });

  test('keeps a rejected order on record with its reason', async () => {
    const harness = createHarness();
    const placed = await call<{ order: { status: string; reason: string } }>(
      harness.app,
      'POST',
      '/api/trading/orders',
      {
        as: ALICE,
        body: { symbol: 'AAPL', side: 'buy', quantity: 100, markPriceUsd: 100 },
      },
    );
    expect(placed.status).toBe(201);
    const body = dataOf<{ order: { status: string; reason: string } }>(placed);
    expect(body.order.status).toBe('rejected');
    expect(body.order.reason).toContain('order_exceeds_max_position_usd');

    const orders = dataOf<Array<{ status: string }>>(await call(harness.app, 'GET', '/api/trading/orders', { as: ALICE }));
    expect(orders).toHaveLength(1);
  });

  test('rejects a malformed order body', async () => {
    const harness = createHarness();
    const bad = await call(harness.app, 'POST', '/api/trading/orders', {
      as: ALICE,
      body: { symbol: 'AAPL', side: 'hold', quantity: 1, markPriceUsd: 100 },
    });
    expect(bad.status).toBe(400);
    expect(errorOf(bad)).toBe('invalid_request');
  });

  test('isolates one owner from another and resets cleanly', async () => {
    const harness = createHarness();
    await call(harness.app, 'POST', '/api/trading/orders', {
      as: ALICE,
      body: { symbol: 'AAPL', side: 'buy', quantity: 5, markPriceUsd: 100 },
    });

    const bobOrders = dataOf<unknown[]>(await call(harness.app, 'GET', '/api/trading/orders', { as: BOB }));
    expect(bobOrders).toHaveLength(0);

    const reset = dataOf<{ summary: { cashUsd: number; positionsValueUsd: number } }>(
      await call(harness.app, 'POST', '/api/trading/reset', { as: ALICE, body: {} }),
    );
    expect(reset.summary.cashUsd).toBe(DEFAULT_STARTING_CASH_USD);
    expect(reset.summary.positionsValueUsd).toBe(0);

    const afterReset = dataOf<unknown[]>(await call(harness.app, 'GET', '/api/trading/orders', { as: ALICE }));
    expect(afterReset).toHaveLength(0);
  });

  test('applies marks through the API', async () => {
    const harness = createHarness();
    await call(harness.app, 'POST', '/api/trading/orders', {
      as: ALICE,
      body: { symbol: 'AAPL', side: 'buy', quantity: 10, markPriceUsd: 100 },
    });
    const marked = dataOf<{ summary: { unrealizedPnlUsd: number } }>(
      await call(harness.app, 'POST', '/api/trading/marks', { as: ALICE, body: { marks: { AAPL: 120 } } }),
    );
    expect(marked.summary.unrealizedPnlUsd).toBe(200);
  });
});
