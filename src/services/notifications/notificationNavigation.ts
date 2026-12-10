import AsyncStorage from '@react-native-async-storage/async-storage';
import NavigationService from '../../navigation/NavigationService';
import {
  PENDING_NOTIFICATION_KEY,
  pressKey,
  resolveNotificationTarget,
} from './notificationPayload';

const consumedPresses = new Set<string>();

type PendingPress = {
  data?: Record<string, string>;
  pressId?: string;
};

export async function readPendingNotification(): Promise<PendingPress | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_NOTIFICATION_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    return {
      data:
        parsed.data && typeof parsed.data === 'object' ? parsed.data : {},
      pressId: typeof parsed.pressId === 'string' ? parsed.pressId : undefined,
    };
  } catch {
    return null;
  }
}

export async function clearPendingNotification(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PENDING_NOTIFICATION_KEY);
  } catch {
    // Storage failures should not block opening the app.
  }
}

export async function handleNotificationPress(
  data?: Record<string, string> | null,
  pressId?: string | null,
): Promise<void> {
  const key = pressKey(data, pressId);
  if (consumedPresses.has(key)) {
    return;
  }
  consumedPresses.add(key);

  const target = resolveNotificationTarget(data);
  const open = () => {
    try {
      NavigationService.navigate(target.route, target.params);
    } catch (error) {
      if (__DEV__) {
        console.log('[Push] navigation failed', error);
      }
    }
  };

  if (NavigationService.isNavigationReady()) {
    await clearPendingNotification();
    open();
    return;
  }

  try {
    await AsyncStorage.setItem(
      PENDING_NOTIFICATION_KEY,
      JSON.stringify({ data: data || {}, pressId: key }),
    );
  } catch {
    // The in-memory waiter below still opens the screen once navigation is ready.
  }

  NavigationService.runWhenNavigationReady(() => {
    clearPendingNotification();
    open();
  });
}
