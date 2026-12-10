import notifee, { EventType } from '@notifee/react-native';
import messaging from '@react-native-firebase/messaging';
import { displayRemoteMessage } from './displayNotification';
import { isFirebaseReady } from './firebaseApp';
import { handleNotificationPress } from './notificationNavigation';
import { normalizeData } from './notificationPayload';

let backgroundHandlersRegistered = false;

function notificationData(
  data: Record<string, string | number | object> | undefined,
): Record<string, string> {
  return normalizeData(data);
}

/**
 * Registered once from index.js, outside React.
 * A second evaluation in the same runtime does not register the handlers again.
 */
export function registerBackgroundNotificationHandlers(): void {
  if (backgroundHandlersRegistered) {
    return;
  }
  backgroundHandlersRegistered = true;

  notifee.onBackgroundEvent(async ({ type, detail }) => {
    if (type !== EventType.PRESS && type !== EventType.ACTION_PRESS) {
      return;
    }
    const data = notificationData(detail.notification?.data);
    await handleNotificationPress(data, detail.notification?.id);
  });

  if (!isFirebaseReady()) {
    if (__DEV__) {
      console.log(
        '[Push] Firebase is not configured. Background FCM handler was not registered.',
      );
    }
    return;
  }

  try {
    messaging().setBackgroundMessageHandler(async remoteMessage => {
      try {
        if (__DEV__) {
          console.log('[Push] background message', remoteMessage?.messageId);
        }
        await displayRemoteMessage(remoteMessage, 'background');
      } catch (error) {
        if (__DEV__) {
          console.log('[Push] background display failed', error);
        }
      }
    });
  } catch (error) {
    if (__DEV__) {
      console.log('[Push] background handler registration failed', error);
    }
  }
}
