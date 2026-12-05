import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import QRCode from 'react-qr-code';
import * as Haptics from 'expo-haptics';
import Clipboard from '@react-native-clipboard/clipboard';
import { Ionicons } from '@expo/vector-icons';

import { COLORS, RADII, SPACING, TYPOGRAPHY, tabularNums } from '../theme/tokens';
import { fetchPoolChart, fetchPulse, fetchTokenByMint } from '../services/proxyClient';
import { pinTokenToWidget } from '../services/widgetBridge';
import { AttributionFooter } from '../components/AttributionFooter';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { SparklineChart } from '../components/SparklineChart';
import type {
  ChartResponse,
  DataProvenanceStatus,
  OhlcvCandle,
  TokenPulseItem,
  TokenQuoteDetail,
} from '../types/market';
import {
  assessLiquidityRisk,
  formatPct,
  formatUsd,
  usdToTokenAmount,
} from '../engine/quoteEngine';

export type TokenDetailScreenProps = {
  item?: TokenPulseItem;
  token?: TokenPulseItem;
  tokenIdOrMint?: string;
  onBack: () => void;
  onSetAlert?: (item: TokenPulseItem) => void;
  onPinToWidget?: (item: TokenPulseItem) => void;
  onQuickPay?: (item: TokenPulseItem) => void;
};

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function readCandles(chart: ChartResponse | null): OhlcvCandle[] {
  if (!Array.isArray(chart?.candles)) return [];
  const candles = chart.candles
    .map((c) => ({
      ...c,
      timestamp: c.timestamp < 1e12 ? c.timestamp * 1000 : c.timestamp,
    }))
    .filter(
      (c) =>
        finite(c.timestamp) &&
        finite(c.high) &&
        finite(c.low) &&
        finite(c.close) &&
        finite(c.volume),
    )
    .sort((a, b) => a.timestamp - b.timestamp);
  const end = candles[candles.length - 1]?.timestamp ?? 0;
  return candles.filter((c) => c.timestamp > end - 48 * 3600_000);
}

const money = (value: unknown) => (finite(value) ? formatUsd(value) : 'Unavailable');

function formatFriendlyError(raw: string | null): string {
  if (!raw) return 'Upstream market feed temporarily unavailable.';
  if (raw.includes('{') || raw.includes('error_code') || raw.includes('429')) {
    return 'CoinGecko/GeckoTerminal rate limit reached — retrying shortly.';
  }
  return raw;
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.secondary}>{label}</Text>
      <Text style={styles.number}>{value}</Text>
    </View>
  );
}

