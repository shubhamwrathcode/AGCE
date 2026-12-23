import { NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee from '@notifee/react-native';
import type { RemoteMessageLike } from './notificationPayload';

type BadgeNativeModule = {
  getBadgeCount?: () => Promise<number>;
  setBadgeCount?: (count: number) => Promise<number>;
  applyBadge?: (messageId: string | null, payloadCount: number) => Promise<number>;
};

const badgeModule = NativeModules.BadgeModule as BadgeNativeModule | undefined;

export const BADGE_COUNT_KEY = 'PUSH_BADGE_COUNT';

function readBadge(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }
  const badge = Number(value);
  if (!Number.isFinite(badge) || badge < 0) {
    return null;
  }
  return badge;
}

function readPayloadBadge(message: RemoteMessageLike): number | null {
  const notification = message.notification as
    | { ios?: { badge?: string | number }; android?: { count?: string | number } }
    | null
    | undefined;

  return (
    readBadge(notification?.ios?.badge) ??
    readBadge(notification?.android?.count) ??
    readBadge(message.data?.badge) ??
    readBadge(message.data?.badgeCount) ??
    readBadge(message.data?.notification_count)
  );
}

async function readStoredBadgeCount(): Promise<number> {
  const raw = await AsyncStorage.getItem(BADGE_COUNT_KEY).catch(() => null);
  const stored = Number(raw);
  if (!Number.isFinite(stored) || stored < 0) {
    return 0;
  }
  return stored;
}

async function writeStoredBadgeCount(count: number): Promise<void> {
  await AsyncStorage.setItem(BADGE_COUNT_KEY, String(count)).catch(() => {});
}

async function applyAndroidBadge(
  message: RemoteMessageLike,
  fromPayload: number | null,
): Promise<number> {
  if (typeof badgeModule?.applyBadge === 'function') {
    return badgeModule.applyBadge(message.messageId ?? null, fromPayload ?? -1);
  }

  const current =
    typeof badgeModule?.getBadgeCount === 'function'
      ? await badgeModule.getBadgeCount()
      : await readStoredBadgeCount();
  const next = fromPayload ?? current + 1;
  if (typeof badgeModule?.setBadgeCount === 'function') {
    await badgeModule.setBadgeCount(next);
  }
  return next;
}

/**
 * Notifee get/setBadgeCount are iOS-only. Android launchers read the count
 * from the notification itself (`android.badgeCount`) and OEM badge APIs.
 */
export async function applyNotificationBadge(
  message: RemoteMessageLike,
): Promise<number> {
  const fromPayload = readPayloadBadge(message);

  if (Platform.OS === 'android') {
    const next = await applyAndroidBadge(message, fromPayload);
    await writeStoredBadgeCount(next);
    return next;
  }

  let next = fromPayload;
  if (next == null) {
    const current = await notifee.getBadgeCount().catch(() => 0);
    next = current + 1;
  }

  await writeStoredBadgeCount(next);
  await notifee.setBadgeCount(next);
  return next;
}

export async function clearNotificationBadge(): Promise<void> {
  await writeStoredBadgeCount(0);
  if (Platform.OS === 'ios') {
    await notifee.setBadgeCount(0).catch(() => {});
    return;
  }
  if (typeof badgeModule?.setBadgeCount === 'function') {
    await badgeModule.setBadgeCount(0).catch(() => {});
  }
}
