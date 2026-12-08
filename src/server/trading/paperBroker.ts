import type { PackConfig } from '../../shared/types.ts';
import { evaluateTradingRisk } from '../packs/compliance.ts';

/**
 * A paper-trading engine: real order accounting, no money and no broker. It
 * fills against a mark price the caller supplies, keeps cash, average cost and
 * realized P&L, and refuses anything the pack's risk limits forbid. Every
 * function returns new objects rather than mutating, so a caller can hold the
 * previous portfolio and compare.
 */

export const DEFAULT_STARTING_CASH_USD = 100_000;
export const MAX_ORDER_QUANTITY = 1_000_000;
const SYMBOL_PATTERN = /^[A-Z][A-Z0-9.-]{0,9}$/;
/** Below this a position is treated as closed, so float noise cannot leave a stub. */
const QUANTITY_EPSILON = 1e-9;

export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit';
export type OrderStatus = 'filled' | 'rejected';

export interface PaperPosition {
  symbol: string;
  quantity: number;
  avgPriceUsd: number;
  markPriceUsd: number;
  marketValueUsd: number;
  unrealizedPnlUsd: number;
}

export interface PaperPortfolio {
  ownerId: string;
  cashUsd: number;
  startingCashUsd: number;
  realizedPnlUsd: number;
  positions: PaperPosition[];
  updatedAt: number;
}

export interface PaperOrder {
  id: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  orderType: OrderType;
  limitPriceUsd: number | null;
  status: OrderStatus;
  fillPriceUsd: number | null;
  notionalUsd: number | null;
  realizedPnlUsd: number;
  reason: string | null;
  createdAt: number;
}

export interface OrderRequest {
  symbol: string;
  side: OrderSide;
  quantity: number;
  orderType?: OrderType;
  limitPriceUsd?: number | null;
  /** The price the order fills against. Paper trading has no feed of its own. */
  markPriceUsd: number;
}

export interface SubmitOrderInput {
  portfolio: PaperPortfolio;
  orderId: string;
  request: OrderRequest;
  config: PackConfig;
  now: number;
}

export interface SubmitOrderResult {
  portfolio: PaperPortfolio;
  order: PaperOrder;
}

export interface PortfolioSummary {
  cashUsd: number;
  positionsValueUsd: number;
  equityUsd: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  totalPnlUsd: number;
  totalPnlPct: number;
}

function round(value: number, places = 2): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function normalizeSymbol(raw: string): string | null {
  const symbol = raw.trim().toUpperCase();
  return SYMBOL_PATTERN.test(symbol) ? symbol : null;
}

export function emptyPortfolio(ownerId: string, now: number, startingCashUsd = DEFAULT_STARTING_CASH_USD): PaperPortfolio {
  return {
    ownerId,
    cashUsd: startingCashUsd,
    startingCashUsd,
    realizedPnlUsd: 0,
    positions: [],
    updatedAt: now,
  };
}

function rejected(
  order: Omit<PaperOrder, 'status' | 'fillPriceUsd' | 'notionalUsd' | 'realizedPnlUsd' | 'reason'>,
  reason: string,
): PaperOrder {
  return { ...order, status: 'rejected', fillPriceUsd: null, notionalUsd: null, realizedPnlUsd: 0, reason };
}

/** Recomputes market value and unrealized P&L for one position at a new mark. */
function reprice(position: PaperPosition, markPriceUsd: number): PaperPosition {
  const marketValueUsd = round(position.quantity * markPriceUsd);
  const unrealizedPnlUsd = round((markPriceUsd - position.avgPriceUsd) * position.quantity);
  return { ...position, markPriceUsd, marketValueUsd, unrealizedPnlUsd };
}

/** Applies new mark prices, leaving any symbol without a mark at its last price. */
export function markPortfolio(portfolio: PaperPortfolio, marks: Readonly<Record<string, number>>, now: number): PaperPortfolio {
  const positions = portfolio.positions.map((position) => {
    const mark = marks[position.symbol];
    return isPositiveFinite(mark) ? reprice(position, mark) : position;
  });
  return { ...portfolio, positions, updatedAt: now };
}

export function summarizePortfolio(portfolio: PaperPortfolio): PortfolioSummary {
  const positionsValueUsd = round(portfolio.positions.reduce((sum, position) => sum + position.marketValueUsd, 0));
  const unrealizedPnlUsd = round(portfolio.positions.reduce((sum, position) => sum + position.unrealizedPnlUsd, 0));
  const equityUsd = round(portfolio.cashUsd + positionsValueUsd);
  const totalPnlUsd = round(equityUsd - portfolio.startingCashUsd);
  const totalPnlPct = portfolio.startingCashUsd > 0 ? round((totalPnlUsd / portfolio.startingCashUsd) * 100) : 0;
  return {
    cashUsd: round(portfolio.cashUsd),
    positionsValueUsd,
    equityUsd,
    realizedPnlUsd: round(portfolio.realizedPnlUsd),
    unrealizedPnlUsd,
    totalPnlUsd,
    totalPnlPct,
  };
}

