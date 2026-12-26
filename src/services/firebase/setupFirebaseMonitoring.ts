import analytics from "@react-native-firebase/analytics";
import crashlytics from "@react-native-firebase/crashlytics";

/** Collection runs in release builds only. Debug / Metro stays off. */
const isMonitoringEnabled = !__DEV__;

/**
 * Turns on Analytics and Crashlytics collection for release builds.
 * Does not send email, phone, wallet address, or other personal data.
 */
export async function setupFirebaseMonitoring() {
  try {
    await crashlytics().setCrashlyticsCollectionEnabled(isMonitoringEnabled);
    await analytics().setAnalyticsCollectionEnabled(isMonitoringEnabled);
    if (isMonitoringEnabled) {
      await analytics().logAppOpen();
    }
  } catch (error) {
    if (__DEV__) { /* console.warn("[Firebase] monitoring setup failed", error); */ }
  }
}

export function recordFirebaseError(error: unknown, name = "AppError") {
  if (__DEV__) return;
  const normalized = error instanceof Error ? error : new Error(String(error));
  try {
    crashlytics().recordError(normalized, name);
  } catch {
    /* native module may be unavailable until the next rebuild */
  }
}
