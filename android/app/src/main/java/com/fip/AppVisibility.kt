package com.agcx.exchange

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.content.Context
import android.os.Bundle

object AppVisibility {
  @Volatile private var startedCount = 0

  val inForeground: Boolean
    get() = startedCount > 0

  fun register(application: Application) {
    application.registerActivityLifecycleCallbacks(
        object : Application.ActivityLifecycleCallbacks {
          override fun onActivityStarted(activity: Activity) {
            startedCount += 1
          }

          override fun onActivityStopped(activity: Activity) {
            startedCount = (startedCount - 1).coerceAtLeast(0)
          }

          override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}

          override fun onActivityResumed(activity: Activity) {}

          override fun onActivityPaused(activity: Activity) {}

          override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}

          override fun onActivityDestroyed(activity: Activity) {}
        },
    )
  }

  fun isAppOpen(context: Context): Boolean {
    if (startedCount > 0) {
      return true
    }
    return try {
      val activityManager = context.getSystemService(ActivityManager::class.java) ?: return false
      val process =
          activityManager.runningAppProcesses?.firstOrNull {
            it.processName == context.packageName
          }
      process?.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
    } catch (_: Exception) {
      false
    }
  }
}
