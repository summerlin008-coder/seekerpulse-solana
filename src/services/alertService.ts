import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AndroidImportance,
  AndroidNotificationPriority,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type NotificationTriggerInput,
} from 'expo-notifications';
import { Platform } from 'react-native';
import {
  COINGECKO_ATTRIBUTION,
  evaluateAlertRules,
  type TriggeredAlertEvent,
} from '@/src/engine/alertEngine';
import { formatUsd } from '@/src/engine/quoteEngine';
import type { PriceAlertRule, TokenPulseItem } from '@/src/types/market';

export const ALERT_RULES_STORAGE_KEY = '@seekerpulse/alert_rules';
export const PRICE_ALERTS_CHANNEL_ID = 'price-alerts';

try {
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      priority: AndroidNotificationPriority.HIGH,
    }),
  });
} catch {
  // Safe no-op in non-native/headless test environments
}

export interface NotificationPermissionState {
  granted: boolean;
  status: string;
  canAskAgain: boolean;
}

export interface AlertCheckResult {
  triggeredCount: number;
  triggered: TriggeredAlertEvent[];
  updatedRules: PriceAlertRule[];
  notificationIds: string[];
}

async function ensurePriceAlertsChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await setNotificationChannelAsync(PRICE_ALERTS_CHANNEL_ID, {
    name: 'SeekerPulse Price Alerts',
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 220, 140, 220],
    lightColor: '#14F195',
    sound: 'default',
    description: 'Live Solana token price and volatility alerts powered by CoinGecko API.',
  });
}

/**
 * Ensures the Android notification channel exists and requests notification permissions if needed.
 */
export async function ensureNotificationPermission(): Promise<NotificationPermissionState> {
  await ensurePriceAlertsChannel();

  const existing = await getPermissionsAsync();
  if (existing.granted) {
    return {
      granted: true,
      status: existing.status,
      canAskAgain: existing.canAskAgain,
    };
  }

  const requested = await requestPermissionsAsync();
  return {
    granted: requested.granted,
    status: requested.status,
    canAskAgain: requested.canAskAgain,
  };
}

/**
 * Loads persisted PriceAlertRule[] from AsyncStorage.
 */
export async function loadAlertRules(): Promise<PriceAlertRule[]> {
  try {
    const raw = await AsyncStorage.getItem(ALERT_RULES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PriceAlertRule =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as PriceAlertRule).id === 'string' &&
        typeof (item as PriceAlertRule).symbol === 'string' &&
        typeof (item as PriceAlertRule).mintOrId === 'string' &&
        typeof (item as PriceAlertRule).threshold === 'number',
    );
  } catch {
    return [];
  }
}

/**
 * Persists PriceAlertRule[] into AsyncStorage.
 */
export async function saveAlertRules(rules: PriceAlertRule[]): Promise<void> {
  await AsyncStorage.setItem(ALERT_RULES_STORAGE_KEY, JSON.stringify(rules));
}

function buildTrigger(): NotificationTriggerInput {
  return Platform.OS === 'android' ? { channelId: PRICE_ALERTS_CHANNEL_ID } : null;
}

/**
 * Evaluates stored alert rules against live TokenPulseItem data, schedules local notifications
 * for newly triggered rules, and persists updated cooldown timestamps.
 */
export async function checkAndFireAlerts(items: TokenPulseItem[]): Promise<AlertCheckResult> {
  const rules = await loadAlertRules();
  if (rules.length === 0 || items.length === 0) {
    return {
      triggeredCount: 0,
      triggered: [],
      updatedRules: rules,
      notificationIds: [],
    };
  }

  const { triggered, updatedRules } = evaluateAlertRules(rules, items);
  const notificationIds: string[] = [];

  if (triggered.length > 0) {
    const permission = await ensureNotificationPermission();
    if (permission.granted) {
      for (const event of triggered) {
        const id = await scheduleNotificationAsync({
          content: {
            title: `${event.item.symbol} Price Alert`,
            body: `${event.message} (${COINGECKO_ATTRIBUTION})`,
            sound: 'default',
            data: {
              ruleId: event.rule.id,
              symbol: event.item.symbol,
              mintOrId: event.rule.mintOrId,
              priceUsd: event.item.priceUsd,
              deepLink: `seekerpulse://token/${encodeURIComponent(event.item.mint ?? event.item.id)}`,
            },
          },
          trigger: buildTrigger(),
        });
        notificationIds.push(id);
      }
    }
    await saveAlertRules(updatedRules);
  }

  return {
    triggeredCount: triggered.length,
    triggered,
    updatedRules,
    notificationIds,
  };
}

/**
 * Sends a clearly labeled test Android notification so judges can verify notification permissions and delivery.
 */
export async function sendJudgeTestAlert(
  sampleSymbol: string = 'SOL',
  samplePrice?: number,
): Promise<string> {
  const permission = await ensureNotificationPermission();
  if (!permission.granted) {
    throw new Error(
      `Notification permission ${permission.status}. Grant notification permission in Android Settings to test alert delivery.`,
    );
  }

  const symbolClean = sampleSymbol.trim().toUpperCase() || 'SOL';
  const priceText =
    typeof samplePrice === 'number' && Number.isFinite(samplePrice)
      ? ` (${symbolClean} @ ${formatUsd(samplePrice)})`
      : '';

  return scheduleNotificationAsync({
    content: {
      title: `SeekerPulse Test Alert — ${symbolClean}`,
      body: `Test Android notification delivery verified${priceText}. ${COINGECKO_ATTRIBUTION}`,
      sound: 'default',
      data: {
        testNotification: true,
        channelId: PRICE_ALERTS_CHANNEL_ID,
        symbol: symbolClean,
      },
    },
    trigger: buildTrigger(),
  });
}
