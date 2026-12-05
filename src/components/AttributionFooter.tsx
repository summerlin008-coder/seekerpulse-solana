import { Alert, Pressable, Text, View } from 'react-native';
import * as Linking from 'expo-linking';
import { COLORS, SPACING } from '../theme/tokens';

export function AttributionFooter({ subtitle }: { subtitle?: string }) {
  return (
    <View
      style={{
        paddingHorizontal: SPACING.md,
        paddingVertical: SPACING.sm,
        backgroundColor: COLORS.surface,
        borderTopWidth: 1,
        borderColor: COLORS.border,
      }}
    >
      <Pressable
        accessibilityRole="link"
        hitSlop={4}
        onPress={() => {
          void Linking.openURL('https://www.coingecko.com/en/api').catch(() =>
            Alert.alert('Unable to open link', 'Visit https://www.coingecko.com/en/api in your browser.'),
          );
        }}
      >
        <Text style={{ color: COLORS.textSecondary, fontSize: 12, textDecorationLine: 'underline' }}>
          Data by CoinGecko API
        </Text>
      </Pressable>
      {subtitle ? (
        <Text style={{ color: COLORS.textSecondary, fontSize: 11, marginTop: 3 }}>{subtitle}</Text>
      ) : null}
    </View>
  );
}

export default AttributionFooter;
