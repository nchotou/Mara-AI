import type { PackConfig } from '../../shared/types.ts';

const SSN_PATTERN = /\b\d{3}-\d{2}-\d{4}\b/g;
const MRN_PATTERN = /\bMRN[-:\s#]*[A-Z0-9]{4,12}\b/gi;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g;
const DOB_PATTERN = /\b(?:DOB|Date of Birth)\s*[:=-]?\s*(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4})\b/gi;

/** Redacts common PII/PHI identifiers before clinical/CRO text reaches an external model. */
export function redactPhi(text: string): { redacted: string; count: number } {
  let count = 0;
  const swap = (input: string, pattern: RegExp): string =>
    input.replace(pattern, () => {
      count += 1;
      return '[REDACTED_PHI]';
    });

  let out = swap(text, SSN_PATTERN);
  out = swap(out, MRN_PATTERN);
  out = swap(out, EMAIL_PATTERN);
  out = swap(out, PHONE_PATTERN);
  out = swap(out, DOB_PATTERN);
  return { redacted: out, count };
}

export interface TradingRiskInput {
  orderUsd?: number;
  currentDrawdownPct?: number;
  liveOrder?: boolean;
}

export interface TradingRiskResult {
  allowed: boolean;
  reason: string;
}

/** Enforces paper-trading defaults, position size caps, and daily drawdown circuit breakers. */
export function evaluateTradingRisk(input: TradingRiskInput, config: PackConfig): TradingRiskResult {
  const paperOnly = config.paperOnly ?? true;
  const maxPositionUsd = config.maxPositionUsd ?? 5000;
  const maxDrawdown = config.maxDailyDrawdownPct ?? 2;

  if (paperOnly && input.liveOrder) {
    return { allowed: false, reason: 'paper_only_mode_blocks_live_orders' };
  }
  if (input.currentDrawdownPct !== undefined && input.currentDrawdownPct >= maxDrawdown) {
    return { allowed: false, reason: `daily_drawdown_circuit_breaker_tripped (${input.currentDrawdownPct}% >= ${maxDrawdown}%)` };
  }
  if (input.orderUsd !== undefined && input.orderUsd > maxPositionUsd) {
    return { allowed: false, reason: `order_exceeds_max_position_usd ($${input.orderUsd} > $${maxPositionUsd})` };
  }
  return { allowed: true, reason: paperOnly ? 'paper_risk_checks_passed' : 'risk_checks_passed_hitl_required' };
}
