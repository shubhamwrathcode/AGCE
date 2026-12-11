import { Platform } from 'react-native';
import notifee, { AndroidImportance } from '@notifee/react-native';
import {
  PUSH_CHANNEL_ID,
  claimMessageId,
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
  });
}

export async function displayRemoteMessage(
  message: RemoteMessageLike | null | undefined,
  appState: 'foreground' | 'background',
): Promise<void> {
  if (!shouldDisplayWithNotifee(message, appState)) {
    return;
  }

  const content = resolveNotificationContent(message);
  if (!content || !claimMessageId(content.id)) {
    return;
  }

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
      foregroundPresentationOptions: {
        alert: true,
        badge: true,
        sound: true,
      },
      sound: 'default',
    },
  });
}
