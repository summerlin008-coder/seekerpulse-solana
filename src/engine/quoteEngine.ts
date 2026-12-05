import type { TokenQuoteDetail } from '@/src/types/market';

export interface LiquidityRiskAssessment {
  riskLevel: TokenQuoteDetail['riskLevel'];
  riskReasons: string[];
}

/**
 * Evaluates token liquidity and FDV safety thresholds strictly from observed metrics.
 * Never fabricates missing liquidity values.
 */
export function assessLiquidityRisk(
  liquidityUsd: number | null,
  fdvUsd: number | null,
): LiquidityRiskAssessment {
  if (liquidityUsd === null || !Number.isFinite(liquidityUsd)) {
    return {
      riskLevel: 'UNKNOWN',
      riskReasons: ['Liquidity data unavailable from live DEX feed.'],
    };
  }

  if (liquidityUsd < 25_000) {
    return {
      riskLevel: 'THIN_LIQUIDITY',
      riskReasons: [
        `Pool liquidity (${formatUsd(liquidityUsd)}) is below $25,000 safety floor.`,
      ],
    };
  }

  if (
    fdvUsd !== null &&
    Number.isFinite(fdvUsd) &&
    liquidityUsd > 0 &&
    fdvUsd / liquidityUsd > 80
  ) {
    const ratio = (fdvUsd / liquidityUsd).toFixed(1);
    return {
      riskLevel: 'HIGH_FDV_RISK',
      riskReasons: [
        `FDV-to-liquidity ratio (${ratio}x) exceeds 80x dilution risk threshold.`,
      ],
    };
  }

  if (fdvUsd === null || !Number.isFinite(fdvUsd)) {
    return {
      riskLevel: 'SAFE',
      riskReasons: ['Pool liquidity exceeds $25,000 floor (FDV ratio not assessed).'],
    };
  }

  return {
    riskLevel: 'SAFE',
    riskReasons: ['Liquidity depth and FDV ratio are within baseline thresholds.'],
  };
}

export const CANONICAL_USD_QUOTES = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

export interface PoolCandidate {
  address: string;
  pairLabel?: string | null;
  baseMint: string | null;
  quoteMint: string | null;
  reserveUsd: number | null;
  dexName?: string | null;
}

export interface SelectedPoolMatch {
  pool: PoolCandidate;
  chartTokenSide: 'base' | 'quote';
  poolPairLabel: string | null;
}

/**
 * Selects the deepest pool matching `targetMint`, strongly preferring canonical USDC/USDT pairs
 * so GeckoTerminal USD OHLCV charts align with the target token's spot USD price.
 */
export function selectPreferredSolanaPool(
  targetMint: string,
  pools: PoolCandidate[],
): SelectedPoolMatch | null {
  const normalizedTarget = targetMint.trim();
  const candidates: { match: SelectedPoolMatch; tier: number; reserve: number }[] = [];

  for (const pool of pools) {
    const isBase = pool.baseMint === normalizedTarget;
    const isQuote = pool.quoteMint === normalizedTarget;
    if (!isBase && !isQuote) continue;

    const counterMint = isBase ? pool.quoteMint : pool.baseMint;
    const isStableCounter = Boolean(counterMint && CANONICAL_USD_QUOTES.has(counterMint));
    const tier = isBase && isStableCounter ? 3 : isStableCounter ? 2 : isBase ? 1 : 0;
    const reserve =
      pool.reserveUsd !== null && Number.isFinite(pool.reserveUsd) ? pool.reserveUsd : 0;

    candidates.push({
      match: {
        pool,
        chartTokenSide: isBase ? 'base' : 'quote',
        poolPairLabel: pool.pairLabel ?? null,
      },
      tier,
      reserve,
    });
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (b.tier !== a.tier) return b.tier - a.tier;
    return b.reserve - a.reserve;
  });

  return candidates[0]!.match;
}

/**
 * Converts a USD amount into a token quantity using the observed live USD price.
 */
export function usdToTokenAmount(
  usd: number,
  tokenPriceUsd: number | null,
): number | null {
  if (
    !Number.isFinite(usd) ||
    usd < 0 ||
    tokenPriceUsd === null ||
    !Number.isFinite(tokenPriceUsd) ||
    tokenPriceUsd <= 0
  ) {
    return null;
  }
  return usd / tokenPriceUsd;
}

/**
 * Converts a token quantity into its USD equivalent using the observed live USD price.
 */
export function tokenAmountToUsd(
  amount: number,
  tokenPriceUsd: number | null,
): number | null {
  if (
    !Number.isFinite(amount) ||
    amount < 0 ||
    tokenPriceUsd === null ||
    !Number.isFinite(tokenPriceUsd) ||
    tokenPriceUsd <= 0
  ) {
    return null;
  }
  return amount * tokenPriceUsd;
}

/**
 * Formats a USD figure with adaptive precision for sub-cent Solana tokens and large pools.
 */
export function formatUsd(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) {
    return `${sign}$${abs.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (abs >= 1) return `${sign}$${abs.toFixed(2)}`;
  if (abs >= 0.01) return `${sign}$${abs.toFixed(4)}`;
  if (abs === 0) return '$0.00';
  return `${sign}$${abs.toFixed(6)}`;
}

/**
 * Formats a 24h percentage change with explicit `+` / `-` sign.
 */
export function formatPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}
