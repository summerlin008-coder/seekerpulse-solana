import { describe, expect, it } from 'vitest';
import {
  COINGECKO_ATTRIBUTION,
  evaluateAlertRules,
  serializeWidgetSnapshot,
} from '@/src/engine/alertEngine';
import type { PriceAlertRule, TokenPulseItem } from '@/src/types/market';

const SAMPLE_SOL: TokenPulseItem = {
  id: 'solana',
  symbol: 'SOL',
  name: 'Solana',
  mint: 'So11111111111111111111111111111111111111112',
  poolAddress: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
  priceUsd: 205.5,
  priceChange24hPct: 8.75,
  volume24hUsd: 4_200_000_000,
  liquidityUsd: 42_000_000,
  fdvUsd: 118_000_000_000,
  sparkline7d: [185, 190, 205.5],
  source: 'coingecko_markets',
  fetchedAt: '2026-12-05T12:00:00.000Z',
};

describe('alertEngine', () => {
  it('triggers above, below, and pct_move_24h rules and updates lastTriggeredAt', () => {
    const now = 1_700_000_000_000;
    const rules: PriceAlertRule[] = [
      {
        id: 'r1',
        symbol: 'SOL',
        mintOrId: 'solana',
        condition: 'above',
        threshold: 200,
        enabled: true,
        cooldownMs: 60_000,
        createdAt: '2026-12-05T10:00:00.000Z',
      },
      {
        id: 'r2',
        symbol: 'SOL',
        mintOrId: 'So11111111111111111111111111111111111111112',
        condition: 'pct_move_24h',
        threshold: 5,
        enabled: true,
        cooldownMs: 60_000,
        createdAt: '2026-12-05T10:00:00.000Z',
      },
      {
        id: 'r3',
        symbol: 'SOL',
        mintOrId: 'solana',
        condition: 'below',
        threshold: 180,
        enabled: true,
        cooldownMs: 60_000,
        createdAt: '2026-12-05T10:00:00.000Z',
      },
    ];

    const res = evaluateAlertRules(rules, [SAMPLE_SOL], now);
    expect(res.triggered).toHaveLength(2);
    expect(res.triggered[0].rule.id).toBe('r1');
    expect(res.triggered[0].message).toContain('SOL');
    expect(res.triggered[1].rule.id).toBe('r2');
    expect(res.updatedRules[0].lastTriggeredAt).toBe(now);
    expect(res.updatedRules[2].lastTriggeredAt).toBeUndefined();
  });

  it('enforces cooldown deduplication and ignores disabled rules', () => {
    const baseTime = 1_700_000_000_000;
    const rules: PriceAlertRule[] = [
      {
        id: 'cooldown-rule',
        symbol: 'SOL',
        mintOrId: 'solana',
        condition: 'above',
        threshold: 200,
        enabled: true,
        cooldownMs: 300_000,
        lastTriggeredAt: baseTime,
        createdAt: '2026-12-05T10:00:00.000Z',
      },
      {
        id: 'disabled-rule',
        symbol: 'SOL',
        mintOrId: 'solana',
        condition: 'above',
        threshold: 100,
        enabled: false,
        cooldownMs: 0,
        createdAt: '2026-12-05T10:00:00.000Z',
      },
    ];

    const withinCooldown = evaluateAlertRules(rules, [SAMPLE_SOL], baseTime + 60_000);
    expect(withinCooldown.triggered).toHaveLength(0);

    const afterCooldown = evaluateAlertRules(rules, [SAMPLE_SOL], baseTime + 300_000);
    expect(afterCooldown.triggered).toHaveLength(1);
    expect(afterCooldown.triggered[0].rule.id).toBe('cooldown-rule');
  });

  it('serializes WidgetSnapshot with mandatory CoinGecko attribution and deepLink', () => {
    const snap = serializeWidgetSnapshot(SAMPLE_SOL);
    expect(snap).toEqual({
      symbol: 'SOL',
      name: 'Solana',
      priceUsd: 205.5,
      change24hPct: 8.75,
      updatedAt: '2026-12-05T12:00:00.000Z',
      attribution: COINGECKO_ATTRIBUTION,
      deepLink: 'seekerpulse://token/So11111111111111111111111111111111111111112',
    });

    const noMintItem: TokenPulseItem = { ...SAMPLE_SOL, mint: null, id: 'bonk' };
    expect(serializeWidgetSnapshot(noMintItem).deepLink).toBe('seekerpulse://token/bonk');
  });
});
