import * as routes from '../../navigation/routes';

export const PUSH_CHANNEL_ID = 'agce_default';
export const PENDING_NOTIFICATION_KEY = 'PUSH_NOTIFICATION_PENDING_NAV';

const SCREEN_KEYS = ['screen', 'route', 'screenName', 'routeName'];

const ROUTE_NAMES = new Set(
  Object.values(routes).filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  ),
);

export type RemoteMessageLike = {
  messageId?: string;
  notification?: {
    title?: string;
    body?: string;
  } | null;
  data?: Record<string, unknown> | null;
};

export type NotificationContent = {
  id: string;
  title: string;
  body: string;
  data: Record<string, string>;
};

export type NotificationTarget = {
  route: string;
  params: Record<string, unknown>;
};

const displayedMessageIds = new Set<string>();

function readText(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

export function normalizeData(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const data: Record<string, string> = {};
  Object.keys(raw as Record<string, unknown>).forEach(key => {
    const value = (raw as Record<string, unknown>)[key];
    if (value == null) {
      return;
    }
    if (typeof value === 'string') {
      data[key] = value;
      return;
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      data[key] = String(value);
      return;
    }
    try {
      data[key] = JSON.stringify(value);
    } catch {
      // Skip values that cannot be stored on a notification.
    }
  });
  return data;
}

function parseParams(raw: string | undefined): Record<string, unknown> | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

export function hasSystemNotificationPayload(
  message: RemoteMessageLike | null | undefined,
): boolean {
  if (!message?.notification) {
    return false;
  }
  return Boolean(
    readText(message.notification.title) || readText(message.notification.body),
  );
}

/**
 * Foreground messages are always drawn by Notifee.
 * Background and quit messages that already include a notification payload are
 * drawn by the OS, so Notifee must not draw them again.
 */
export function shouldDisplayWithNotifee(
  message: RemoteMessageLike | null | undefined,
  appState: 'foreground' | 'background',
): boolean {
  if (!message) {
    return false;
  }
  if (appState === 'background' && hasSystemNotificationPayload(message)) {
    return false;
  }
  return resolveNotificationContent(message) != null;
}

export function resolveNotificationContent(
  message: RemoteMessageLike | null | undefined,
): NotificationContent | null {
  if (!message) {
    return null;
  }

  const data = normalizeData(message.data);
  if (message.messageId && !data.messageId) {
    data.messageId = message.messageId;
  }

  const title =
    readText(message.notification?.title) ||
    readText(data.title) ||
    readText(data.notification_title);
  const body =
    readText(message.notification?.body) ||
    readText(data.body) ||
    readText(data.message) ||
    readText(data.notification_body);

  if (!title && !body && Object.keys(data).length === 0) {
    return null;
  }

  return {
    id: message.messageId || data.messageId || '',
    title: title || 'AGCE',
    body: body || (title ? '' : 'You have a new notification'),
    data,
  };
}

export function claimMessageId(messageId: string | undefined): boolean {
  if (!messageId) {
    return true;
  }
  if (displayedMessageIds.has(messageId)) {
    return false;
  }
  displayedMessageIds.add(messageId);
  if (displayedMessageIds.size > 50) {
    const oldest = displayedMessageIds.values().next().value;
    if (oldest) {
      displayedMessageIds.delete(oldest);
    }
  }
  return true;
}

export function resolveNotificationTarget(
  data: Record<string, string> | null | undefined,
): NotificationTarget {
  const payload = data || {};
  let requested = '';

  for (let index = 0; index < SCREEN_KEYS.length; index += 1) {
    const value = readText(payload[SCREEN_KEYS[index]]);
    if (value) {
      requested = value;
      break;
    }
  }

  const route =
    requested && ROUTE_NAMES.has(requested)
      ? requested
      : routes.NOTIFICATION_SCREEN;
  const parsedParams = parseParams(payload.params);

  return {
    route,
    params: parsedParams ? {...payload, ...parsedParams} : {...payload},
  };
}

export function pressKey(
  data: Record<string, string> | null | undefined,
  pressId?: string | null,
): string {
  if (pressId) {
    return pressId;
  }
  if (data?.messageId) {
    return data.messageId;
  }
  if (data?.notificationId) {
    return data.notificationId;
  }
  try {
    return JSON.stringify(data || {});
  } catch {
    return 'notification-press';
  }
}
