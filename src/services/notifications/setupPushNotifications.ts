import { AppState, PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee, { AndroidImportance, EventType } from '@notifee/react-native';
import messaging from '@react-native-firebase/messaging';
import { FCM_TOKEN_KEY } from '../../helper/Constants';
import { displayRemoteMessage } from './displayNotification';
import { isFirebaseReady } from './firebaseApp';
import { clearNotificationBadge } from './notificationBadge';
import {
  clearPendingNotification,
  handleNotificationPress,
  readPendingNotification,
} from './notificationNavigation';
import { PUSH_CHANNEL_ID, normalizeData } from './notificationPayload';

let pushReady: Promise<void> | null = null;
let launchNotificationConsumed = false;

const IOS_PUSH_PERMISSION = {
  alert: true,
  badge: true,
  sound: true,
};

function delay(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, ms);
  });
}

async function clearAppBadge(): Promise<void> {
  await clearNotificationBadge();
}

async function requestPushPermission(): Promise<void> {
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    );
  }

  const notifeePermission = await notifee.requestPermission(
    Platform.OS === 'ios' ? IOS_PUSH_PERMISSION : undefined,
  );
  if (__DEV__) {
    console.log('[Push] notification permission', notifeePermission.authorizationStatus);
  }

  if (!isFirebaseReady()) {
    return;
  }

  const firebasePermission = await messaging().requestPermission(
    Platform.OS === 'ios' ? IOS_PUSH_PERMISSION : undefined,
  );
  if (__DEV__) {
    console.log('[Push] Firebase permission', firebasePermission);
  }

  if (Platform.OS === 'ios') {
    try {
      await messaging().registerDeviceForRemoteMessages();
    } catch (error) {
      if (__DEV__) {
        console.log('[Push] iOS remote registration failed', error);
      }
    }
  }
}

async function fetchFcmToken(): Promise<string | null> {
  if (Platform.OS !== 'ios') {
    return messaging().getToken();
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      const apnsToken = await messaging().getAPNSToken();
      if (!apnsToken) {
        if (__DEV__) {
          console.log('[Push] APNs token is not ready');
        }
      } else if (__DEV__) {
        console.log('[Push] APNs token ready');
      }

      const token = await messaging().getToken();
      if (token) {
        if (__DEV__) {
          console.log('[Push] FCM token generated');
        }
        return token;
      }
    } catch (error) {
      lastError = error;
    }
    await delay(500);
  }

  if (__DEV__) {
    console.log('[Push] iOS FCM token was not ready', lastError);
  }
  return null;
}

async function saveFcmToken(token: string | null | undefined): Promise<void> {
  if (!token) {
    return;
  }
  await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
  if (__DEV__) {
    console.log('[Push] FCM token saved', token);
  }
}

async function ensurePushReady(): Promise<void> {
  if (Platform.OS === 'android') {
    await notifee.createChannel({
      id: PUSH_CHANNEL_ID,
      name: 'General',
      importance: AndroidImportance.HIGH,
      sound: 'default',
      vibration: true,
      badge: true,
    });
  }

  await requestPushPermission();

  if (!isFirebaseReady()) {
    if (__DEV__) {
      console.log('[Push] Firebase is not configured. FCM token was not requested.');
    }
    return;
  }

  await saveFcmToken(await fetchFcmToken());
}

function ensurePushReadyOnce(): Promise<void> {
  if (!pushReady) {
    pushReady = ensurePushReady().catch(error => {
      pushReady = null;
      throw error;
    });
  }
  return pushReady;
}

async function consumeLaunchNotification(): Promise<void> {
  if (launchNotificationConsumed) {
    return;
  }
  launchNotificationConsumed = true;

  const notifeeInitial = await notifee.getInitialNotification().catch(() => null);
  if (notifeeInitial?.notification) {
    await clearPendingNotification();
    await handleNotificationPress(
      normalizeData(notifeeInitial.notification.data),
      notifeeInitial.notification.id,
    );
    return;
  }

  if (isFirebaseReady()) {
    const initialMessage = await messaging()
      .getInitialNotification()
      .catch(() => null);
    if (initialMessage) {
      await clearPendingNotification();
      const data = normalizeData(initialMessage.data);
      if (initialMessage.messageId) {
        data.messageId = initialMessage.messageId;
      }
      await handleNotificationPress(data, initialMessage.messageId);
      return;
    }
  }

  const pending = await readPendingNotification();
  if (pending) {
    await clearPendingNotification();
    await handleNotificationPress(pending.data, pending.pressId);
  }
}

export function setupPushNotifications(): () => void {
  const unsubscribers: Array<() => void> = [];

  // iOS can start the app in the background for a push; keep the badge until it is opened.
  if (Platform.OS !== 'ios' || AppState.currentState === 'active') {
    void clearAppBadge();
  }
  const appStateSubscription = AppState.addEventListener('change', state => {
    if (state === 'active') {
      void clearAppBadge();
    }
  });
  unsubscribers.push(() => appStateSubscription.remove());

  try {
    void ensurePushReadyOnce()
      .then(() => consumeLaunchNotification())
      .catch(error => {
        if (__DEV__) {
          console.log('[Push] setup failed', error);
        }
      });

    if (isFirebaseReady()) {
      unsubscribers.push(
        messaging().onMessage(async remoteMessage => {
          try {
            if (__DEV__) {
              console.log('[Push] foreground message', remoteMessage?.messageId);
            }
            await displayRemoteMessage(remoteMessage, 'foreground');
          } catch (error) {
            if (__DEV__) {
              console.log('[Push] foreground display failed', error);
            }
          }
        }),
      );

      unsubscribers.push(
        messaging().onNotificationOpenedApp(remoteMessage => {
          const data = normalizeData(remoteMessage?.data);
          if (remoteMessage?.messageId) {
            data.messageId = remoteMessage.messageId;
          }
          void handleNotificationPress(data, remoteMessage?.messageId);
        }),
      );

      unsubscribers.push(
        messaging().onTokenRefresh(token => {
          void saveFcmToken(token).catch(error => {
            if (__DEV__) {
              console.log('[Push] token refresh failed', error);
            }
          });
        }),
      );
    }

    unsubscribers.push(
      notifee.onForegroundEvent(({ type, detail }) => {
        if (type !== EventType.PRESS && type !== EventType.ACTION_PRESS) {
          return;
        }
        void handleNotificationPress(
          normalizeData(detail.notification?.data),
          detail.notification?.id,
        );
      }),
    );
  } catch (error) {
    if (__DEV__) {
      console.log('[Push] listener setup failed', error);
    }
  }

  return () => {
    unsubscribers.forEach(unsubscribe => {
      try {
        unsubscribe();
      } catch {
        // Listener already removed.
      }
    });
  };
}
