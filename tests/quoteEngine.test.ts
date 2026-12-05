import { describe, expect, it } from 'vitest';
import {
  assessLiquidityRisk,
  formatPct,
  formatUsd,
  selectPreferredSolanaPool,
  tokenAmountToUsd,
  usdToTokenAmount,
} from '@/src/engine/quoteEngine';

describe('quoteEngine', () => {
  it('returns UNKNOWN risk when liquidityUsd is null or non-finite without fabricating data', () => {
    const nullResult = assessLiquidityRisk(null, 1_000_000);
    expect(nullResult.riskLevel).toBe('UNKNOWN');
    expect(nullResult.riskReasons.length).toBeGreaterThan(0);

    const nanResult = assessLiquidityRisk(Number.NaN, 500_000);
    expect(nanResult.riskLevel).toBe('UNKNOWN');
  });

  it('flags THIN_LIQUIDITY below $25,000 and SAFE at or above $25,000 when FDV ratio <= 80', () => {
    expect(assessLiquidityRisk(24_999, 100_000).riskLevel).toBe('THIN_LIQUIDITY');
    expect(assessLiquidityRisk(25_000, 100_000).riskLevel).toBe('SAFE');
    expect(assessLiquidityRisk(100_000, null).riskLevel).toBe('SAFE');
  });

  it('flags HIGH_FDV_RISK when fdvUsd / liquidityUsd > 80', () => {
    const highRisk = assessLiquidityRisk(50_000, 5_000_000);
    expect(highRisk.riskLevel).toBe('HIGH_FDV_RISK');
    expect(highRisk.riskReasons[0]).toContain('100.0x');

    const boundarySafe = assessLiquidityRisk(50_000, 4_000_000);
    expect(boundarySafe.riskLevel).toBe('SAFE');
  });

  it('converts USD <-> token amounts safely and rejects null/zero/NaN inputs', () => {
    expect(usdToTokenAmount(150, 150)).toBe(1);
    expect(usdToTokenAmount(100, 0.25)).toBe(400);
    expect(usdToTokenAmount(100, null)).toBeNull();
    expect(usdToTokenAmount(100, 0)).toBeNull();
    expect(usdToTokenAmount(-10, 10)).toBeNull();
    expect(usdToTokenAmount(Number.NaN, 10)).toBeNull();

    expect(tokenAmountToUsd(2.5, 160)).toBe(400);
    expect(tokenAmountToUsd(2.5, null)).toBeNull();
    expect(tokenAmountToUsd(-1, 160)).toBeNull();
  });

  it('formats USD and percentage changes cleanly across scales and null values', () => {
    expect(formatUsd(null)).toBe('—');
    expect(formatUsd(Number.NaN)).toBe('—');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(184.567)).toBe('$184.57');
    expect(formatUsd(0.0001234)).toBe('$0.000123');
    expect(formatUsd(2_500_000)).toBe('$2.50M');
    expect(formatUsd(3_400_000_000)).toBe('$3.40B');

    expect(formatPct(null)).toBe('—');
    expect(formatPct(12.345)).toBe('+12.35%');
    expect(formatPct(-4.2)).toBe('-4.20%');
    expect(formatPct(0)).toBe('0.00%');
  });

  it('prefers canonical USDC/USDT pools and detects base vs quote side accurately for WSOL', () => {
    const WSOL = 'So11111111111111111111111111111111111111112';
    const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const OTHER = '4ZVn4snoK4vRXEKMomC7Tk3TaRMR3E4DjDF9gLBXu1VJ';

    const selected = selectPreferredSolanaPool(WSOL, [
      {
        address: 'EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp',
        pairLabel: 'MONERO / SOL',
        baseMint: OTHER,
        quoteMint: WSOL,
        reserveUsd: 1_816_000_000,
      },
      {
        address: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE',
        pairLabel: 'SOL / USDC',
        baseMint: WSOL,
        quoteMint: USDC,
        reserveUsd: 13_200_000,
      },
    ]);

    expect(selected).not.toBeNull();
    expect(selected?.pool.address).toBe('Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE');
    expect(selected?.chartTokenSide).toBe('base');
    expect(selected?.poolPairLabel).toBe('SOL / USDC');

    const quoteSide = selectPreferredSolanaPool(WSOL, [
      {
        address: 'QuotePool1111111111111111111111111111111111',
        pairLabel: 'USDC / SOL',
        baseMint: USDC,
        quoteMint: WSOL,
        reserveUsd: 500_000,
      },
    ]);
    expect(quoteSide?.chartTokenSide).toBe('quote');
  });
});