/**
 * Submits one paper order. A rejected order is recorded with its reason and
 * leaves the portfolio untouched, so the audit trail shows the attempt.
 */
export function submitPaperOrder({ portfolio, orderId, request, config, now }: SubmitOrderInput): SubmitOrderResult {
  const base = {
    id: orderId,
    symbol: request.symbol,
    side: request.side,
    quantity: request.quantity,
    orderType: request.orderType ?? 'market',
    limitPriceUsd: request.limitPriceUsd ?? null,
    createdAt: now,
  } as const;

  const symbol = normalizeSymbol(request.symbol);
  if (symbol === null) {
    return { portfolio, order: rejected({ ...base, symbol: request.symbol }, 'invalid_symbol') };
  }
  if (!isPositiveFinite(request.quantity) || request.quantity > MAX_ORDER_QUANTITY) {
    return { portfolio, order: rejected(base, 'invalid_quantity') };
  }
  if (!isPositiveFinite(request.markPriceUsd)) {
    return { portfolio, order: rejected(base, 'invalid_mark_price') };
  }
  if (base.orderType === 'limit' && !isPositiveFinite(base.limitPriceUsd)) {
    return { portfolio, order: rejected(base, 'limit_order_needs_a_limit_price') };
  }

  const notionalUsd = round(request.quantity * request.markPriceUsd);

  const risk = evaluateTradingRisk({ orderUsd: notionalUsd, liveOrder: false }, config);
  if (!risk.allowed) {
    return { portfolio, order: rejected(base, risk.reason) };
  }

  if (base.orderType === 'limit' && base.limitPriceUsd !== null) {
    const crossed = request.side === 'buy' ? base.limitPriceUsd >= request.markPriceUsd : base.limitPriceUsd <= request.markPriceUsd;
    if (!crossed) {
      return { portfolio, order: rejected(base, 'limit_not_crossed') };
    }
  }

  const existing = portfolio.positions.find((position) => position.symbol === symbol) ?? null;

  if (request.side === 'buy') {
    if (notionalUsd > portfolio.cashUsd) {
      return { portfolio, order: rejected(base, 'insufficient_cash') };
    }
    const priorQuantity = existing?.quantity ?? 0;
    const priorCost = (existing?.avgPriceUsd ?? 0) * priorQuantity;
    const quantity = priorQuantity + request.quantity;
    const avgPriceUsd = round((priorCost + notionalUsd) / quantity, 6);
    const position = reprice(
      { symbol, quantity, avgPriceUsd, markPriceUsd: request.markPriceUsd, marketValueUsd: 0, unrealizedPnlUsd: 0 },
      request.markPriceUsd,
    );
    const positions = existing
      ? portfolio.positions.map((entry) => (entry.symbol === symbol ? position : entry))
      : [...portfolio.positions, position];
    return {
      portfolio: { ...portfolio, cashUsd: round(portfolio.cashUsd - notionalUsd), positions, updatedAt: now },
      order: { ...base, status: 'filled', fillPriceUsd: request.markPriceUsd, notionalUsd, realizedPnlUsd: 0, reason: null },
    };
  }

  if (existing === null || request.quantity > existing.quantity + QUANTITY_EPSILON) {
    return { portfolio, order: rejected(base, 'insufficient_position') };
  }

  const realizedPnlUsd = round((request.markPriceUsd - existing.avgPriceUsd) * request.quantity);
  const remaining = existing.quantity - request.quantity;
  const positions =
    remaining <= QUANTITY_EPSILON
      ? portfolio.positions.filter((entry) => entry.symbol !== symbol)
      : portfolio.positions.map((entry) =>
          entry.symbol === symbol ? reprice({ ...entry, quantity: remaining }, request.markPriceUsd) : entry,
        );

  return {
    portfolio: {
      ...portfolio,
      cashUsd: round(portfolio.cashUsd + notionalUsd),
      realizedPnlUsd: round(portfolio.realizedPnlUsd + realizedPnlUsd),
      positions,
      updatedAt: now,
    },
    order: { ...base, status: 'filled', fillPriceUsd: request.markPriceUsd, notionalUsd, realizedPnlUsd, reason: null },
  };
}
