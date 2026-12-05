import http from 'node:http';
import path from 'node:path';
import { URL, pathToFileURL } from 'node:url';

const ATTRIBUTION = 'Data by CoinGecko API';
const CACHE_TTL_MS = 60_000;
const STALE_FALLBACK_MAX_MS = 600_000;
const FETCH_TIMEOUT_MS = 10_000;
const GECKOTERMINAL_BASE = 'https://api.geckoterminal.com/api/v2';

const KNOWN_SOLANA_MINTS = new Map([
  ['solana', 'So11111111111111111111111111111111111111112'],
  ['wrapped-solana', 'So11111111111111111111111111111111111111112'],
  ['usd-coin', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
  ['tether', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'],
  ['jupiter-exchange-solana', 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'],
  ['bonk', 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'],
  ['dogwifcoin', 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'],
  ['pyth-network', 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3'],
  ['jito-governance-token', 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL'],
  ['raydium', '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R'],
  ['orca', 'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE'],
  ['render-token', 'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof'],
  ['helium', 'hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux'],
  ['seeker', 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'],
]);

const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const CANONICAL_USD_QUOTES = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);
const BASE58_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const responseCache = new Map();
const inFlightRequests = new Map();

/**
 * @param {number} statusCode
 * @param {number | null} [retryAfterSeconds=null]
 */
export function sanitizeUpstreamError(statusCode, retryAfterSeconds = null) {
  if (statusCode === 429) {
    return retryAfterSeconds
      ? `Upstream CoinGecko/GeckoTerminal rate limit reached — retry after ${retryAfterSeconds}s.`
      : 'Upstream CoinGecko/GeckoTerminal rate limit reached — retrying shortly.';
  }
  if (statusCode === 404) {
    return 'Token or pool not found on upstream Solana index.';
  }
  if (statusCode === 400) {
    return 'Invalid request parameter for upstream Solana feed.';
  }
  if (statusCode >= 500) {
    return `Upstream market feed temporarily unavailable (HTTP ${statusCode}).`;
  }
  return `Upstream market feed returned HTTP ${statusCode}.`;
}

function getCorsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Content-Type': 'application/json; charset=utf-8',
  };
}

function getCoinGeckoConfig(env = process.env) {
  const apiKey = (env.COINGECKO_API_KEY || '').trim();
  const tier = (env.COINGECKO_API_TIER || 'demo').trim().toLowerCase() === 'pro' ? 'pro' : 'demo';
  if (!apiKey) {
    return {
      baseUrl: 'https://api.coingecko.com/api/v3',
      headers: { Accept: 'application/json' },
      hasApiKey: false,
      tier: 'public',
    };
  }
  if (tier === 'pro') {
    return {
      baseUrl: 'https://pro-api.coingecko.com/api/v3',
      headers: { Accept: 'application/json', 'x-cg-pro-api-key': apiKey },
      hasApiKey: true,
      tier: 'pro',
    };
  }
  return {
    baseUrl: 'https://api.coingecko.com/api/v3',
    headers: { Accept: 'application/json', 'x-cg-demo-api-key': apiKey },
    hasApiKey: true,
    tier: 'demo',
  };
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function assessLiquidityRisk(liquidityUsd, fdvUsd) {
  if (liquidityUsd === null || !Number.isFinite(liquidityUsd)) {
    return {
      riskLevel: 'UNKNOWN',
      riskReasons: ['Pool liquidity data unavailable from upstream DEX feed.'],
    };
  }
  if (liquidityUsd < 25_000) {
    return {
      riskLevel: 'THIN_LIQUIDITY',
      riskReasons: [`Liquidity ($${Math.round(liquidityUsd).toLocaleString('en-US')}) is below $25,000 threshold.`],
    };
  }
  if (fdvUsd !== null && Number.isFinite(fdvUsd) && liquidityUsd > 0 && fdvUsd / liquidityUsd > 80) {
    const ratio = (fdvUsd / liquidityUsd).toFixed(1);
    return {
      riskLevel: 'HIGH_FDV_RISK',
      riskReasons: [`FDV-to-liquidity ratio (${ratio}x) exceeds 80x safety threshold.`],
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

async function fetchJson(url, headers = { Accept: 'application/json' }) {
  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    const retryAfterHeader = res.headers?.get?.('retry-after');
    const retryAfterNum = retryAfterHeader ? Number(retryAfterHeader) : null;
    const retryAfterSeconds =
      retryAfterNum !== null && Number.isFinite(retryAfterNum) && retryAfterNum > 0
        ? Math.ceil(retryAfterNum)
        : null;
    await res.text().catch(() => '');
    const err = new Error(sanitizeUpstreamError(res.status, retryAfterSeconds));
    err.statusCode = res.status;
    err.retryAfterSeconds = retryAfterSeconds;
    throw err;
  }
  return res.json();
}

function stripNetworkPrefix(id) {
  if (typeof id !== 'string') return null;
  return id.startsWith('solana_') ? id.slice('solana_'.length) : id;
}

function normalizeCoinGeckoMarkets(rows, fetchedAt) {
  if (!Array.isArray(rows)) return [];
  const items = [];
  for (const row of rows) {
    const priceUsd = toFiniteNumber(row?.current_price);
    if (priceUsd === null) continue;
    const id = String(row.id || '');
    const symbol = String(row.symbol || '').toUpperCase();
    const sparkRaw = Array.isArray(row?.sparkline_in_7d?.price) ? row.sparkline_in_7d.price : [];
    const sparkline7d = sparkRaw.filter((v) => typeof v === 'number' && Number.isFinite(v));
    items.push({
      id,
      symbol,
      name: String(row.name || symbol || id),
      mint: KNOWN_SOLANA_MINTS.get(id) ?? null,
      poolAddress: null,
      priceUsd,
      priceChange24hPct: toFiniteNumber(row?.price_change_percentage_24h),
      volume24hUsd: toFiniteNumber(row?.total_volume),
      liquidityUsd: null,
      fdvUsd: toFiniteNumber(row?.fully_diluted_valuation),
      sparkline7d,
      source: 'coingecko_markets',
      imageUrl: typeof row?.image === 'string' ? row.image : null,
      dexName: null,
      fetchedAt,
    });
  }
  return items;
}

function normalizeTrendingPools(payload, fetchedAt) {
  const pools = Array.isArray(payload?.data) ? payload.data : [];
  const included = Array.isArray(payload?.included) ? payload.included : [];
  const tokenMap = new Map();
  const dexMap = new Map();

  for (const inc of included) {
    if (inc?.type === 'token' && inc?.id) {
      tokenMap.set(inc.id, inc.attributes || {});
    } else if (inc?.type === 'dex' && inc?.id) {
      dexMap.set(inc.id, inc.attributes?.name || inc.id);
    }
  }

  const items = [];
  for (const pool of pools) {
    const attrs = pool?.attributes || {};
    const priceUsd = toFiniteNumber(attrs.base_token_price_usd);
    if (priceUsd === null) continue;

    const baseTokenRelId = pool?.relationships?.base_token?.data?.id || null;
    const dexRelId = pool?.relationships?.dex?.data?.id || null;
    const tokenAttrs = baseTokenRelId ? tokenMap.get(baseTokenRelId) : null;

    const poolAddress = attrs.address || stripNetworkPrefix(pool?.id);
    const mint = tokenAttrs?.address || stripNetworkPrefix(baseTokenRelId);
    const rawName = String(tokenAttrs?.name || attrs.name || 'Unknown Pool');
    const symbol = String(
      tokenAttrs?.symbol || rawName.split('/')[0]?.trim() || 'TOKEN',
    ).toUpperCase();

    items.push({
      id: mint || poolAddress || String(pool?.id || symbol),
      symbol,
      name: rawName,
      mint: mint || null,
      poolAddress: poolAddress || null,
      priceUsd,
      priceChange24hPct: toFiniteNumber(attrs?.price_change_percentage?.h24),
      volume24hUsd: toFiniteNumber(attrs?.volume_usd?.h24),
      liquidityUsd: toFiniteNumber(attrs?.reserve_in_usd),
      fdvUsd: toFiniteNumber(attrs?.fdv_usd ?? attrs?.market_cap_usd),
      sparkline7d: [],
      source: 'geckoterminal_trending',
      imageUrl: typeof tokenAttrs?.image_url === 'string' ? tokenAttrs.image_url : null,
      dexName: dexRelId ? dexMap.get(dexRelId) || dexRelId : null,
      poolPairLabel: attrs.name || null,
      chartTokenSide: 'base',
      fetchedAt,
    });
  }
  return items;
}

export function selectPreferredPool(mint, pools) {
  const candidates = [];
  for (const p of pools) {
    const attrs = p?.attributes || {};
    const baseMint = stripNetworkPrefix(p?.relationships?.base_token?.data?.id);
    const quoteMint = stripNetworkPrefix(p?.relationships?.quote_token?.data?.id);
    const isBase = baseMint === mint;
    const isQuote = quoteMint === mint;
    if (!isBase && !isQuote) continue;

    const counterMint = isBase ? quoteMint : baseMint;
    const isStableCounter = Boolean(counterMint && CANONICAL_USD_QUOTES.has(counterMint));
    const tier = isBase && isStableCounter ? 3 : isStableCounter ? 2 : isBase ? 1 : 0;
    const reserve = toFiniteNumber(attrs.reserve_in_usd) ?? 0;
    candidates.push({
      pool: p,
      tier,
      reserve,
      chartTokenSide: isBase ? 'base' : 'quote',
      poolPairLabel: attrs.name || null,
    });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (b.tier !== a.tier ? b.tier - a.tier : b.reserve - a.reserve));
  return candidates[0];
}

export function normalizeTokenDetail(mint, payload, fetchedAt) {
  const tokenData = payload?.data;
  const attrs = tokenData?.attributes || {};
  const included = Array.isArray(payload?.included) ? payload.included : [];
  const pools = included.filter((item) => item?.type === 'pool');

  const selected = selectPreferredPool(mint, pools);
  const topPool = selected?.pool ?? null;
  const chartTokenSide = selected?.chartTokenSide ?? null;
  const poolPairLabel = selected?.poolPairLabel ?? null;

  const topPoolAttrs = topPool?.attributes || {};
  const poolSidePrice =
    chartTokenSide === 'quote' ? topPoolAttrs.quote_token_price_usd : topPoolAttrs.base_token_price_usd;
  const priceUsd = toFiniteNumber(attrs.price_usd ?? poolSidePrice);
  const liquidityUsd = toFiniteNumber(
    topPoolAttrs.reserve_in_usd ?? attrs.total_reserve_in_usd,
  );
  const fdvUsd = toFiniteNumber(attrs.fdv_usd ?? topPoolAttrs.fdv_usd);
  const volume24hUsd = toFiniteNumber(
    attrs?.volume_usd?.h24 ?? topPoolAttrs?.volume_usd?.h24,
  );
  const topPoolAddress = topPool
    ? topPoolAttrs.address || stripNetworkPrefix(topPool?.id) || null
    : null;
  const dexName = topPool?.relationships?.dex?.data?.id || null;

  const { riskLevel, riskReasons } = assessLiquidityRisk(liquidityUsd, fdvUsd);

  return {
    mint,
    symbol: String(attrs.symbol || 'UNKNOWN').toUpperCase(),
    name: String(attrs.name || attrs.symbol || mint),
    priceUsd,
    liquidityUsd,
    fdvUsd,
    volume24hUsd,
    topPoolAddress,
    dexName,
    poolPairLabel,
    chartTokenSide,
    riskLevel,
    riskReasons,
    fetchedAt,
    attribution: ATTRIBUTION,
  };
}

function mergePulseItems(cgItems, gtItems) {
  const byKey = new Map();
  const gtByMint = new Map();

  for (const gt of gtItems) {
    if (gt.mint && !gtByMint.has(gt.mint)) gtByMint.set(gt.mint, gt);
  }

  for (const cg of cgItems) {
    const matchedGt = cg.mint ? gtByMint.get(cg.mint) : null;
    const merged = matchedGt
      ? {
          ...cg,
          mint: cg.mint || matchedGt.mint,
          poolAddress: matchedGt.poolAddress,
          liquidityUsd: matchedGt.liquidityUsd ?? cg.liquidityUsd,
          fdvUsd: cg.fdvUsd ?? matchedGt.fdvUsd,
          dexName: matchedGt.dexName ?? cg.dexName,
          poolPairLabel: matchedGt.poolPairLabel ?? null,
          chartTokenSide: matchedGt.chartTokenSide ?? 'base',
        }
      : cg;
    byKey.set(merged.mint || merged.id, merged);
  }

  for (const gt of gtItems) {
    const key = gt.mint || gt.id;
    if (!byKey.has(key)) {
      byKey.set(key, gt);
    }
  }

  return Array.from(byKey.values());
}

export async function buildPulsePayload(env = process.env) {
  const fetchedAt = new Date().toISOString();
  const cg = getCoinGeckoConfig(env);
  const cgUrl = `${cg.baseUrl}/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=25&page=1&sparkline=true`;
  const gtUrl = `${GECKOTERMINAL_BASE}/networks/solana/trending_pools?page=1&include=base_token,dex`;

  const [cgRes, gtRes] = await Promise.allSettled([
    fetchJson(cgUrl, cg.headers),
    fetchJson(gtUrl, { Accept: 'application/json' }),
  ]);

  const cgItems =
    cgRes.status === 'fulfilled' ? normalizeCoinGeckoMarkets(cgRes.value, fetchedAt) : [];
  const gtItems =
    gtRes.status === 'fulfilled' ? normalizeTrendingPools(gtRes.value, fetchedAt) : [];

  let items = mergePulseItems(cgItems, gtItems);

  // Best-effort live SKR lookup if not already present (never fabricated)
  const hasSkr = items.some((it) => it.mint === SKR_MINT || it.symbol === 'SKR');
  if (!hasSkr && items.length > 0) {
    try {
      const skrPayload = await fetchJson(
        `${GECKOTERMINAL_BASE}/networks/solana/tokens/${SKR_MINT}?include=top_pools`,
        { Accept: 'application/json' },
      );
      const skrDetail = normalizeTokenDetail(SKR_MINT, skrPayload, fetchedAt);
      if (skrDetail.priceUsd !== null) {
        items.push({
          id: SKR_MINT,
          symbol: skrDetail.symbol,
          name: skrDetail.name,
          mint: SKR_MINT,
          poolAddress: skrDetail.topPoolAddress,
          priceUsd: skrDetail.priceUsd,
          priceChange24hPct: null,
          volume24hUsd: skrDetail.volume24hUsd,
          liquidityUsd: skrDetail.liquidityUsd,
          fdvUsd: skrDetail.fdvUsd,
          sparkline7d: [],
          source: 'geckoterminal_trending',
          imageUrl: null,
          dexName: skrDetail.dexName,
          fetchedAt,
        });
      }
    } catch {
      // SKR unavailable upstream — omit cleanly rather than fabricating
    }
  }

  if (items.length === 0) {
    const errors = [cgRes, gtRes]
      .filter((r) => r.status === 'rejected')
      .map((r) => r.reason);
    const isRateLimited = errors.some((e) => e?.statusCode === 429);
    const message =
      errors.map((e) => e?.message || String(e)).join(' | ') ||
      'No live Solana market items returned by upstream APIs.';

    return {
      httpStatus: isRateLimited ? 429 : 502,
      body: {
        status: isRateLimited ? 'rate_limited' : 'error',
        provenance: 'none',
        attribution: ATTRIBUTION,
        fetchedAt,
        solPriceUsd: null,
        items: [],
        error: message,
      },
    };
  }

  const solItem = items.find(
    (it) => it.id === 'solana' || it.symbol === 'SOL' || it.mint === KNOWN_SOLANA_MINTS.get('solana'),
  );
  const sources = [];
  if (cgItems.length > 0) sources.push(`coingecko(${cg.tier})`);
  if (gtItems.length > 0) sources.push('geckoterminal');

  return {
    httpStatus: 200,
    body: {
      status: 'live',
      provenance: sources.join('+'),
      attribution: ATTRIBUTION,
      fetchedAt,
      solPriceUsd: solItem ? solItem.priceUsd : null,
      items,
    },
  };
}

export async function buildTokenDetailPayload(mint) {
  const fetchedAt = new Date().toISOString();
  if (!BASE58_MINT_RE.test(mint)) {
    return {
      httpStatus: 400,
      body: {
        error: 'Invalid Solana mint address format.',
        attribution: ATTRIBUTION,
        fetchedAt,
      },
    };
  }

  try {
    const payload = await fetchJson(
      `${GECKOTERMINAL_BASE}/networks/solana/tokens/${encodeURIComponent(mint)}?include=top_pools`,
      { Accept: 'application/json' },
    );
    if (!payload?.data) {
      return {
        httpStatus: 404,
        body: {
          error: 'Token mint not found on GeckoTerminal Solana index.',
          attribution: ATTRIBUTION,
          fetchedAt,
        },
      };
    }
    return {
      httpStatus: 200,
      body: normalizeTokenDetail(mint, payload, fetchedAt),
    };
  } catch (err) {
    const code = err?.statusCode === 429 ? 429 : err?.statusCode === 404 ? 404 : 502;
    return {
      httpStatus: code,
      body: {
        error: err?.message || 'Failed to fetch token metadata from GeckoTerminal.',
        attribution: ATTRIBUTION,
        fetchedAt,
      },
    };
  }
}

export async function buildChartPayload(poolAddress, tokenSide = 'base') {
  const side = tokenSide === 'quote' ? 'quote' : 'base';
  const fetchedAt = new Date().toISOString();
  if (!BASE58_MINT_RE.test(poolAddress)) {
    return {
      httpStatus: 400,
      body: {
        status: 'error',
        poolAddress,
        chartTokenSide: side,
        candles: [],
        fetchedAt,
        attribution: ATTRIBUTION,
        error: 'Invalid Solana pool address format.',
      },
    };
  }

  try {
    const payload = await fetchJson(
      `${GECKOTERMINAL_BASE}/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/hour?aggregate=1&limit=48&currency=usd&token=${side}`,
      { Accept: 'application/json' },
    );
    const rawList = payload?.data?.attributes?.ohlcv_list;
    const candles = Array.isArray(rawList)
      ? rawList
          .map((row) => ({
            timestamp: Number(row[0]),
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volume: Number(row[5]),
          }))
          .filter(
            (c) =>
              Number.isFinite(c.timestamp) &&
              Number.isFinite(c.open) &&
              Number.isFinite(c.high) &&
              Number.isFinite(c.low) &&
              Number.isFinite(c.close) &&
              Number.isFinite(c.volume),
          )
          .sort((a, b) => a.timestamp - b.timestamp)
      : [];

    return {
      httpStatus: 200,
      body: {
        status: 'live',
        poolAddress,
        chartTokenSide: side,
        candles,
        fetchedAt,
        attribution: ATTRIBUTION,
      },
    };
  } catch (err) {
    const isRateLimited = err?.statusCode === 429;
    return {
      httpStatus: isRateLimited ? 429 : 502,
      body: {
        status: isRateLimited ? 'rate_limited' : 'error',
        poolAddress,
        chartTokenSide: side,
        candles: [],
        fetchedAt,
        attribution: ATTRIBUTION,
        error: err?.message || 'Failed to fetch OHLCV chart data.',
      },
    };
  }
}

export async function withCache(cacheKey, producer, options = {}) {
  const cacheMap = options.cacheMap ?? responseCache;
  const inFlightMap = options.inFlightMap ?? inFlightRequests;
  const nowFn = options.nowFn ?? Date.now;
  const ttlMs = options.ttlMs ?? CACHE_TTL_MS;
  const staleMaxMs = options.staleMaxMs ?? STALE_FALLBACK_MAX_MS;

  const now = nowFn();
  const cached = cacheMap.get(cacheKey);
  if (cached && now - cached.storedAt < ttlMs) {
    return cached.result;
  }

  let pending = inFlightMap.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      try {
        const result = await producer();
        const completedAt = nowFn();
        if (result.httpStatus === 200) {
          cacheMap.set(cacheKey, { storedAt: completedAt, result });
          return result;
        }
        const staleEntry = cacheMap.get(cacheKey);
        if (
          (result.httpStatus === 429 || result.httpStatus >= 500) &&
          staleEntry &&
          completedAt - staleEntry.storedAt < staleMaxMs
        ) {
          return {
            httpStatus: 200,
            body: {
              ...staleEntry.result.body,
              cacheStatus: 'stale_fallback',
            },
          };
        }
        return result;
      } finally {
        inFlightMap.delete(cacheKey);
      }
    })();
    inFlightMap.set(cacheKey, pending);
  }

  return pending;
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, getCorsHeaders());
  res.end(JSON.stringify(payload));
}

export async function handleRequest(req, res, env = process.env) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, getCorsHeaders());
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed', attribution: ATTRIBUTION });
    return;
  }

  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const pathname = parsedUrl.pathname;

  if (pathname === '/health') {
    const cg = getCoinGeckoConfig(env);
    sendJson(res, 200, {
      ok: true,
      service: 'seekerpulse-proxy',
      hasApiKey: cg.hasApiKey,
      tier: cg.tier,
      attribution: ATTRIBUTION,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  if (pathname === '/api/pulse') {
    const result = await withCache('pulse', () => buildPulsePayload(env));
    sendJson(res, result.httpStatus, result.body);
    return;
  }

  if (pathname.startsWith('/api/token/')) {
    const mint = decodeURIComponent(pathname.slice('/api/token/'.length));
    const result = await withCache(`token:${mint}`, () => buildTokenDetailPayload(mint));
    sendJson(res, result.httpStatus, result.body);
    return;
  }

  if (pathname.startsWith('/api/chart/')) {
    const poolAddress = decodeURIComponent(pathname.slice('/api/chart/'.length));
    const side = parsedUrl.searchParams.get('token') === 'quote' ? 'quote' : 'base';
    const result = await withCache(`chart:${poolAddress}:${side}`, () =>
      buildChartPayload(poolAddress, side),
    );
    sendJson(res, result.httpStatus, result.body);
    return;
  }

  sendJson(res, 404, { error: 'Not found', attribution: ATTRIBUTION });
}

export function startServer(port = Number(process.env.PORT || 8787)) {
  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      sendJson(res, 500, {
        error: err?.message || 'Internal proxy error',
        attribution: ATTRIBUTION,
      });
    });
  });

  server.listen(port, '0.0.0.0', () => {
    const cg = getCoinGeckoConfig(process.env);
    console.log(
      `[seekerpulse-proxy] listening on http://0.0.0.0:${port} (tier=${cg.tier}, hasApiKey=${cg.hasApiKey}) — ${ATTRIBUTION}`,
    );
  });
  return server;
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  startServer();
}
