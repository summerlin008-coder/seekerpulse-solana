import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';

import { COLORS, RADII, SPACING, TYPOGRAPHY, tabularNums } from '../theme/tokens';
import { fetchPulse } from '../services/proxyClient';
import { getPinnedWidgetSnapshot, pinTokenToWidget } from '../services/widgetBridge';
import { AttributionFooter } from '../components/AttributionFooter';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { TokenRow } from '../components/TokenRow';
import type { PulseResponse, TokenPulseItem } from '../types/market';
import { assessLiquidityRisk, formatUsd } from '../engine/quoteEngine';

export type MarketPulseScreenProps = {
  onSelectToken: (item: TokenPulseItem) => void;
  onPinToWidget?: (item: TokenPulseItem) => Promise<void> | void;
  pinnedId?: string | null;
};

const FILTERS = ['All', 'Top Volume', 'Trending Pools', 'High Risk'] as const;
type Filter = (typeof FILTERS)[number];

export function MarketPulseScreen({
  onSelectToken,
  onPinToWidget,
  pinnedId,
}: MarketPulseScreenProps) {
  const [pulse, setPulse] = useState<PulseResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const [localPinnedSymbol, setLocalPinnedSymbol] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const loadPulse = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    try {
      const result = await fetchPulse();
      if (seq === requestSeq.current) {
        setPulse(result);
      }
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => loadPulse());
    void getPinnedWidgetSnapshot().then((snap) => {
      if (snap) setLocalPinnedSymbol(snap.symbol);
    });
    return () => {
      requestSeq.current += 1;
    };
  }, [loadPulse]);

  const handlePin = useCallback(
    async (item: TokenPulseItem) => {
      await Haptics.selectionAsync().catch(() => undefined);
      if (onPinToWidget) {
        await onPinToWidget(item);
      } else {
        await pinTokenToWidget(item);
        setLocalPinnedSymbol(item.symbol);
      }
    },
    [onPinToWidget],
  );

  const isErrorState = pulse?.status === 'error' || pulse?.status === 'rate_limited';
  const errorMessage = isErrorState
    ? pulse?.error || 'The proxy did not return live market data.'
    : null;

  const items = useMemo(() => {
    const term = query.trim().toLowerCase();
    const rows = (pulse?.items ?? []).filter((item) => {
      if (!term) return true;
      return [item.symbol, item.name, item.mint].some((value) =>
        value?.toLowerCase().includes(term),
      );
    });

    switch (filter) {
      case 'Top Volume':
        return [...rows].sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0));
      case 'Trending Pools':
        return rows
          .filter(
            (item) =>
              item.source === 'geckoterminal_trending' ||
              Boolean(item.poolAddress) ||
              Boolean(item.dexName),
          )
          .sort(
            (a, b) =>
              Math.abs(b.priceChange24hPct ?? 0) - Math.abs(a.priceChange24hPct ?? 0),
          );
      case 'High Risk':
        return rows.filter((item) => {
          const level = assessLiquidityRisk(item.liquidityUsd, item.fdvUsd).riskLevel;
          return level === 'THIN_LIQUIDITY' || level === 'HIGH_FDV_RISK';
        });
      default:
        return rows;
    }
  }, [filter, pulse, query]);

  const emptyOrErrorCard = (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>
        {pulse?.status === 'rate_limited'
          ? 'CoinGecko rate limit reached'
          : isErrorState
            ? 'Market proxy unreachable'
            : pulse?.items.length
              ? 'No matching tokens'
              : 'No market data returned'}
      </Text>
      <Text style={styles.muted}>
        {errorMessage ??
          (pulse?.items.length
            ? 'Try clearing your search or switching filters.'
            : 'The proxy returned zero tokens.')}
      </Text>
      <Text selectable style={styles.hint}>
        Default Android Emulator proxy: http://10.0.2.2:8787 — update in Seeker &amp; Settings.
      </Text>
      <Pressable accessibilityRole="button" onPress={loadPulse} style={styles.retry}>
        <Text style={styles.retryText}>Retry</Text>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.container}>
      <FlatList
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        data={items}
        keyExtractor={(item) => item.id}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        refreshControl={
          <RefreshControl
            refreshing={loading && pulse !== null}
            onRefresh={loadPulse}
            tintColor={COLORS.accent}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>Market Pulse</Text>
              {pulse && pulse.solPriceUsd !== null ? (
                <Text style={styles.solChip}>SOL {formatUsd(pulse.solPriceUsd)}</Text>
              ) : null}
            </View>

            {pulse ? (
              <View style={styles.telemetryStrip}>
                <ProvenanceBadge
                  status={pulse.status}
                  fetchedAt={pulse.fetchedAt}
                  provenance={pulse.provenance}
                  onRetry={loadPulse}
                />
                <View style={styles.telemetryMeta}>
                  <Text style={styles.telemetryChip}>
                    {pulse.items.length} Live Pairs
                  </Text>
                  {localPinnedSymbol ? (
                    <Text style={styles.telemetryPinned}>
                      Widget: {localPinnedSymbol}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}

            <View style={styles.inputWell}>
              <Ionicons name="search-outline" size={18} color={COLORS.textMuted} />
              <TextInput
                accessibilityLabel="Search tokens"
                placeholder="Search symbol, name, or mint"
                placeholderTextColor={COLORS.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                value={query}
                onChangeText={setQuery}
                style={styles.input}
              />
              {query.length > 0 ? (
                <Pressable accessibilityLabel="Clear search" onPress={() => setQuery('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.filters}>
              {FILTERS.map((label) => {
                const selected = filter === label;
                return (
                  <Pressable
                    key={label}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setFilter(label)}
                    style={[styles.pill, selected && styles.activePill]}
                  >
                    <Text style={selected ? styles.selectedPillText : styles.pillText}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {isErrorState && items.length > 0 ? emptyOrErrorCard : null}
          </View>
        }
        renderItem={({ item }) => (
          <TokenRow
            item={item}
            onPress={onSelectToken}
            onPinToWidget={() => void handlePin(item)}
            isPinned={
              pinnedId !== undefined ? pinnedId === item.id : localPinnedSymbol === item.symbol
            }
          />
        )}
        ListEmptyComponent={
          loading && !pulse ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator accessibilityLabel="Loading market data" color={COLORS.accent} />
            </View>
          ) : (
            emptyOrErrorCard
          )
        }
      />
      <AttributionFooter />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.canvas },
  screen: { flex: 1 },
  content: { padding: SPACING.lg, paddingBottom: SPACING.xl, flexGrow: 1 },
  header: { gap: SPACING.md, marginBottom: SPACING.md },
  telemetryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  telemetryMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  telemetryChip: {
    ...tabularNums,
    color: COLORS.textSecondary,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: RADII.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
    fontSize: 11,
    fontWeight: '600',
    overflow: 'hidden',
  },
  telemetryPinned: {
    color: COLORS.accent,
    backgroundColor: COLORS.accentDim,
    borderRadius: RADII.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
    fontSize: 11,
    fontWeight: '700',
    overflow: 'hidden',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  solChip: {
    ...tabularNums,
    color: COLORS.accent,
    backgroundColor: COLORS.accentDim,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    fontSize: TYPOGRAPHY.label,
    fontWeight: '600',
    overflow: 'hidden',
  },
  inputWell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
    backgroundColor: COLORS.inputWell,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  input: { flex: 1, minHeight: 44, color: COLORS.textPrimary, fontSize: TYPOGRAPHY.body },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  activePill: {
    backgroundColor: COLORS.accentDim,
    borderColor: COLORS.accent,
  },
  pillText: { color: COLORS.textSecondary, fontSize: TYPOGRAPHY.label, fontWeight: '500' },
  selectedPillText: { color: COLORS.accent, fontSize: TYPOGRAPHY.label, fontWeight: '700' },
  separator: { height: SPACING.sm },
  loadingWrap: { paddingVertical: SPACING.xxl, alignItems: 'center' },
  card: {
    padding: SPACING.lg,
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderColor: COLORS.border,
    borderWidth: 1,
  },
  cardTitle: { fontSize: 17, fontWeight: '700', color: COLORS.textPrimary },
  muted: { color: COLORS.textSecondary, fontSize: TYPOGRAPHY.label, lineHeight: 19 },
  hint: { color: COLORS.textMuted, fontSize: TYPOGRAPHY.caption, lineHeight: 17 },
  retry: {
    alignSelf: 'flex-start',
    marginTop: SPACING.xs,
    paddingHorizontal: 16,
    paddingVertical: 9,
    backgroundColor: COLORS.accentDim,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: RADII.md,
  },
  retryText: { color: COLORS.accent, fontWeight: '700', fontSize: TYPOGRAPHY.label },
});

export default MarketPulseScreen;
