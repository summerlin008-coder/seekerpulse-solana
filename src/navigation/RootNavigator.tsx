import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Linking from 'expo-linking';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { encodeSolanaPayUri } from '@/src/engine/solanaPayParser';
import { AlertsScreen } from '@/src/screens/AlertsScreen';
import { MarketPulseScreen } from '@/src/screens/MarketPulseScreen';
import { ScannerScreen } from '@/src/screens/ScannerScreen';
import { TokenDetailScreen } from '@/src/screens/TokenDetailScreen';
import { WalletScreen } from '@/src/screens/WalletScreen';
import { COLORS } from '@/src/theme/tokens';
import type { TokenPulseItem } from '@/src/types/market';

const colors = COLORS;

type TabKey = 'pulse' | 'scanner' | 'alerts' | 'wallet';

interface TabConfig {
  key: TabKey;
  label: string;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
}

const TABS: TabConfig[] = [
  { key: 'pulse', label: 'Pulse', icon: 'show-chart' },
  { key: 'scanner', label: 'Scan & Tap', icon: 'qr-code-scanner' },
  { key: 'alerts', label: 'Alerts', icon: 'notifications-active' },
  { key: 'wallet', label: 'Seeker', icon: 'account-balance-wallet' },
];

interface DetailTarget {
  mintOrId: string;
  token?: TokenPulseItem | null;
}

export function RootNavigator() {
  const insets = useSafeAreaInsets();

  const [activeTab, setActiveTab] = useState<TabKey>('pulse');
  const [detailTarget, setDetailTarget] = useState<DetailTarget | null>(null);

  const [scannerPrefillUri, setScannerPrefillUri] = useState<string | null>(null);
  const [scannerPrefillToken, setScannerPrefillToken] = useState<TokenPulseItem | null>(null);
  const [alertPrefillToken, setAlertPrefillToken] = useState<TokenPulseItem | null>(null);

  const handleDeepLinkUrl = useCallback((url: string | null) => {
    if (!url) return;

    if (url.toLowerCase().startsWith('solana:')) {
      setDetailTarget(null);
      setScannerPrefillUri(url);
      setActiveTab('scanner');
      return;
    }

    const parsed = Linking.parse(url);
    const rawPath = (parsed.path ?? '').replace(/^\/+/, '');
    const host = (parsed.hostname ?? '').toLowerCase();
    const fullRoute = host && rawPath ? `${host}/${rawPath}` : host || rawPath;

    if (fullRoute.startsWith('token/')) {
      const tokenTarget = decodeURIComponent(fullRoute.slice('token/'.length));
      if (tokenTarget) {
        setActiveTab('pulse');
        setDetailTarget({ mintOrId: tokenTarget });
      }
      return;
    }

    if (fullRoute === 'scan' || fullRoute === 'scanner') {
      setDetailTarget(null);
      setActiveTab('scanner');
      return;
    }

    if (fullRoute === 'alerts') {
      setDetailTarget(null);
      setActiveTab('alerts');
      return;
    }

    if (fullRoute === 'wallet' || fullRoute === 'seeker') {
      setDetailTarget(null);
      setActiveTab('wallet');
      return;
    }

    setDetailTarget(null);
    setActiveTab('pulse');
  }, []);

  useEffect(() => {
    let active = true;
    Linking.getInitialURL().then((initialUrl) => {
      if (active && initialUrl) {
        handleDeepLinkUrl(initialUrl);
      }
    });

    const subscription = Linking.addEventListener('url', ({ url }) => {
      handleDeepLinkUrl(url);
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [handleDeepLinkUrl]);

  const handleSelectToken = useCallback((item: TokenPulseItem) => {
    setDetailTarget({
      mintOrId: item.mint ?? item.id,
      token: item,
    });
  }, []);

  const handleQuickPayFromDetail = useCallback((item: TokenPulseItem) => {
    setDetailTarget(null);
    const recipient = item.mint ?? 'So11111111111111111111111111111111111111112';
    try {
      const uri = encodeSolanaPayUri({
        recipient,
        label: `SeekerPulse · ${item.symbol}`,
        memo: `quickpay-${item.symbol.toLowerCase()}`,
      });
      setScannerPrefillUri(uri);
    } catch {
      setScannerPrefillUri(null);
    }
    setScannerPrefillToken(item);
    setActiveTab('scanner');
  }, []);

  const handleSetAlertFromDetail = useCallback((item: TokenPulseItem) => {
    setDetailTarget(null);
    setAlertPrefillToken(item);
    setActiveTab('alerts');
  }, []);

  const renderScreen = () => {
    if (detailTarget) {
      return (
        <TokenDetailScreen
          tokenIdOrMint={detailTarget.mintOrId}
          token={detailTarget.token ?? undefined}
          onBack={() => setDetailTarget(null)}
          onQuickPay={handleQuickPayFromDetail}
          onSetAlert={handleSetAlertFromDetail}
        />
      );
    }

    switch (activeTab) {
      case 'pulse':
        return <MarketPulseScreen onSelectToken={handleSelectToken} />;
      case 'scanner':
        return (
          <ScannerScreen
            prefillInput={scannerPrefillUri}
            prefillToken={scannerPrefillToken}
            onClearPrefill={() => {
              setScannerPrefillUri(null);
              setScannerPrefillToken(null);
            }}
            onNavigateWallet={() => setActiveTab('wallet')}
          />
        );
      case 'alerts':
        return (
          <AlertsScreen
            prefillToken={alertPrefillToken}
            onClearPrefill={() => setAlertPrefillToken(null)}
            onOpenPulse={() => setActiveTab('pulse')}
          />
        );
      case 'wallet':
        return <WalletScreen />;
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.content}>{renderScreen()}</View>

      <View
        style={[
          styles.tabBar,
          { paddingBottom: Math.max(insets.bottom, 8) },
        ]}
      >
        {TABS.map((tab) => {
          const isActive = !detailTarget && activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              style={styles.tabButton}
              onPress={() => {
                setDetailTarget(null);
                setActiveTab(tab.key);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={tab.label}
            >
              <MaterialIcons
                name={tab.icon}
                size={22}
                color={isActive ? colors.accent : colors.textMuted}
              />
              <Text
                style={[
                  styles.tabLabel,
                  { color: isActive ? colors.accent : colors.textMuted },
                ]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  content: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 4,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
});

export default RootNavigator;
