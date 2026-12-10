import {
  claimMessageId,
  resolveNotificationContent,
  resolveNotificationTarget,
  shouldDisplayWithNotifee,
} from './notificationPayload';

describe('push notification payload', () => {
  it('displays a foreground message and skips a system notification already shown in the background', () => {
    const message = {
      messageId: 'msg-1',
      notification: { title: 'Deposit', body: 'USDT received' },
      data: { screen: 'WALLET_SCREEN', orderId: '42' },
    };

    expect(shouldDisplayWithNotifee(message, 'foreground')).toBe(true);
    expect(shouldDisplayWithNotifee(message, 'background')).toBe(false);
  });

  it('displays a data-only message when the app is backgrounded or quit', () => {
    const message = {
      messageId: 'msg-2',
      data: { title: 'Alert', body: 'Price moved', screen: 'HOME_SCREEN' },
    };

    expect(shouldDisplayWithNotifee(message, 'background')).toBe(true);
    expect(resolveNotificationContent(message)).toMatchObject({
      title: 'Alert',
      body: 'Price moved',
    });
  });

  it('uses a safe title and body when the payload omits them', () => {
    const content = resolveNotificationContent({
      messageId: 'msg-3',
      data: { screen: 'NOTIFICATION_SCREEN' },
    });

    expect(content).toMatchObject({
      title: 'AGCE',
      body: 'You have a new notification',
      data: { screen: 'NOTIFICATION_SCREEN', messageId: 'msg-3' },
    });
  });

  it('ignores an empty message', () => {
    expect(resolveNotificationContent(null)).toBeNull();
    expect(resolveNotificationContent({})).toBeNull();
    expect(shouldDisplayWithNotifee(undefined, 'foreground')).toBe(false);
  });

  it('opens a known screen and falls back to the notification list', () => {
    expect(
      resolveNotificationTarget({
        screen: 'WALLET_SCREEN',
        params: '{"coin":"BTC"}',
      }),
    ).toMatchObject({
      route: 'WALLET_SCREEN',
      params: { coin: 'BTC', screen: 'WALLET_SCREEN' },
    });

    expect(resolveNotificationTarget({ screen: 'NOT_A_SCREEN' }).route).toBe(
      'NOTIFICATION_SCREEN',
    );
    expect(resolveNotificationTarget({ params: '{bad' }).route).toBe(
      'NOTIFICATION_SCREEN',
    );
  });

  it('claims each message id once so the same push is not shown twice', () => {
    expect(claimMessageId('dup-1')).toBe(true);
    expect(claimMessageId('dup-1')).toBe(false);
    expect(claimMessageId('dup-2')).toBe(true);
    expect(claimMessageId(undefined)).toBe(true);
  });
});
