import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  ChartResponse,
  DataProvenanceStatus,
  OhlcvCandle,
  PulseResponse,
  TokenPulseItem,
  TokenQuoteDetail,
} from '../types/market';

export const DEFAULT_PROXY_BASE_URL =
  process.env.EXPO_PUBLIC_PROXY_BASE_URL || 'http://10.0.2.2:8787';
const PROXY_URL_STORAGE_KEY = '@seekerpulse/proxy_url';
const ATTRIBUTION = 'Data by CoinGecko API';

function normalize(value: string): string {
  const url = new URL(value.trim());
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Enter an HTTP or HTTPS proxy URL without credentials, query, or fragment.');
  }
  return url.toString().replace(/\/+$/, '');
}

export async function getProxyBaseUrl(): Promise<string> {
  const stored = await AsyncStorage.getItem(PROXY_URL_STORAGE_KEY);
  try {
    return normalize(stored ?? DEFAULT_PROXY_BASE_URL);
  } catch {
    return normalize(DEFAULT_PROXY_BASE_URL);
  }
}

export async function setProxyBaseUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(PROXY_URL_STORAGE_KEY, normalize(url));
}

class RateLimitError extends Error {}

function sanitizeClientError(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed.includes('{') || trimmed.includes('error_code')) {
    if (trimmed.includes('429')) {
      return 'CoinGecko/GeckoTerminal rate limit reached — retrying shortly.';
    }
    return fallback;
  }
  return trimmed;
}

