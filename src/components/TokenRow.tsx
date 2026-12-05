import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { assessLiquidityRisk, formatPct, formatUsd } from '../engine/quoteEngine';
import type { TokenPulseItem } from '../types/market';
import { COLORS, RADII } from '../theme/tokens';
import { SparklineChart } from './SparklineChart';

type Props = {
  item: TokenPulseItem;
  onPress: (item: TokenPulseItem) => void;
  onPinToWidget?: (item: TokenPulseItem) => void;
  isPinned?: boolean;
};

const RISK_LABEL: Record<ReturnType<typeof assessLiquidityRisk>['riskLevel'], string> = {
  SAFE: 'Liq OK',
  THIN_LIQUIDITY: 'Thin Liq',
  HIGH_FDV_RISK: 'High FDV',
  UNKNOWN: '',
};

export function TokenRow({ item, onPress, onPinToWidget, isPinned = false }: Props) {
  const change = item.priceChange24hPct;
  const risk = assessLiquidityRisk(item.liquidityUsd, item.fdvUsd);
  const hasPoolRisk = risk.riskLevel !== 'UNKNOWN';
  const tag = item.dexName || (item.source === 'geckoterminal_trending' ? 'Trending Pool' : null);
  const neutral = change === null || change === 0;
  const color = neutral ? COLORS.textSecondary : change < 0 ? COLORS.negative : COLORS.positive;
  const tint = neutral ? COLORS.inputWell : change < 0 ? COLORS.negativeDim : COLORS.accentDim;

  const riskColor = risk.riskLevel === 'SAFE' ? COLORS.accent : COLORS.warning;
  const riskBg = risk.riskLevel === 'SAFE' ? COLORS.accentDim : COLORS.warningDim;

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        onPress={() => onPress(item)}
        style={({ pressed }) => [styles.content, pressed && { opacity: 0.72 }]}
      >
        <View style={styles.identity}>
          <View style={styles.symbolLine}>
            <Text numberOfLines={1} style={styles.symbol}>
              {item.symbol}
            </Text>
            {tag ? (
              <Text numberOfLines={1} style={styles.tag}>
                {tag}
              </Text>
            ) : null}
          </View>
          <Text numberOfLines={1} style={styles.name}>
            {item.name}
          </Text>
          {item.volume24hUsd !== null ? (
            <Text numberOfLines={1} style={styles.volumeMeta}>
              Vol {formatUsd(item.volume24hUsd)}
            </Text>
          ) : null}
        </View>
        <SparklineChart data={item.sparkline7d} width={52} height={28} color={color} />
        <View style={styles.metrics}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.price}>
            {formatUsd(item.priceUsd)}
          </Text>
          <View style={styles.badgeRow}>
            <Text style={[styles.pill, { color, backgroundColor: tint }]}>{formatPct(change)}</Text>
            {hasPoolRisk ? (
              <Text
                numberOfLines={1}
                accessibilityHint={risk.riskReasons[0]}
                style={[styles.pill, { color: riskColor, backgroundColor: riskBg }]}
              >
                {RISK_LABEL[risk.riskLevel]}
              </Text>
            ) : null}
          </View>
        </View>
      </Pressable>
      {onPinToWidget && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: isPinned }}
          accessibilityLabel={`${isPinned ? 'Unpin' : 'Pin'} ${item.symbol} ${isPinned ? 'from' : 'to'} widget`}
          onPress={() => onPinToWidget(item)}
          style={styles.pin}
        >
          <Ionicons
            name={isPinned ? 'pin' : 'pin-outline'}
            size={17}
            color={isPinned ? COLORS.accent : COLORS.textMuted}
          />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderRadius: RADII.md,
  },
  content: {
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 6,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  identity: { flex: 1, minWidth: 0, gap: 2, alignItems: 'flex-start' },
  symbolLine: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  symbol: { color: COLORS.textPrimary, fontSize: 15, fontWeight: '700', letterSpacing: -0.2 },
  name: { color: COLORS.textSecondary, fontSize: 12 },
  volumeMeta: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  tag: {
    backgroundColor: COLORS.inputWell,
    color: COLORS.textSecondary,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    fontSize: 10,
    flexShrink: 1,
  },
  metrics: { flexShrink: 0, alignItems: 'flex-end', gap: 4 },
  price: {
    color: COLORS.textPrimary,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    fontSize: 15,
  },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pill: {
    borderRadius: RADII.sm,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  pin: { width: 42, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
});

export default TokenRow;
