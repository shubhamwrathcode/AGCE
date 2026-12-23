package com.agcx.exchange

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper

object LauncherBadge {
  const val CHANNEL_ID = "agce_default"
  private const val PREFS = "agce_badge"
  private const val KEY_COUNT = "count"
  private const val KEY_COUNTED_MESSAGES = "counted_message_ids"
  private const val MAX_COUNTED_MESSAGES = 50

  fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      return
    }
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    if (manager.getNotificationChannel(CHANNEL_ID) != null) {
      return
    }
    val channel =
        NotificationChannel(CHANNEL_ID, "General", NotificationManager.IMPORTANCE_HIGH).apply {
          setShowBadge(true)
          enableVibration(true)
        }
    manager.createNotificationChannel(channel)
  }

  fun getCount(context: Context): Int {
    return prefs(context).getInt(KEY_COUNT, 0).coerceAtLeast(0)
  }

  @Synchronized
  fun setCount(context: Context, count: Int): Int {
    val safeCount = count.coerceAtLeast(0)
    prefs(context).edit().putInt(KEY_COUNT, safeCount).apply()
    apply(context, safeCount)
    return safeCount
  }

  /**
   * Counts each push once. The receiver and the JS background handler both report the same
   * push, and JS can run seconds later, after other pushes have already arrived.
   */
  @Synchronized
  fun increment(context: Context, messageId: String?): Int {
    val prefs = prefs(context)
    val current = getCount(context)
    if (messageId.isNullOrBlank()) {
      return current
    }
    val counted =
        prefs.getString(KEY_COUNTED_MESSAGES, null)?.split('\n')?.filter { it.isNotEmpty() }
            ?: emptyList()
    if (messageId in counted) {
      apply(context, current)
      return current
    }
    val next = current + 1
    prefs
        .edit()
        .putInt(KEY_COUNT, next)
        .putString(
            KEY_COUNTED_MESSAGES,
            (counted + messageId).takeLast(MAX_COUNTED_MESSAGES).joinToString("\n"),
        )
        .apply()
    apply(context, next)
    return next
  }

  fun apply(context: Context, count: Int) {
    val appContext = context.applicationContext
    val packageName = appContext.packageName
    val launchIntent = appContext.packageManager.getLaunchIntentForPackage(packageName)
    val className = launchIntent?.component?.className ?: "$packageName.MainActivity"

    applyVivoBadge(appContext, packageName, className, count)
    applySamsungBadge(appContext, packageName, className, count)
    applyHuaweiBadge(appContext, packageName, className, count)
    applyCountToActiveNotifications(appContext, count)

    // FCM posts the tray notification slightly after the receive broadcast.
    Handler(Looper.getMainLooper())
        .postDelayed({ applyCountToActiveNotifications(appContext, getCount(appContext)) }, 750)
  }

  private fun prefs(context: Context) =
      context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun applyVivoBadge(
      context: Context,
      packageName: String,
      className: String,
      count: Int,
  ) {
    try {
      val intent = Intent("launcher.action.CHANGE_APPLICATION_NOTIFICATION_NUM")
      intent.putExtra("packageName", packageName)
      intent.putExtra("className", className)
      intent.putExtra("notificationNum", count)
      intent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
      context.sendBroadcast(intent)
    } catch (_: Exception) {
      /* vivo launcher badge is best-effort */
    }

    try {
      val intent = Intent("launcher.action.CHANGE_APPLICATION_NOTIFICATION_NUM")
      intent.setPackage("com.vivo.abe")
      intent.putExtra("packageName", packageName)
      intent.putExtra("className", className)
      intent.putExtra("notificationNum", count)
      context.sendBroadcast(intent)
    } catch (_: Exception) {
      /* newer vivo launchers listen on the explicit package */
    }
  }

  private fun applySamsungBadge(
      context: Context,
      packageName: String,
      className: String,
      count: Int,
  ) {
    try {
      val intent = Intent("android.intent.action.BADGE_COUNT_UPDATE")
      intent.putExtra("badge_count", count)
      intent.putExtra("badge_count_package_name", packageName)
      intent.putExtra("badge_count_class_name", className)
      context.sendBroadcast(intent)
    } catch (_: Exception) {
      /* Samsung launcher badge is best-effort */
    }
  }

  private fun applyHuaweiBadge(
      context: Context,
      packageName: String,
      className: String,
      count: Int,
  ) {
    try {
      val extras = Bundle()
      extras.putString("package", packageName)
      extras.putString("class", className)
      extras.putInt("badgenumber", count)
      context.contentResolver.call(
          Uri.parse("content://com.huawei.android.launcher.settings/badge/"),
          "change_badge",
          null,
          extras,
      )
    } catch (_: Exception) {
      /* Huawei launcher badge is best-effort */
    }
  }

  private fun applyCountToActiveNotifications(context: Context, count: Int) {
    try {
      val manager = context.getSystemService(NotificationManager::class.java) ?: return
      for (statusBarNotification in manager.activeNotifications) {
        if (statusBarNotification.packageName != context.packageName) {
          continue
        }
        val notification = statusBarNotification.notification ?: continue
        if (notification.number == count) {
          continue
        }
        notification.number = count
        notification.flags = notification.flags or android.app.Notification.FLAG_ONLY_ALERT_ONCE
        manager.notify(statusBarNotification.tag, statusBarNotification.id, notification)
      }
    } catch (_: Exception) {
      /* updating posted notifications is best-effort */
    }
  }
}