async function request(path: string): Promise<{ statusCode: number; body: unknown }> {
  const base = await getProxyBaseUrl();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(base + path, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const body: unknown = await response.json().catch(() => null);
    if (response.status === 429) {
      const msg = sanitizeClientError(
        obj(body) ? body.error : null,
        'Proxy rate limit reached. Try again later.',
      );
      throw new RateLimitError(msg);
    }
    if (!response.ok) {
      const msg = sanitizeClientError(
        obj(body) ? body.error : null,
        `Proxy returned HTTP ${response.status}.`,
      );
      throw new Error(msg);
    }
    return { statusCode: response.status, body };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error('Proxy request timed out after 10 seconds.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nums = (v: unknown): v is number[] => Array.isArray(v) && v.every(num);
const date = (v: unknown): v is string => str(v) && Number.isFinite(Date.parse(v));
const isStatus = (v: unknown): v is DataProvenanceStatus =>
  v === 'live' || v === 'rate_limited' || v === 'error';

function isTokenPulseItem(v: unknown): v is TokenPulseItem {
  return (
    obj(v) &&
    str(v.id) &&
    str(v.symbol) &&
    str(v.name) &&
    (v.mint === null || str(v.mint)) &&
    (v.poolAddress == null || str(v.poolAddress)) &&
    num(v.priceUsd) &&
    ['priceChange24hPct', 'volume24hUsd', 'liquidityUsd', 'fdvUsd'].every(
      (k) => v[k] === null || v[k] === undefined || num(v[k]),
    ) &&
    (v.source === 'coingecko_markets' || v.source === 'geckoterminal_trending') &&
    ['imageUrl', 'dexName'].every((k) => v[k] == null || str(v[k])) &&
    Array.isArray(v.sparkline7d) &&
    nums(v.sparkline7d) &&
    date(v.fetchedAt)
  );
}

function buildFailure(error: unknown) {
  return {
    status: error instanceof RateLimitError ? ('rate_limited' as const) : ('error' as const),
    fetchedAt: new Date().toISOString(),
    error: error instanceof Error ? error.message : 'Proxy request failed.',
  };
}

function extractMessage(v: Obj): string | undefined {
  if (str(v.error)) return sanitizeClientError(v.error, 'The proxy reported a data error.');
  if (v.status === 'rate_limited') return 'Rate limited. Try again later.';
  if (v.status === 'error') return 'The proxy reported a data error.';
  return undefined;
}

export async function fetchPulse(): Promise<PulseResponse> {
  try {
    const { body: v } = await request('/api/pulse');
    if (
      !obj(v) ||
      !isStatus(v.status) ||
      !date(v.fetchedAt) ||
      !str(v.provenance) ||
      !(v.solPriceUsd === null || num(v.solPriceUsd)) ||
      !Array.isArray(v.items) ||
      !v.items.every(isTokenPulseItem)
    ) {
      throw new Error('Invalid pulse response from proxy.');
    }
    const provenance =
      v.cacheStatus === 'stale_fallback' && !v.provenance.includes('CACHED')
        ? `${v.provenance} (CACHED)`
        : v.provenance;
    return {
      status: v.status,
      fetchedAt: v.fetchedAt,
      provenance,
      attribution: ATTRIBUTION,
      solPriceUsd: v.solPriceUsd,
      items: v.items,
      error: extractMessage(v),
    };
  } catch (e) {
    return {
      ...buildFailure(e),
      provenance: e instanceof RateLimitError ? 'COINGECKO RATE LIMITED' : 'PROXY UNREACHABLE',
      attribution: ATTRIBUTION,
      solPriceUsd: null,
      items: [],
    };
  }
}

export async function fetchTokenByMint(mint: string): Promise<{
  status: DataProvenanceStatus;
  detail?: TokenQuoteDetail;
  error?: string;
  fetchedAt: string;
}> {
  try {
    const { body: v } = await request(`/api/token/${encodeURIComponent(mint)}`);
    if (
      !obj(v) ||
      !str(v.mint) ||
      !str(v.symbol) ||
      !str(v.name) ||
      !date(v.fetchedAt) ||
      !(v.priceUsd === null || num(v.priceUsd)) ||
      !(v.liquidityUsd === null || num(v.liquidityUsd)) ||
      !(v.fdvUsd === null || num(v.fdvUsd)) ||
      !(v.volume24hUsd === null || num(v.volume24hUsd)) ||
      !(v.topPoolAddress === null || str(v.topPoolAddress)) ||
      !(v.dexName === null || str(v.dexName)) ||
      !(
        v.riskLevel === 'SAFE' ||
        v.riskLevel === 'THIN_LIQUIDITY' ||
        v.riskLevel === 'HIGH_FDV_RISK' ||
        v.riskLevel === 'UNKNOWN'
      ) ||
      !Array.isArray(v.riskReasons) ||
      !v.riskReasons.every(str)
    ) {
      throw new Error('Invalid token detail response from proxy.');
    }

    const detail: TokenQuoteDetail = {
      mint: v.mint,
      symbol: v.symbol,
      name: v.name,
      priceUsd: v.priceUsd,
      liquidityUsd: v.liquidityUsd,
      fdvUsd: v.fdvUsd,
      volume24hUsd: v.volume24hUsd,
      topPoolAddress: v.topPoolAddress,
      dexName: v.dexName,
      poolPairLabel: str(v.poolPairLabel) ? v.poolPairLabel : null,
      chartTokenSide: v.chartTokenSide === 'quote' ? 'quote' : 'base',
      riskLevel: v.riskLevel,
      riskReasons: v.riskReasons,
      fetchedAt: v.fetchedAt,
      attribution: ATTRIBUTION,
    };

    return {
      status: 'live',
      fetchedAt: detail.fetchedAt,
      detail,
    };
  } catch (e) {
    return buildFailure(e);
  }
}

export async function fetchPoolChart(
  poolAddress: string,
  tokenSide: 'base' | 'quote' = 'base',
): Promise<ChartResponse> {
  try {
    const side = tokenSide === 'quote' ? 'quote' : 'base';
    const { body: v } = await request(
      `/api/chart/${encodeURIComponent(poolAddress)}?token=${side}`,
    );
    const isCandle = (x: unknown): x is OhlcvCandle =>
      obj(x) && ['timestamp', 'open', 'high', 'low', 'close', 'volume'].every((k) => num(x[k]));
    if (
      !obj(v) ||
      !isStatus(v.status) ||
      !date(v.fetchedAt) ||
      !Array.isArray(v.candles) ||
      !v.candles.every(isCandle)
    ) {
      throw new Error('Invalid chart response from proxy.');
    }
    return {
      poolAddress: str(v.poolAddress) ? v.poolAddress : poolAddress,
      chartTokenSide: v.chartTokenSide === 'quote' ? 'quote' : side,
      status: v.status,
      candles: v.candles,
      fetchedAt: v.fetchedAt,
      attribution: ATTRIBUTION,
      error: extractMessage(v),
    };
  } catch (e) {
    return {
      ...buildFailure(e),
      poolAddress,
      chartTokenSide: tokenSide === 'quote' ? 'quote' : 'base',
      candles: [],
      attribution: ATTRIBUTION,
    };
  }
}
