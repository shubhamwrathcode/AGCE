import { Platform } from 'react-native';
import notifee, { AndroidImportance } from '@notifee/react-native';
import {
  PUSH_CHANNEL_ID,
  claimMessageId,
  hasSystemNotificationPayload,
  resolveNotificationContent,
  shouldDisplayWithNotifee,
  type RemoteMessageLike,
} from './notificationPayload';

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

async function applyIosBadge(
  message: RemoteMessageLike,
): Promise<number | undefined> {
  if (Platform.OS !== 'ios') {
    return undefined;
  }

  const notification = message.notification as
    | {ios?: {badge?: string | number}}
    | null
    | undefined;
  const fromPayload =
    readBadge(notification?.ios?.badge) ??
    readBadge(message.data?.badge) ??
    readBadge(message.data?.badgeCount);

  if (fromPayload != null) {
    await notifee.setBadgeCount(fromPayload);
    return fromPayload;
  }

  const current = await notifee.getBadgeCount().catch(() => 0);
  const next = current + 1;
  await notifee.setBadgeCount(next);
  return next;
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  await notifee.createChannel({
    id: PUSH_CHANNEL_ID,
    name: 'General',
    importance: AndroidImportance.HIGH,
    sound: 'default',
    vibration: true,
  });
}

export async function displayRemoteMessage(
  message: RemoteMessageLike | null | undefined,
  appState: 'foreground' | 'background',
): Promise<void> {
  if (!message) {
    return;
  }

  const showInApp = shouldDisplayWithNotifee(message, appState);
  const shownBySystem =
    appState === 'background' && hasSystemNotificationPayload(message);

  if (!showInApp && !shownBySystem) {
    return;
  }

  if (!showInApp) {
    if (message.messageId && !claimMessageId(message.messageId)) {
      return;
    }
    await applyIosBadge(message).catch(() => undefined);
    return;
  }

  const content = resolveNotificationContent(message);
  if (!content || !claimMessageId(content.id)) {
    return;
  }

  const badgeCount = await applyIosBadge(message).catch(() => undefined);

  await ensureAndroidChannel();

  await notifee.displayNotification({
    ...(content.id ? { id: content.id } : {}),
    title: content.title,
    body: content.body,
    data: content.data,
    android: {
      channelId: PUSH_CHANNEL_ID,
      smallIcon: 'ic_notification',
      color: '#1E56F5',
      pressAction: {
        id: 'default',
        launchActivity: 'default',
      },
      importance: AndroidImportance.HIGH,
    },
    ios: {
      ...(badgeCount != null ? {badgeCount} : {}),
      foregroundPresentationOptions: {
        alert: true,
        badge: true,
        sound: true,
      },
      sound: 'default',
    },
  });
}
