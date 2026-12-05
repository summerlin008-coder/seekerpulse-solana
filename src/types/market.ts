export type DataProvenanceStatus = 'live' | 'rate_limited' | 'error';

export interface TokenPulseItem {
  id: string;
  symbol: string;
  name: string;
  mint: string | null;
  poolAddress: string | null;
  priceUsd: number;
  priceChange24hPct: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  fdvUsd: number | null;
  sparkline7d: number[];
  source: 'coingecko_markets' | 'geckoterminal_trending';
  imageUrl?: string | null;
  dexName?: string | null;
  poolPairLabel?: string | null;
  chartTokenSide?: 'base' | 'quote' | null;
  fetchedAt: string;
}

export interface PulseResponse {
  status: DataProvenanceStatus;
  provenance: string;
  attribution: string;
  fetchedAt: string;
  solPriceUsd: number | null;
  items: TokenPulseItem[];
  error?: string;
}

export interface TokenQuoteDetail {
  mint: string;
  symbol: string;
  name: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  topPoolAddress: string | null;
  dexName: string | null;
  poolPairLabel?: string | null;
  chartTokenSide?: 'base' | 'quote' | null;
  riskLevel: 'SAFE' | 'THIN_LIQUIDITY' | 'HIGH_FDV_RISK' | 'UNKNOWN';
  riskReasons: string[];
  fetchedAt: string;
  attribution: string;
}

export interface OhlcvCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ChartResponse {
  status: DataProvenanceStatus;
  poolAddress: string;
  chartTokenSide?: 'base' | 'quote';
  poolPairLabel?: string | null;
  candles: OhlcvCandle[];
  fetchedAt: string;
  attribution: string;
  error?: string;
}

export interface SolanaPayRequest {
  kind: 'solana_pay' | 'address';
  recipient: string;
  amount?: number;
  splToken?: string;
  reference?: string[];
  label?: string;
  message?: string;
  memo?: string;
  raw: string;
}

export interface PriceAlertRule {
  id: string;
  symbol: string;
  mintOrId: string;
  condition: 'above' | 'below' | 'pct_move_24h';
  threshold: number;
  enabled: boolean;
  cooldownMs: number;
  lastTriggeredAt?: number;
  createdAt: string;
}

export interface SeekerStatus {
  connected: boolean;
  cluster: string;
  address: string | null;
  solBalance: number | null;
  hasSeekerGenesisToken: boolean;
  sgtMintCount: number;
  skrBalance: number | null;
  checkedAt: string | null;
  note: string;
}

export interface WidgetSnapshot {
  symbol: string;
  name: string;
  priceUsd: number;
  change24hPct: number | null;
  updatedAt: string;
  attribution: string;
  deepLink: string;
}
