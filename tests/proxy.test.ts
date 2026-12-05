import { describe, expect, it } from 'vitest';
import {
  normalizeTokenDetail,
  sanitizeUpstreamError,
  withCache,
} from '@/proxy/server.mjs';

describe('proxy server resilience & pool verification', () => {
  it('sanitizes upstream HTTP 429 and 5xx errors without exposing raw upstream JSON', () => {
    const rateLimitMsg = sanitizeUpstreamError(429, 15);
    expect(rateLimitMsg).toContain('rate limit');
    expect(rateLimitMsg).toContain('15s');
    expect(rateLimitMsg).not.toContain('{');

    const serverErrMsg = sanitizeUpstreamError(503);
    expect(serverErrMsg).toContain('503');
    expect(serverErrMsg).not.toContain('{');
  });

  it('omits topPoolAddress and chartTokenSide when no included pool matches the mint', () => {
    const TARGET_MINT = 'So11111111111111111111111111111111111111112';
    const OTHER_A = '4ZVn4snoK4vRXEKMomC7Tk3TaRMR3E4DjDF9gLBXu1VJ';
    const OTHER_B = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

    const detail = normalizeTokenDetail(
      TARGET_MINT,
      {
        data: {
          attributes: {
            symbol: 'SOL',
            name: 'Wrapped SOL',
            price_usd: '55.34',
            total_reserve_in_usd: '12500000',
          },
        },
        included: [
          {
            id: 'solana_UnmatchedPool',
            type: 'pool',
            attributes: {
              address: 'UnmatchedPool111111111111111111111111111111',
              name: 'OTHER / USDC',
              reserve_in_usd: '9999999',
              base_token_price_usd: '999.00',
            },
            relationships: {
              base_token: { data: { id: `solana_${OTHER_A}` } },
              quote_token: { data: { id: `solana_${OTHER_B}` } },
              dex: { data: { id: 'orca' } },
            },
          },
        ],
      },
      '2026-12-05T15:00:00.000Z',
    );

    expect(detail.topPoolAddress).toBeNull();
    expect(detail.chartTokenSide).toBeNull();
    expect(detail.poolPairLabel).toBeNull();
  });

  it('serves bounded stale fallback preserving original fetchedAt on 429 and coalesces concurrent calls', async () => {
    const cacheMap = new Map();
    const inFlightMap = new Map();
    let now = 1_000_000;
    let calls = 0;

    const first = await withCache(
      'pulse-test',
      async () => {
        calls += 1;
        return {
          httpStatus: 200,
          body: { status: 'live', fetchedAt: '2026-12-05T14:55:00.000Z', items: [] },
        };
      },
      { cacheMap, inFlightMap, nowFn: () => now, ttlMs: 60_000, staleMaxMs: 600_000 },
    );
    expect(first.httpStatus).toBe(200);
    expect(calls).toBe(1);

    // Advance past fresh TTL but inside staleMaxMs, then simulate 429
    now += 90_000;
    const [r1, r2] = await Promise.all([
      withCache(
        'pulse-test',
        async () => {
          calls += 1;
          await new Promise((r) => setTimeout(r, 10));
          return { httpStatus: 429, body: { error: 'Rate limit reached' } };
        },
        { cacheMap, inFlightMap, nowFn: () => now, ttlMs: 60_000, staleMaxMs: 600_000 },
      ),
      withCache(
        'pulse-test',
        async () => {
          calls += 1;
          return { httpStatus: 429, body: { error: 'Rate limit reached' } };
        },
        { cacheMap, inFlightMap, nowFn: () => now, ttlMs: 60_000, staleMaxMs: 600_000 },
      ),
    ]);

    expect(calls).toBe(2); // Coalesced concurrent identical requests
    expect(r1.httpStatus).toBe(200);
    expect(r2.httpStatus).toBe(200);
    expect(r1.body.cacheStatus).toBe('stale_fallback');
    expect(r1.body.fetchedAt).toBe('2026-12-05T14:55:00.000Z');
  });
});
