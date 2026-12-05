import { formatPct, formatUsd } from '@/src/engine/quoteEngine';
import type {
  PriceAlertRule,
  TokenPulseItem,
  WidgetSnapshot,
} from '@/src/types/market';

export const COINGECKO_ATTRIBUTION = 'Data by CoinGecko API';

export interface TriggeredAlertEvent {
  rule: PriceAlertRule;
  item: TokenPulseItem;
  message: string;
  triggeredAt: number;
}

export interface AlertEvaluationResult {
  triggered: TriggeredAlertEvent[];
  updatedRules: PriceAlertRule[];
}

function matchesItem(rule: PriceAlertRule, item: TokenPulseItem): boolean {
  const target = rule.mintOrId.trim().toLowerCase();
  if (!target) return false;
  return (
    item.id.toLowerCase() === target ||
    (item.mint !== null && item.mint.toLowerCase() === target) ||
    item.symbol.toLowerCase() === rule.symbol.trim().toLowerCase()
  );
}

function isRuleConditionMet(rule: PriceAlertRule, item: TokenPulseItem): boolean {
  if (!Number.isFinite(rule.threshold)) return false;

  switch (rule.condition) {
    case 'above':
      return Number.isFinite(item.priceUsd) && item.priceUsd >= rule.threshold;
    case 'below':
      return Number.isFinite(item.priceUsd) && item.priceUsd <= rule.threshold;
    case 'pct_move_24h':
      return (
        item.priceChange24hPct !== null &&
        Number.isFinite(item.priceChange24hPct) &&
        Math.abs(item.priceChange24hPct) >= Math.abs(rule.threshold)
      );
  }
}

function formatAlertMessage(rule: PriceAlertRule, item: TokenPulseItem): string {
  if (rule.condition === 'pct_move_24h') {
    return `${item.symbol} moved ${formatPct(item.priceChange24hPct)} in 24h (now ${formatUsd(item.priceUsd)}).`;
  }
  const dir = rule.condition === 'above' ? 'above' : 'below';
  return `${item.symbol} is ${dir} ${formatUsd(rule.threshold)} (live: ${formatUsd(item.priceUsd)}).`;
}

/**
 * Evaluates user price/volatility alert rules against live TokenPulseItem records
 * with strict cooldown deduplication.
 */
export function evaluateAlertRules(
  rules: PriceAlertRule[],
  items: TokenPulseItem[],
  nowMs: number = Date.now(),
): AlertEvaluationResult {
  const triggered: TriggeredAlertEvent[] = [];
  const updatedRules: PriceAlertRule[] = [];

  for (const rule of rules) {
    if (!rule.enabled) {
      updatedRules.push(rule);
      continue;
    }

    const inCooldown =
      typeof rule.lastTriggeredAt === 'number' &&
      Number.isFinite(rule.lastTriggeredAt) &&
      nowMs - rule.lastTriggeredAt < Math.max(0, rule.cooldownMs);

    if (inCooldown) {
      updatedRules.push(rule);
      continue;
    }

    const matchedItem = items.find((item) => matchesItem(rule, item));
    if (!matchedItem || !isRuleConditionMet(rule, matchedItem)) {
      updatedRules.push(rule);
      continue;
    }

    const updatedRule: PriceAlertRule = {
      ...rule,
      lastTriggeredAt: nowMs,
    };
    updatedRules.push(updatedRule);
    triggered.push({
      rule: updatedRule,
      item: matchedItem,
      message: formatAlertMessage(rule, matchedItem),
      triggeredAt: nowMs,
    });
  }

  return { triggered, updatedRules };
}

/**
 * Serializes a live TokenPulseItem into a lightweight WidgetSnapshot for Android home widget rendering.
 */
export function serializeWidgetSnapshot(item: TokenPulseItem): WidgetSnapshot {
  const target = item.mint ?? item.id;
  return {
    symbol: item.symbol,
    name: item.name,
    priceUsd: item.priceUsd,
    change24hPct: item.priceChange24hPct,
    updatedAt: item.fetchedAt,
    attribution: COINGECKO_ATTRIBUTION,
    deepLink: `seekerpulse://token/${encodeURIComponent(target)}`,
  };
}
