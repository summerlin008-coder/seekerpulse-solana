import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type TextStyle,
} from 'react-native';
import { AttributionFooter } from '@/src/components/AttributionFooter';
import { ProvenanceBadge } from '@/src/components/ProvenanceBadge';
import { COINGECKO_ATTRIBUTION } from '@/src/engine/alertEngine';
import { formatPct, formatUsd } from '@/src/engine/quoteEngine';
import {
  checkAndFireAlerts,
  loadAlertRules,
  saveAlertRules,
  sendJudgeTestAlert,
} from '@/src/services/alertService';
import { fetchPulse } from '@/src/services/proxyClient';
import {
  getPinnedWidgetSnapshot,
  pinTokenToWidget,
} from '@/src/services/widgetBridge';
import { COLORS, tabularNums } from '@/src/theme/tokens';
import type {
  DataProvenanceStatus,
  PriceAlertRule,
  TokenPulseItem,
  WidgetSnapshot,
} from '@/src/types/market';

const colors = COLORS;

export interface AlertsScreenProps {
  prefillToken?: TokenPulseItem | null;
  onClearPrefill?: () => void;
  onOpenPulse?: () => void;
}

const tabularStyle: TextStyle = Array.isArray(tabularNums)
  ? { fontVariant: tabularNums as TextStyle['fontVariant'] }
  : ((tabularNums as TextStyle | undefined) ?? { fontVariant: ['tabular-nums'] });