function Action({ label, run }: { label: string; run?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={!run}
      onPress={run}
      style={({ pressed }) => [styles.action, (!run || pressed) && styles.disabled]}
    >
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

export function TokenDetailScreen(props: TokenDetailScreenProps) {
  const initialItem = props.token ?? props.item ?? null;
  const key = `${initialItem?.id ?? props.tokenIdOrMint ?? 'unknown'}:${initialItem?.poolAddress ?? ''}`;
  return <Detail key={key} {...props} initialItem={initialItem} />;
}

function Detail({
  initialItem,
  tokenIdOrMint,
  onBack,
  onSetAlert,
  onPinToWidget,
  onQuickPay,
}: TokenDetailScreenProps & { initialItem: TokenPulseItem | null }) {
  const [resolvedItem, setResolvedItem] = useState<TokenPulseItem | null>(initialItem);
  const [quoteDetail, setQuoteDetail] = useState<TokenQuoteDetail | null>(null);
  const [status, setStatus] = useState<DataProvenanceStatus>('live');
  const [fetchedAt, setFetchedAt] = useState<string | null>(initialItem?.fetchedAt ?? null);
  const [chart, setChart] = useState<ChartResponse | null>(null);
  const [chartLoading, setChartLoading] = useState(Boolean(initialItem?.poolAddress));
  const [chartError, setChartError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [resolving, setResolving] = useState(!initialItem);
  const [attempt, setAttempt] = useState(0);
  const [chartWidth, setChartWidth] = useState(0);
  const [usd, setUsd] = useState('100');
  const [copied, setCopied] = useState(false);
  const [pinnedNotice, setPinnedNotice] = useState(false);

  const mintToQuery = resolvedItem?.mint ?? initialItem?.mint ?? tokenIdOrMint ?? null;

  useEffect(() => {
    let active = true;
    if (initialItem || !tokenIdOrMint) return () => { active = false; };
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      setResolving(true);
      const pulse = await fetchPulse();
      if (!active) return;
      const match = pulse.items.find(
        (it) =>
          it.mint === tokenIdOrMint ||
          it.id === tokenIdOrMint ||
          it.id.toLowerCase() === tokenIdOrMint.toLowerCase(),
      );
      if (match) {
        setResolvedItem(match);
        setStatus(pulse.status);
        setFetchedAt(pulse.fetchedAt);
        setResolving(false);
        return;
      }
      const res = await fetchTokenByMint(tokenIdOrMint);
      if (!active) return;
      setStatus(res.status);
      setFetchedAt(res.fetchedAt);
      if (res.detail) {
        setQuoteDetail(res.detail);
        setResolvedItem({
          id: res.detail.mint,
          symbol: res.detail.symbol,
          name: res.detail.name,
          mint: res.detail.mint,
          poolAddress: res.detail.topPoolAddress,
          priceUsd: res.detail.priceUsd ?? Number.NaN,
          priceChange24hPct: null,
          volume24hUsd: res.detail.volume24hUsd,
          liquidityUsd: res.detail.liquidityUsd,
          fdvUsd: res.detail.fdvUsd,
          sparkline7d: [],
          source: 'geckoterminal_trending',
          dexName: res.detail.dexName,
          poolPairLabel: res.detail.poolPairLabel ?? null,
          chartTokenSide: res.detail.chartTokenSide ?? null,
          fetchedAt: res.detail.fetchedAt,
        });
      } else if (res.error) {
        setRefreshError(formatFriendlyError(res.error));
      }
      setResolving(false);
    })();
    return () => {
      active = false;
    };
  }, [initialItem, tokenIdOrMint]);

  useEffect(() => {
    let active = true;
    if (!mintToQuery || mintToQuery.length < 32) return () => { active = false; };
    void fetchTokenByMint(mintToQuery).then((result) => {
      if (!active) return;
      setStatus(result.status);
      setFetchedAt(result.fetchedAt);
      if (result.detail) {
        setQuoteDetail(result.detail);
        setRefreshError(null);
      } else if (result.error) {
        setRefreshError(formatFriendlyError(result.error));
      }
    });
    return () => {
      active = false;
    };
  }, [mintToQuery, attempt]);

  const poolAddress = quoteDetail
    ? quoteDetail.topPoolAddress
    : resolvedItem?.poolAddress ?? null;
  const chartTokenSide = quoteDetail
    ? quoteDetail.chartTokenSide ?? null
    : resolvedItem?.chartTokenSide ?? 'base';
  const poolPairLabel = quoteDetail
    ? quoteDetail.poolPairLabel ?? null
    : resolvedItem?.poolPairLabel ?? null;

  useEffect(() => {
    let active = true;
    if (!poolAddress || !chartTokenSide) {
      void Promise.resolve().then(() => {
        if (active) setChartLoading(false);
      });
      return () => {
        active = false;
      };
    }
    void Promise.resolve().then(() => {
      if (!active) return;
      setChartLoading(true);
      setChartError(null);
    });
    void fetchPoolChart(poolAddress, chartTokenSide)
      .then((result) => {
        if (!active) return;
        setChart(result);
        if (result.status === 'error' || result.status === 'rate_limited') {
          setChartError(formatFriendlyError(result.error ?? 'Could not load 48h pool chart.'));
        }
        if (!mintToQuery) {
          setStatus(result.status);
          setFetchedAt(result.fetchedAt);
        }
      })
      .finally(() => {
        if (active) setChartLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mintToQuery, poolAddress, chartTokenSide, attempt]);

  if (resolving && !resolvedItem) {
    return (
      <View style={styles.container}>
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.accent} />
          <Text style={styles.secondary}>Loading token quote…</Text>
        </View>
        <AttributionFooter />
      </View>
    );
  }

  if (!resolvedItem) {
    return (
      <View style={styles.container}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={24} color={COLORS.textPrimary} />
          </Pressable>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Token not found</Text>
            <Text style={styles.secondary}>
              {refreshError ?? 'Could not resolve this token from the live CoinGecko/GeckoTerminal proxy.'}
            </Text>
            <Action label="Retry" run={() => setAttempt((n) => n + 1)} />
          </View>
        </View>
        <AttributionFooter />
      </View>
    );
  }

  const currentItem: TokenPulseItem = {
    ...resolvedItem,
    priceUsd: quoteDetail?.priceUsd ?? resolvedItem.priceUsd,
    liquidityUsd: quoteDetail?.liquidityUsd ?? resolvedItem.liquidityUsd,
    fdvUsd: quoteDetail?.fdvUsd ?? resolvedItem.fdvUsd,
    volume24hUsd: quoteDetail?.volume24hUsd ?? resolvedItem.volume24hUsd,
    poolAddress: quoteDetail?.topPoolAddress ?? resolvedItem.poolAddress,
    dexName: quoteDetail?.dexName ?? resolvedItem.dexName,
  };

  const { symbol, name, mint, priceUsd, priceChange24hPct } = currentItem;
  const risk = quoteDetail
    ? { riskLevel: quoteDetail.riskLevel, riskReasons: quoteDetail.riskReasons }
    : assessLiquidityRisk(currentItem.liquidityUsd, currentItem.fdvUsd);
  const candles = readCandles(chart);
  const hasCandles = candles.length > 0;
  const chartPrices = hasCandles
    ? candles.map((c) => c.close)
    : (currentItem.sparkline7d ?? []).filter(finite);
  const lastCandle = candles[candles.length - 1];
  const chartColor =
    priceChange24hPct !== null && priceChange24hPct < 0 ? COLORS.negative : COLORS.accent;
  const dollars = Number(usd.trim());
  const convertedAmount =
    usd.trim().length > 0 && finite(dollars) && dollars >= 0 && finite(priceUsd) && priceUsd > 0
      ? usdToTokenAmount(dollars, priceUsd)
      : null;

  const riskColor =
    risk.riskLevel === 'SAFE'
      ? COLORS.positive
      : risk.riskLevel === 'UNKNOWN'
        ? COLORS.textSecondary
        : COLORS.warning;
  const riskBg =
    risk.riskLevel === 'SAFE'
      ? COLORS.accentDim
      : risk.riskLevel === 'UNKNOWN'
        ? COLORS.inputWell
        : COLORS.warningDim;

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={onBack}
            hitSlop={10}
            style={styles.backBtn}
          >
            <Ionicons name="chevron-back" size={24} color={COLORS.textPrimary} />
          </Pressable>
          <View style={styles.identity}>
            <Text style={styles.title}>{symbol}</Text>
            <Text numberOfLines={1} style={styles.secondary}>
              {name}
            </Text>
          </View>
          <ProvenanceBadge
            status={status}
            fetchedAt={fetchedAt}
            onRetry={() => setAttempt((n) => n + 1)}
          />
        </View>

        <View style={styles.priceHero}>
          <Text style={styles.heroPrice}>{finite(priceUsd) ? formatUsd(priceUsd) : 'Unavailable'}</Text>
          <Text
            style={[
              styles.changePill,
              {
                color:
                  priceChange24hPct === null || priceChange24hPct === 0
                    ? COLORS.textSecondary
                    : priceChange24hPct < 0
                      ? COLORS.negative
                      : COLORS.positive,
                backgroundColor:
                  priceChange24hPct === null || priceChange24hPct === 0
                    ? COLORS.inputWell
                    : priceChange24hPct < 0
                      ? COLORS.negativeDim
                      : COLORS.accentDim,
              },
            ]}
          >
            {formatPct(priceChange24hPct)}
          </Text>
        </View>

        {refreshError ? (
          <Text style={styles.muted}>
            Pool metadata refresh unavailable ({formatFriendlyError(refreshError)}) — showing verified pulse quote.
          </Text>
        ) : null}

        <View style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.cardTitle}>
              {chartLoading
                ? 'Loading 48h Pool Chart'
                : hasCandles
                  ? '48h Pool Chart'
                  : chartPrices.length
                    ? '7d Market Snapshot'
                    : 'Price History'}
            </Text>
            {poolPairLabel ? (
              <Text style={styles.pairChip}>
                {poolPairLabel}
                {currentItem.dexName ? ` · ${currentItem.dexName}` : ''}
              </Text>
            ) : null}
          </View>
          {chartLoading ? (
            <ActivityIndicator color={COLORS.accent} />
          ) : chartError ? (
            <>
              <Text style={styles.secondary}>{chartError}</Text>
              <Action label="Retry chart" run={() => setAttempt((n) => n + 1)} />
            </>
          ) : chartPrices.length > 0 ? (
            <View onLayout={(e) => setChartWidth(Math.floor(e.nativeEvent.layout.width))}>
              {chartWidth > 0 ? (
                <SparklineChart
                  data={chartPrices}
                  width={chartWidth}
                  height={140}
                  color={chartColor}
                  showFill
                  showGridLines
                />
              ) : null}
            </View>
          ) : (
            <Text style={styles.secondary}>No pool chart history available for this token.</Text>
          )}

          {!chartLoading && !chartError && lastCandle ? (
            <>
              <Metric label="48h High" value={money(Math.max(...candles.map((c) => c.high)))} />
              <Metric label="48h Low" value={money(Math.min(...candles.map((c) => c.low)))} />
              <Metric label="Close" value={money(lastCandle.close)} />
              <Metric
                label="48h Volume"
                value={money(candles.reduce((sum, c) => sum + c.volume, 0))}
              />
              {candles[0] && candles[0].close > 0 ? (
                <Metric
                  label="48h Net Change"
                  value={formatPct((lastCandle.close / candles[0].close - 1) * 100)}
                />
              ) : null}
            </>
          ) : null}
        </View>

        <View style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.cardTitle}>Liquidity &amp; Risk</Text>
            <Text style={[styles.riskBadge, { color: riskColor, backgroundColor: riskBg }]}>
              {risk.riskLevel === 'SAFE'
                ? 'ABOVE $25K LIQ'
                : risk.riskLevel === 'THIN_LIQUIDITY'
                  ? 'THIN LIQUIDITY'
                  : risk.riskLevel === 'HIGH_FDV_RISK'
                    ? 'HIGH FDV RISK'
                    : 'NOT ASSESSED'}
            </Text>
          </View>
          <Text style={styles.secondary}>
            {risk.riskReasons[0] ?? 'No risk notes reported.'}
          </Text>
          <Metric label="Liquidity USD" value={money(currentItem.liquidityUsd)} />
          <Metric label="24h Volume USD" value={money(currentItem.volume24hUsd)} />
          <Metric label="FDV USD" value={money(currentItem.fdvUsd)} />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>USD to {symbol}</Text>
          <Text style={styles.muted}>Amount in USD</Text>
          <TextInput
            accessibilityLabel="Amount in USD"
            keyboardType="decimal-pad"
            value={usd}
            onChangeText={setUsd}
            selectionColor={COLORS.accent}
            style={styles.input}
          />
          <Text style={styles.converterOutput}>
            {finite(convertedAmount)
              ? `${convertedAmount.toLocaleString(undefined, { maximumSignificantDigits: 8 })} ${symbol}`
              : 'Conversion unavailable'}
          </Text>
        </View>

        <View style={styles.actionsStack}>
          <Action
            label={pinnedNotice ? 'Pinned to Android Widget' : 'Pin to Android Widget'}
            run={
              finite(priceUsd)
                ? () => {
                    void Haptics.selectionAsync().catch(() => undefined);
                    if (onPinToWidget) {
                      onPinToWidget(currentItem);
                    } else {
                      void pinTokenToWidget(currentItem);
                    }
                    setPinnedNotice(true);
                  }
                : undefined
            }
          />
          {onSetAlert ? (
            <Action
              label="Set Price Alert"
              run={finite(priceUsd) ? () => onSetAlert(currentItem) : undefined}
            />
          ) : null}
          {onQuickPay ? (
            <Action label="Inspect Mint & NDEF" run={() => onQuickPay(currentItem)} />
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Solana Mint QR</Text>
          {mint ? (
            <>
              <View style={styles.qr}>
                <QRCode value={mint} size={156} />
              </View>
              <Text selectable style={styles.mintText}>
                {mint}
              </Text>
              <Action
                label={copied ? 'Mint copied' : 'Copy mint address'}
                run={() => {
                  Clipboard.setString(mint);
                  setCopied(true);
                }}
              />
            </>
          ) : (
            <Text style={styles.secondary}>Mint address unavailable.</Text>
          )}
        </View>
      </ScrollView>
      <AttributionFooter />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.canvas },
  screen: { flex: 1 },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xxl },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: SPACING.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  backBtn: { padding: 4 },
  identity: { flex: 1 },
  title: { color: COLORS.textPrimary, fontSize: TYPOGRAPHY.title, fontWeight: '700' },
  cardTitle: { color: COLORS.textPrimary, fontSize: 17, fontWeight: '700' },
  pairChip: {
    color: COLORS.textSecondary,
    backgroundColor: COLORS.inputWell,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.sm,
    fontSize: 11,
    fontWeight: '600',
    overflow: 'hidden',
  },
  secondary: { color: COLORS.textSecondary, fontSize: TYPOGRAPHY.label, flexShrink: 1 },
  muted: { color: COLORS.textMuted, fontSize: TYPOGRAPHY.caption },
  priceHero: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  heroPrice: {
    ...tabularNums,
    color: COLORS.textPrimary,
    fontSize: TYPOGRAPHY.display,
    fontWeight: '700',
  },
  changePill: {
    ...tabularNums,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    fontSize: TYPOGRAPHY.label,
    fontWeight: '700',
    overflow: 'hidden',
  },
  number: { ...tabularNums, color: COLORS.textPrimary, fontSize: TYPOGRAPHY.label, fontWeight: '600' },
  converterOutput: {
    ...tabularNums,
    color: COLORS.accent,
    fontSize: 18,
    fontWeight: '700',
  },
  riskBadge: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  card: {
    padding: SPACING.md,
    gap: SPACING.sm,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  input: {
    ...tabularNums,
    color: COLORS.textPrimary,
    backgroundColor: COLORS.inputWell,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    borderRadius: RADII.md,
    fontSize: TYPOGRAPHY.body,
  },
  actionsStack: { gap: SPACING.sm },
  action: {
    alignItems: 'center',
    padding: SPACING.md,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accentDim,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  actionText: { color: COLORS.accent, fontSize: TYPOGRAPHY.label, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  qr: { alignSelf: 'center', backgroundColor: '#FFFFFF', padding: SPACING.lg, borderRadius: RADII.sm },
  mintText: { ...tabularNums, color: COLORS.textSecondary, fontSize: 12, textAlign: 'center' },
});

export default TokenDetailScreen;
