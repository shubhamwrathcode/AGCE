import { Platform } from 'react-native';
import notifee, {
  AndroidBadgeIconType,
  AndroidImportance,
} from '@notifee/react-native';
import {
  applyNotificationBadge,
  clearNotificationBadge,
} from './notificationBadge';
import {
  PUSH_CHANNEL_ID,
  claimMessageId,
  hasSystemNotificationPayload,
  resolveNotificationContent,
  shouldDisplayWithNotifee,
  type RemoteMessageLike,
} from './notificationPayload';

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
    badge: true,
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
  const suppressBadge = appState === 'foreground';

  if (!showInApp && !shownBySystem) {
    return;
  }

  if (!showInApp) {
    if (message.messageId && !claimMessageId(message.messageId)) {
      return;
    }
    if (suppressBadge) {
      await clearNotificationBadge().catch(() => undefined);
      return;
    }
    // On iOS the NotificationService extension already counted this push.
    if (Platform.OS !== 'ios') {
      await applyNotificationBadge(message).catch(() => undefined);
    }
    return;
  }

  const content = resolveNotificationContent(message);
  if (!content || !claimMessageId(content.id)) {
    return;
  }

  const badgeCount = suppressBadge
    ? undefined
    : await applyNotificationBadge(message).catch(() => undefined);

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
      ...(badgeCount != null
        ? {
            badgeCount,
            badgeIconType: AndroidBadgeIconType.LARGE,
          }
        : {}),
    },
    ios: {
      ...(badgeCount != null ? { badgeCount } : {}),
      foregroundPresentationOptions: {
        alert: true,
        badge: !suppressBadge,
        sound: true,
      },
      sound: 'default',
    },
  });

  if (suppressBadge) {
    await clearNotificationBadge().catch(() => undefined);
  }
}
