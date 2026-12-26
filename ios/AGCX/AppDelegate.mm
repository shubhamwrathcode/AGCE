#import "AppDelegate.h"

#import <React/RCTBundleURLProvider.h>
#import <React/RCTRootView.h>
#import <ReactAppDependencyProvider/RCTAppDependencyProvider.h>
#import <GoogleSignIn/GoogleSignIn.h>
#import <UserNotifications/UserNotifications.h>

#if __has_include(<Firebase.h>)
#import <Firebase.h>
#endif

#if __has_include(<FirebaseMessaging/FirebaseMessaging.h>)
#import <FirebaseMessaging/FirebaseMessaging.h>
#endif

// Keep both values in sync with NotificationService.m, which increments the count.
static NSString *const kBadgeAppGroup = @"group.com.agcx.exchange";
static NSString *const kBadgeCountKey = @"PUSH_BADGE_COUNT";

static void ResetStoredBadgeCount(void) {
  NSUserDefaults *defaults = [[NSUserDefaults alloc] initWithSuiteName:kBadgeAppGroup];
  [defaults setInteger:0 forKey:kBadgeCountKey];
}

@interface AppDelegate () <UNUserNotificationCenterDelegate>
@end

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application
    didFinishLaunchingWithOptions:(NSDictionary *)launchOptions {
  self.moduleName = @"AGCX";
  self.dependencyProvider = [RCTAppDependencyProvider new];
  self.initialProps = @{};

#if __has_include(<Firebase.h>)
  if ([FIRApp defaultApp] == nil) {
    NSString *firebasePlistPath = [[NSBundle mainBundle] pathForResource:@"GoogleService-Info" ofType:@"plist"];
    if (firebasePlistPath != nil) {
      [FIRApp configure];
    }
  }
#endif

  [UNUserNotificationCenter currentNotificationCenter].delegate = self;

  return [super application:application
      didFinishLaunchingWithOptions:launchOptions];
}

// Clears the icon badge as soon as the app opens, without waiting for JS.
- (void)applicationDidBecomeActive:(UIApplication *)application {
  ResetStoredBadgeCount();
  if (@available(iOS 16.0, *)) {
    [[UNUserNotificationCenter currentNotificationCenter] setBadgeCount:0
                                                  withCompletionHandler:nil];
  } else {
    // 0 would also remove delivered notifications from the tray; -1 only clears the badge.
    application.applicationIconBadgeNumber = -1;
  }
}

- (void)application:(UIApplication *)application
    didRegisterForRemoteNotificationsWithDeviceToken:(NSData *)deviceToken {
  (void)application;
#if __has_include(<FirebaseMessaging/FirebaseMessaging.h>)
  [FIRMessaging messaging].APNSToken = deviceToken;
#else
  (void)deviceToken;
#endif
}

- (void)application:(UIApplication *)application
    didFailToRegisterForRemoteNotificationsWithError:(NSError *)error {
  (void)application;
  NSLog(@"[Push] APNs registration failed: %@", error);
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)center
        willPresentNotification:(UNNotification *)notification
          withCompletionHandler:(void (^)(UNNotificationPresentationOptions))completionHandler {
  (void)center;
  // The app is open, so this push must not count towards the icon badge.
  ResetStoredBadgeCount();
  completionHandler(
      UNNotificationPresentationOptionBanner |
      UNNotificationPresentationOptionList |
      UNNotificationPresentationOptionSound);
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)center
    didReceiveNotificationResponse:(UNNotificationResponse *)response
             withCompletionHandler:(void (^)(void))completionHandler {
  (void)center;
  (void)response;
  completionHandler();
}

- (BOOL)application:(UIApplication *)application
            openURL:(NSURL *)url
            options:(NSDictionary<UIApplicationOpenURLOptionsKey,id> *)options {
  if ([GIDSignIn.sharedInstance handleURL:url]) {
    return YES;
  }
  return [super application:application openURL:url options:options];
}

- (void)customizeRootView:(RCTRootView *)rootView {
  // Same as LaunchScreen.storyboard / splash video background, so there is no white
  // flash between the launch screen and the first JS render.
  rootView.backgroundColor = [UIColor colorWithRed:23.0 / 255.0
                                             green:28.0 / 255.0
                                              blue:34.0 / 255.0
                                             alpha:1.0];
}

- (NSURL *)sourceURLForBridge:(RCTBridge *)bridge {
  return [self bundleURL];
}

- (NSURL *)bundleURL {
#if DEBUG
  return
      [[RCTBundleURLProvider sharedSettings] jsBundleURLForBundleRoot:@"index"];
#else
  return [[NSBundle mainBundle] URLForResource:@"main"
                                 withExtension:@"jsbundle"];
#endif
}

@end