export function AlertsScreen({
  prefillToken,
  onClearPrefill,
  onOpenPulse,
}: AlertsScreenProps) {
  const [pulseItems, setPulseItems] = useState<TokenPulseItem[]>([]);
  const [pulseStatus, setPulseStatus] = useState<DataProvenanceStatus>('live');
  const [pulseFetchedAt, setPulseFetchedAt] = useState<string | undefined>(undefined);
  const [pulseProvenance, setPulseProvenance] = useState<string | undefined>(undefined);
  const [loadingPulse, setLoadingPulse] = useState(true);
  const [pulseError, setPulseError] = useState<string | null>(null);

  const [rules, setRules] = useState<PriceAlertRule[]>([]);
  const [selectedToken, setSelectedToken] = useState<TokenPulseItem | null>(
    () => prefillToken ?? null,
  );
  const [condition, setCondition] = useState<PriceAlertRule['condition']>('above');
  const [thresholdInput, setThresholdInput] = useState(() =>
    prefillToken && Number.isFinite(prefillToken.priceUsd)
      ? String(Number((prefillToken.priceUsd * 1.05).toFixed(4)))
      : '',
  );

  const [widgetSnapshot, setWidgetSnapshot] = useState<WidgetSnapshot | null>(null);
  const [checkingLive, setCheckingLive] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadInitialAndRefresh = useCallback(
    async (isInitial: boolean) => {
      if (!isInitial) {
        setLoadingPulse(true);
        setPulseError(null);
      }

      try {
        const [storedRules, pinned, pulse] = await Promise.all([
          loadAlertRules(),
          getPinnedWidgetSnapshot(),
          fetchPulse(),
        ]);

        setRules(storedRules);
        setWidgetSnapshot(pinned);
        setPulseStatus(pulse.status);
        setPulseFetchedAt(pulse.fetchedAt);
        setPulseProvenance(pulse.provenance);
        setPulseItems(pulse.items);

        if (pulse.status !== 'live' && pulse.error) {
          setPulseError(pulse.error);
        }

        if (!prefillToken && pulse.items.length > 0) {
          setSelectedToken((prev) => prev ?? pulse.items[0]);
        }
      } catch (err) {
        setPulseStatus('error');
        setPulseError(
          err instanceof Error ? err.message : 'Failed to load live CoinGecko pulse.',
        );
      } finally {
        setLoadingPulse(false);
      }
    },
    [prefillToken],
  );

  const refreshData = useCallback(() => {
    void loadInitialAndRefresh(false);
  }, [loadInitialAndRefresh]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        return loadInitialAndRefresh(true);
      }
      return undefined;
    });
    return () => {
      active = false;
    };
  }, [loadInitialAndRefresh]);

  useEffect(() => {
    if (!prefillToken) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setSelectedToken(prefillToken);
      setCondition('above');
      if (Number.isFinite(prefillToken.priceUsd)) {
        setThresholdInput(String(Number((prefillToken.priceUsd * 1.05).toFixed(4))));
      }
      onClearPrefill?.();
    });
    return () => {
      active = false;
    };
  }, [onClearPrefill, prefillToken]);

  const handleSelectToken = useCallback(
    (item: TokenPulseItem) => {
      setSelectedToken(item);
      if (condition === 'pct_move_24h') {
        setThresholdInput('5');
      } else {
        const multiplier = condition === 'above' ? 1.05 : 0.95;
        setThresholdInput(String(Number((item.priceUsd * multiplier).toFixed(4))));
      }
    },
    [condition],
  );

  const handleCreateRule = useCallback(async () => {
    setActionError(null);
    setStatusFeedback(null);

    if (!selectedToken) {
      setActionError('Select a live token first.');
      return;
    }

    const threshold = Number(thresholdInput);
    if (!Number.isFinite(threshold) || threshold <= 0) {
      setActionError('Enter a valid positive threshold.');
      return;
    }

    const newRule: PriceAlertRule = {
      id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      symbol: selectedToken.symbol,
      mintOrId: selectedToken.mint ?? selectedToken.id,
      condition,
      threshold,
      enabled: true,
      cooldownMs: 15 * 60 * 1000,
      createdAt: new Date().toISOString(),
    };

    const nextRules = [newRule, ...rules];
    await saveAlertRules(nextRules);
    setRules(nextRules);
    setStatusFeedback(
      `Saved ${selectedToken.symbol} (${condition} ${
        condition === 'pct_move_24h' ? `${threshold}%` : formatUsd(threshold)
      }) alert rule.`,
    );
  }, [condition, rules, selectedToken, thresholdInput]);

  const handleToggleRule = useCallback(
    async (ruleId: string) => {
      const nextRules = rules.map((r) =>
        r.id === ruleId ? { ...r, enabled: !r.enabled } : r,
      );
      setRules(nextRules);
      await saveAlertRules(nextRules);
    },
    [rules],
  );

  const handleDeleteRule = useCallback(
    async (ruleId: string) => {
      const nextRules = rules.filter((r) => r.id !== ruleId);
      setRules(nextRules);
      await saveAlertRules(nextRules);
    },
    [rules],
  );

  const handleRunLiveCheck = useCallback(async () => {
    setCheckingLive(true);
    setActionError(null);
    setStatusFeedback(null);

    try {
      const pulse = await fetchPulse();
      setPulseStatus(pulse.status);
      setPulseFetchedAt(pulse.fetchedAt);
      setPulseProvenance(pulse.provenance);
      setPulseItems(pulse.items);

      if (pulse.status !== 'live' && pulse.error) {
        setActionError(pulse.error);
        return;
      }

      const result = await checkAndFireAlerts(pulse.items);
      setRules(result.updatedRules);
      setStatusFeedback(
        `Checked ${pulse.items.length} live CoinGecko tokens · ${result.triggeredCount} alert(s) fired.`,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Live alert evaluation failed.',
      );
    } finally {
      setCheckingLive(false);
    }
  }, []);

  const handleSendTestAlert = useCallback(async () => {
    setSendingTest(true);
    setActionError(null);
    setStatusFeedback(null);

    try {
      const targetSymbol = selectedToken?.symbol ?? widgetSnapshot?.symbol ?? 'SOL';
      const targetPrice = selectedToken?.priceUsd ?? widgetSnapshot?.priceUsd;
      await sendJudgeTestAlert(targetSymbol, targetPrice);
      setStatusFeedback(
        `Sent test Android notification for ${targetSymbol} on channel "price-alerts".`,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to send test notification.',
      );
    } finally {
      setSendingTest(false);
    }
  }, [selectedToken, widgetSnapshot]);

  const handlePinSelectedToWidget = useCallback(async () => {
    const target = selectedToken ?? pulseItems[0];
    if (!target) return;
    const snap = await pinTokenToWidget(target);
    setWidgetSnapshot(snap);
    setStatusFeedback(`Pinned ${snap.symbol} to Android Home-Screen Widget snapshot.`);
  }, [pulseItems, selectedToken]);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.headerRow}>
        <View style={styles.headerTextCol}>
          <Text style={styles.screenTitle}>Alerts & Widget</Text>
          <Text style={styles.screenSubtitle}>
            Live Price Rules, Android Push & Home Widget Preview
          </Text>
        </View>
        <ProvenanceBadge
          status={pulseStatus}
          fetchedAt={pulseFetchedAt}
          provenance={pulseProvenance}
        />
      </View>

      {/* Live Android Widget Preview Card */}
      <View style={styles.widgetCard}>
        <View style={styles.widgetHeaderRow}>
          <View style={styles.widgetTag}>
            <MaterialIcons name="widgets" size={13} color={colors.accent} />
            <Text style={styles.widgetTagText}>ANDROID HOME WIDGET PREVIEW</Text>
          </View>
          {(selectedToken || pulseItems.length > 0) && (
            <Pressable
              style={styles.pinButton}
              onPress={() => void handlePinSelectedToWidget()}
              accessibilityRole="button"
            >
              <Text style={styles.pinButtonText}>
                Pin {selectedToken?.symbol ?? pulseItems[0]?.symbol}
              </Text>
            </Pressable>
          )}
        </View>

        {widgetSnapshot ? (
          <View style={styles.widgetBody}>
            <View style={styles.widgetTitleRow}>
              <Text style={styles.widgetSymbol}>{widgetSnapshot.symbol}</Text>
              <Text
                style={[
                  styles.widgetChange,
                  tabularStyle,
                  {
                    color:
                      (widgetSnapshot.change24hPct ?? 0) >= 0
                        ? colors.accent
                        : colors.negative,
                  },
                ]}
              >
                {formatPct(widgetSnapshot.change24hPct)}
              </Text>
            </View>
            <Text style={[styles.widgetPrice, tabularStyle]}>
              {formatUsd(widgetSnapshot.priceUsd)}
            </Text>
            <View style={styles.widgetFooterRow}>
              <Text style={styles.mutedSmall}>{widgetSnapshot.attribution}</Text>
              <Text style={styles.mutedSmall} numberOfLines={1}>
                {widgetSnapshot.deepLink}
              </Text>
            </View>
          </View>
        ) : (
          <View style={styles.widgetEmpty}>
            <Text style={styles.mutedText}>
              No token pinned to the SeekerPulse Android widget yet.
            </Text>
            <View style={styles.rowGap}>
              {pulseItems.length > 0 && (
                <Pressable
                  style={styles.secondaryButton}
                  onPress={() => void handlePinSelectedToWidget()}
                  accessibilityRole="button"
                >
                  <Text style={styles.secondaryButtonText}>
                    Pin Top Live Token ({pulseItems[0].symbol})
                  </Text>
                </Pressable>
              )}
              {onOpenPulse && (
                <Pressable
                  style={styles.secondaryButton}
                  onPress={onOpenPulse}
                  accessibilityRole="button"
                >
                  <Text style={styles.secondaryButtonText}>Browse Pulse</Text>
                </Pressable>
              )}
            </View>
            <Text style={styles.mutedSmall}>{COINGECKO_ATTRIBUTION}</Text>
          </View>
        )}
      </View>

      {/* Judge Notification & Live Evaluation Controls */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Live Check & Delivery Verification</Text>
        <View style={styles.actionRow}>
          <Pressable
            style={[styles.primaryButton, styles.flexButton, checkingLive && styles.disabled]}
            disabled={checkingLive}
            onPress={() => void handleRunLiveCheck()}
            accessibilityRole="button"
          >
            {checkingLive ? (
              <ActivityIndicator size="small" color={colors.canvas} />
            ) : (
              <MaterialIcons name="bolt" size={16} color={colors.canvas} />
            )}
            <Text style={styles.primaryButtonText}>Run Live Price Check Now</Text>
          </Pressable>

          <Pressable
            style={[styles.secondaryButton, styles.flexButton, sendingTest && styles.disabled]}
            disabled={sendingTest}
            onPress={() => void handleSendTestAlert()}
            accessibilityRole="button"
          >
            {sendingTest ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <MaterialIcons name="notifications-active" size={16} color={colors.accent} />
            )}
            <Text style={styles.secondaryButtonText}>Send Test Android Notification</Text>
          </Pressable>
        </View>

        {statusFeedback && (
          <View style={styles.successBanner}>
            <Text style={styles.successText}>{statusFeedback}</Text>
          </View>
        )}
        {actionError && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{actionError}</Text>
          </View>
        )}
      </View>

      {/* Create New Alert Rule */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Create Price Alert Rule</Text>

        {loadingPulse ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={styles.mutedText}>Loading live CoinGecko tokens…</Text>
          </View>
        ) : pulseError ? (
          <View style={styles.errorBanner}>
            <Text style={[styles.errorText, styles.flexOne]}>{pulseError}</Text>
            <Pressable
              style={styles.retryButton}
              onPress={() => void refreshData()}
              accessibilityRole="button"
            >
              <Text style={styles.retryButtonText}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tokenChipScroll}
          >
            {pulseItems.slice(0, 12).map((item) => {
              const active = selectedToken?.id === item.id;
              return (
                <Pressable
                  key={item.id}
                  style={[styles.tokenChip, active && styles.tokenChipActive]}
                  onPress={() => handleSelectToken(item)}
                  accessibilityRole="button"
                >
                  <Text style={[styles.tokenChipSymbol, active && styles.tokenChipSymbolActive]}>
                    {item.symbol}
                  </Text>
                  <Text style={[styles.tokenChipPrice, tabularStyle]}>
                    {formatUsd(item.priceUsd)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        <View style={styles.conditionRow}>
          {(['above', 'below', 'pct_move_24h'] as const).map((cond) => {
            const active = condition === cond;
            const label =
              cond === 'above' ? 'Above ($)' : cond === 'below' ? 'Below ($)' : '24h Move (%)';
            return (
              <Pressable
                key={cond}
                style={[styles.conditionChip, active && styles.conditionChipActive]}
                onPress={() => setCondition(cond)}
                accessibilityRole="button"
              >
                <Text style={[styles.conditionText, active && styles.conditionTextActive]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.createRow}>
          <TextInput
            style={[styles.thresholdInput, tabularStyle]}
            value={thresholdInput}
            onChangeText={setThresholdInput}
            keyboardType="decimal-pad"
            placeholder={condition === 'pct_move_24h' ? '5 (%)' : 'Target USD price'}
            placeholderTextColor={colors.textMuted}
          />
          <Pressable
            style={styles.primaryButton}
            onPress={() => void handleCreateRule()}
            accessibilityRole="button"
          >
            <Text style={styles.primaryButtonText}>Add Rule</Text>
          </Pressable>
        </View>
      </View>

      {/* Persisted Rules List */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Saved Alert Rules ({rules.length})</Text>
        {rules.length === 0 ? (
          <Text style={styles.mutedText}>
            No alert rules configured yet. Select a live token above to create one.
          </Text>
        ) : (
          rules.map((rule) => (
            <View key={rule.id} style={styles.ruleRow}>
              <View style={styles.flexOne}>
                <Text style={styles.ruleTitle}>
                  {rule.symbol} ·{' '}
                  {rule.condition === 'above'
                    ? `Above ${formatUsd(rule.threshold)}`
                    : rule.condition === 'below'
                      ? `Below ${formatUsd(rule.threshold)}`
                      : `24h Move ≥ ${rule.threshold}%`}
                </Text>
                <Text style={styles.mutedSmall}>
                  {rule.lastTriggeredAt
                    ? `Last fired ${new Date(rule.lastTriggeredAt).toLocaleTimeString()}`
                    : 'Armed · 15m cooldown'}
                </Text>
              </View>
              <Switch
                value={rule.enabled}
                onValueChange={() => void handleToggleRule(rule.id)}
                trackColor={{ false: colors.inputWell, true: colors.accent }}
                thumbColor={colors.textPrimary}
              />
              <Pressable
                style={styles.deleteButton}
                onPress={() => void handleDeleteRule(rule.id)}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${rule.symbol} alert`}
              >
                <MaterialIcons name="delete-outline" size={20} color={colors.negative} />
              </Pressable>
            </View>
          ))
        )}
      </View>

      <AttributionFooter />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  contentContainer: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  headerTextCol: {
    flex: 1,
    minWidth: 180,
  },
  screenTitle: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  screenSubtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  widgetCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
    padding: 14,
    gap: 10,
  },
  widgetHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  widgetTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  widgetTagText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  pinButton: {
    backgroundColor: colors.inputWell,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pinButtonText: {
    color: colors.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  widgetBody: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 6,
  },
  widgetTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  widgetSymbol: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: '700',
  },
  widgetChange: {
    fontSize: 14,
    fontWeight: '700',
  },
  widgetPrice: {
    color: colors.textPrimary,
    fontSize: 24,
    fontWeight: '700',
  },
  widgetFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
  },
  widgetEmpty: {
    gap: 8,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 12,
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  actionRow: {
    gap: 10,
  },
  flexButton: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    color: colors.canvas,
    fontSize: 13,
    fontWeight: '700',
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputWell,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  disabled: {
    opacity: 0.6,
  },
  tokenChipScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  tokenChip: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputWell,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 2,
  },
  tokenChipActive: {
    borderColor: colors.accent,
    backgroundColor: 'rgba(20, 241, 149, 0.12)',
  },
  tokenChipSymbol: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  tokenChipSymbolActive: {
    color: colors.accent,
  },
  tokenChipPrice: {
    color: colors.textSecondary,
    fontSize: 11,
  },
  conditionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  conditionChip: {
    flex: 1,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputWell,
    paddingVertical: 8,
    alignItems: 'center',
  },
  conditionChipActive: {
    borderColor: colors.accent,
    backgroundColor: 'rgba(20, 241, 149, 0.12)',
  },
  conditionText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  conditionTextActive: {
    color: colors.accent,
  },
  createRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  thresholdInput: {
    flex: 1,
    backgroundColor: colors.inputWell,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 14,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  ruleTitle: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  deleteButton: {
    padding: 4,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  successBanner: {
    backgroundColor: 'rgba(20, 241, 149, 0.12)',
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  successText: {
    color: colors.accent,
    fontSize: 12,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: 'rgba(255, 90, 110, 0.12)',
    borderColor: colors.negative,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    color: colors.negative,
    fontSize: 12,
  },
  retryButton: {
    backgroundColor: colors.inputWell,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  retryButtonText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  mutedText: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  mutedSmall: {
    color: colors.textMuted,
    fontSize: 11,
  },
  rowGap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  flexOne: {
    flex: 1,
  },
});
