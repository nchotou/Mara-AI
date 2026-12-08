import type { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_STARTING_CASH_USD,
  emptyPortfolio,
  type OrderSide,
  type OrderStatus,
  type OrderType,
  type PaperOrder,
  type PaperPortfolio,
  type PaperPosition,
} from './paperBroker.ts';

/**
 * Stores paper portfolios, positions and the order log. The engine decides what
 * an order does; this file only reads and writes what it decided, so a rejected
 * order is still on record with its reason.
 */

export const MAX_ORDERS_PER_OWNER = 2000;

export interface TradingRepo {
  getPortfolio(ownerId: string, now: number): PaperPortfolio;
  savePortfolio(portfolio: PaperPortfolio): void;
  recordOrder(ownerId: string, order: PaperOrder): void;
  listOrders(ownerId: string, limit?: number): PaperOrder[];
  resetPortfolio(ownerId: string, now: number, startingCashUsd?: number): PaperPortfolio;
}

interface PortfolioRow {
  owner_id: string;
  cash_usd: number;
  starting_cash_usd: number;
  realized_pnl_usd: number;
  updated_at: number;
}

interface PositionRow {
  symbol: string;
  quantity: number;
  avg_price_usd: number;
  mark_price_usd: number;
}

interface OrderRow {
  id: string;
  symbol: string;
  side: string;
  quantity: number;
  order_type: string;
  limit_price_usd: number | null;
  status: string;
  fill_price_usd: number | null;
  notional_usd: number | null;
  realized_pnl_usd: number;
  reason: string | null;
  created_at: number;
}

function toPosition(row: PositionRow): PaperPosition {
  const marketValueUsd = Math.round(row.quantity * row.mark_price_usd * 100) / 100;
  const unrealizedPnlUsd = Math.round((row.mark_price_usd - row.avg_price_usd) * row.quantity * 100) / 100;
  return {
    symbol: row.symbol,
    quantity: row.quantity,
    avgPriceUsd: row.avg_price_usd,
    markPriceUsd: row.mark_price_usd,
    marketValueUsd,
    unrealizedPnlUsd,
  };
}

function toOrder(row: OrderRow): PaperOrder {
  return {
    id: row.id,
    symbol: row.symbol,
    side: row.side as OrderSide,
    quantity: row.quantity,
    orderType: row.order_type as OrderType,
    limitPriceUsd: row.limit_price_usd,
    status: row.status as OrderStatus,
    fillPriceUsd: row.fill_price_usd,
    notionalUsd: row.notional_usd,
    realizedPnlUsd: row.realized_pnl_usd,
    reason: row.reason,
    createdAt: row.created_at,
  };
}

export function createTradingRepo(db: DatabaseSync): TradingRepo {
  const selectPortfolio = db.prepare('SELECT * FROM paper_portfolios WHERE owner_id = ?');
  const selectPositions = db.prepare('SELECT * FROM paper_positions WHERE owner_id = ? ORDER BY symbol');
  const upsertPortfolio = db.prepare(
    `INSERT INTO paper_portfolios (owner_id, cash_usd, starting_cash_usd, realized_pnl_usd, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (owner_id) DO UPDATE SET
       cash_usd = excluded.cash_usd,
       starting_cash_usd = excluded.starting_cash_usd,
       realized_pnl_usd = excluded.realized_pnl_usd,
       updated_at = excluded.updated_at`,
  );
  const deletePositions = db.prepare('DELETE FROM paper_positions WHERE owner_id = ?');
  const upsertPosition = db.prepare(
    `INSERT INTO paper_positions (owner_id, symbol, quantity, avg_price_usd, mark_price_usd, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (owner_id, symbol) DO UPDATE SET
       quantity = excluded.quantity,
       avg_price_usd = excluded.avg_price_usd,
       mark_price_usd = excluded.mark_price_usd,
       updated_at = excluded.updated_at`,
  );
  const insertOrder = db.prepare(
    `INSERT INTO paper_orders
       (id, owner_id, symbol, side, quantity, order_type, limit_price_usd, status, fill_price_usd, notional_usd, realized_pnl_usd, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const selectOrders = db.prepare(
    'SELECT * FROM paper_orders WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?',
  );
  const deleteOrders = db.prepare('DELETE FROM paper_orders WHERE owner_id = ?');

  function savePortfolio(portfolio: PaperPortfolio): void {
    upsertPortfolio.run(
      portfolio.ownerId,
      portfolio.cashUsd,
      portfolio.startingCashUsd,
      portfolio.realizedPnlUsd,
      portfolio.updatedAt,
    );
    deletePositions.run(portfolio.ownerId);
    for (const position of portfolio.positions) {
      upsertPosition.run(
        portfolio.ownerId,
        position.symbol,
        position.quantity,
        position.avgPriceUsd,
        position.markPriceUsd,
        portfolio.updatedAt,
      );
    }
  }

  return {
    getPortfolio(ownerId, now) {
      const row = selectPortfolio.get(ownerId) as PortfolioRow | undefined;
      if (row === undefined) return emptyPortfolio(ownerId, now);
      const positions = (selectPositions.all(ownerId) as unknown as PositionRow[]).map(toPosition);
      return {
        ownerId: row.owner_id,
        cashUsd: row.cash_usd,
        startingCashUsd: row.starting_cash_usd,
        realizedPnlUsd: row.realized_pnl_usd,
        positions,
        updatedAt: row.updated_at,
      };
    },

    savePortfolio,

    recordOrder(ownerId, order) {
      insertOrder.run(
        order.id,
        ownerId,
        order.symbol,
        order.side,
        order.quantity,
        order.orderType,
        order.limitPriceUsd,
        order.status,
        order.fillPriceUsd,
        order.notionalUsd,
        order.realizedPnlUsd,
        order.reason,
        order.createdAt,
      );
    },

    listOrders(ownerId, limit = 100) {
      const capped = Math.min(Math.max(1, Math.trunc(limit)), MAX_ORDERS_PER_OWNER);
      return (selectOrders.all(ownerId, capped) as unknown as OrderRow[]).map(toOrder);
    },

    resetPortfolio(ownerId, now, startingCashUsd = DEFAULT_STARTING_CASH_USD) {
      deletePositions.run(ownerId);
      deleteOrders.run(ownerId);
      const portfolio = emptyPortfolio(ownerId, now, startingCashUsd);
      savePortfolio(portfolio);
      return portfolio;
    },
  };
}
