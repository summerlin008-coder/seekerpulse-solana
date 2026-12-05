import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import { serializeWidgetSnapshot } from '@/src/engine/alertEngine';
import type { TokenPulseItem, WidgetSnapshot } from '@/src/types/market';

export const WIDGET_SNAPSHOT_STORAGE_KEY = '@seekerpulse/widget_snapshot';

interface NativeSeekerWidgetBridge {
  updateSnapshot?: (snapshotJson: string) => Promise<void> | void;
  clearSnapshot?: () => Promise<void> | void;
}

/**
 * Serializes a live TokenPulseItem into a WidgetSnapshot, saves it in AsyncStorage,
 * and forwards it to any available native Android AppWidget bridge.
 */
export async function pinTokenToWidget(item: TokenPulseItem): Promise<WidgetSnapshot> {
  const snapshot = serializeWidgetSnapshot(item);
  const serialized = JSON.stringify(snapshot);
  await AsyncStorage.setItem(WIDGET_SNAPSHOT_STORAGE_KEY, serialized);

  if (Platform.OS === 'android') {
    const bridge = NativeModules.SeekerWidgetBridge as NativeSeekerWidgetBridge | undefined;
    if (bridge && typeof bridge.updateSnapshot === 'function') {
      try {
        await bridge.updateSnapshot(serialized);
      } catch {
        // Non-fatal when running in Expo Go or without custom native bridge registration
      }
    }
  }

  return snapshot;
}

/**
 * Reads the currently pinned WidgetSnapshot from AsyncStorage.
 */
export async function getPinnedWidgetSnapshot(): Promise<WidgetSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(WIDGET_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const candidate = parsed as Partial<WidgetSnapshot>;
    if (
      typeof candidate.symbol !== 'string' ||
      typeof candidate.name !== 'string' ||
      typeof candidate.priceUsd !== 'number' ||
      typeof candidate.updatedAt !== 'string' ||
      typeof candidate.attribution !== 'string' ||
      typeof candidate.deepLink !== 'string'
    ) {
      return null;
    }

    return {
      symbol: candidate.symbol,
      name: candidate.name,
      priceUsd: candidate.priceUsd,
      change24hPct:
        typeof candidate.change24hPct === 'number' && Number.isFinite(candidate.change24hPct)
          ? candidate.change24hPct
          : null,
      updatedAt: candidate.updatedAt,
      attribution: candidate.attribution,
      deepLink: candidate.deepLink,
    };
  } catch {
    return null;
  }
}

/**
 * Clears any pinned WidgetSnapshot from AsyncStorage.
 */
export async function clearPinnedWidgetSnapshot(): Promise<void> {
  await AsyncStorage.removeItem(WIDGET_SNAPSHOT_STORAGE_KEY);
  if (Platform.OS === 'android') {
    const bridge = NativeModules.SeekerWidgetBridge as NativeSeekerWidgetBridge | undefined;
    if (bridge && typeof bridge.clearSnapshot === 'function') {
      try {
        await bridge.clearSnapshot();
      } catch {
        // Safe no-op
      }
    }
  }
}
