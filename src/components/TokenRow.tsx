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
  SAFE: 'Safe',
  THIN_LIQUIDITY: 'Thin Liq',
  HIGH_FDV_RISK: 'High FDV',
  UNKNOWN: 'Unrated',
};

export function TokenRow({ item, onPress, onPinToWidget, isPinned = false }: Props) {
  const change = item.priceChange24hPct;
  const risk = assessLiquidityRisk(item.liquidityUsd, item.fdvUsd);
  const tag =
    item.dexName ||
    (item.source === 'geckoterminal_trending' ? 'Trending Pool' : 'Solana Market');
  const neutral = change === null || change === 0;
  const color = neutral ? COLORS.textSecondary : change < 0 ? COLORS.negative : COLORS.positive;
  const tint = neutral ? COLORS.inputWell : change < 0 ? COLORS.negativeDim : COLORS.accentDim;

  const riskColor =
    risk.riskLevel === 'SAFE'
      ? COLORS.accent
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
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        onPress={() => onPress(item)}
        style={({ pressed }) => [styles.content, pressed && { opacity: 0.72 }]}
      >
        <View style={styles.identity}>
          <Text numberOfLines={1} style={styles.symbol}>
            {item.symbol}
          </Text>
          <Text numberOfLines={1} style={styles.name}>
            {item.name}
          </Text>
          {tag ? (
            <Text numberOfLines={1} style={styles.tag}>
              {tag}
            </Text>
          ) : null}
        </View>
        <SparklineChart data={item.sparkline7d} width={48} height={26} color={color} />
        <View style={styles.metrics}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.price}>
            {formatUsd(item.priceUsd)}
          </Text>
          <Text style={[styles.pill, { color, backgroundColor: tint }]}>{formatPct(change)}</Text>
          <Text
            numberOfLines={1}
            accessibilityHint={risk.riskReasons[0]}
            style={[styles.pill, { color: riskColor, backgroundColor: riskBg }]}
          >
            {RISK_LABEL[risk.riskLevel]}
          </Text>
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
            size={18}
            color={isPinned ? COLORS.accent : COLORS.textSecondary}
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
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.md,
  },
  content: { padding: 12, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  identity: { flex: 1, gap: 2, alignItems: 'flex-start' },
  symbol: { color: COLORS.textPrimary, fontSize: 15, fontWeight: '700' },
  name: { color: COLORS.textSecondary, fontSize: 12 },
  tag: {
    backgroundColor: COLORS.inputWell,
    color: COLORS.textSecondary,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    fontSize: 10,
  },
  metrics: { flexShrink: 1, maxWidth: '44%', alignItems: 'flex-end', gap: 3 },
  price: { color: COLORS.textPrimary, fontWeight: '600', fontVariant: ['tabular-nums'], fontSize: 14 },
  pill: {
    borderRadius: RADII.sm,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  pin: { width: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
});

export default TokenRow;
