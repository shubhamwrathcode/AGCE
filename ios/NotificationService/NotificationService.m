#import "NotificationService.h"

// Keep both values in sync with AppDelegate.mm, which resets the count.
static NSString *const kBadgeAppGroup = @"group.com.agcx.exchange";
static NSString *const kBadgeCountKey = @"PUSH_BADGE_COUNT";

@interface NotificationService ()

@property(nonatomic, copy) void (^contentHandler)(UNNotificationContent *content);
@property(nonatomic, strong) UNMutableNotificationContent *bestAttemptContent;

@end

@implementation NotificationService

/// iOS can run several requests in the same extension process, so the
/// read-and-write of the shared count is serialized.
+ (NSInteger)incrementBadgeCount {
  @synchronized(self) {
    NSUserDefaults *defaults = [[NSUserDefaults alloc] initWithSuiteName:kBadgeAppGroup];
    NSInteger next = MAX(0, [defaults integerForKey:kBadgeCountKey]) + 1;
    [defaults setInteger:next forKey:kBadgeCountKey];
    return next;
  }
}

/// Runs for every alert push sent with `mutable-content: 1`, even when the app is closed.
- (void)didReceiveNotificationRequest:(UNNotificationRequest *)request
                   withContentHandler:(void (^)(UNNotificationContent *_Nonnull))contentHandler {
  self.contentHandler = contentHandler;
  self.bestAttemptContent = [request.content mutableCopy];
  self.bestAttemptContent.badge = @([NotificationService incrementBadgeCount]);
  contentHandler(self.bestAttemptContent);
}

- (void)serviceExtensionTimeWillExpire {
  if (self.contentHandler != nil && self.bestAttemptContent != nil) {
    self.contentHandler(self.bestAttemptContent);
  }
}

@end
