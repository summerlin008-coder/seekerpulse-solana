import { Pressable, Text, View } from 'react-native';
import type { DataProvenanceStatus } from '../types/market';
import { COLORS, RADII } from '../theme/tokens';

type Props = {
  status: DataProvenanceStatus;
  fetchedAt?: string | null;
  provenance?: string;
  onRetry?: () => void;
};

export function ProvenanceBadge({ status, fetchedAt, provenance, onRetry }: Props) {
  const failed = status === 'error' || status === 'rate_limited';
  const color =
    status === 'error' ? COLORS.negative : status === 'rate_limited' ? COLORS.warning : COLORS.accent;
  const label = {
    error: 'OFFLINE',
    rate_limited: 'RATE LIMITED',
    live: 'LIVE COINGECKO API',
  }[status];
  const date = new Date(fetchedAt ?? '');
  const time = Number.isFinite(date.getTime())
    ? [date.getHours(), date.getMinutes(), date.getSeconds()]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')
    : '';
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: 6,
        paddingHorizontal: 8,
        paddingVertical: 5,
        backgroundColor: COLORS.surfaceElevated,
        borderRadius: RADII.md,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <Text
        accessibilityHint={provenance}
        style={{ color, fontWeight: '600', fontVariant: ['tabular-nums'], fontSize: 11 }}
      >
        {label}
        {!failed && time ? ` · ${time}` : ''}
      </Text>
      {failed && onRetry ? (
        <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={6}>
          <Text style={{ color: COLORS.textPrimary, paddingHorizontal: 5, fontSize: 11, fontWeight: '600' }}>
            Retry
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default ProvenanceBadge;
