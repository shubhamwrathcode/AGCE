package com.agcx.exchange

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BadgeFcmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != "com.google.android.c2dm.intent.RECEIVE") {
      return
    }
    val extras = intent.extras ?: return
    val messageId =
        extras.getString("google.message_id")
            ?: extras.getString("message_id")
            ?: extras.getString("gcm.message_id")
    // FCM also delivers broadcasts that carry no message id. They are not pushes to count.
    if (messageId.isNullOrBlank()) {
      return
    }
    if (AppVisibility.isAppOpen(context)) {
      LauncherBadge.setCount(context, 0)
      return
    }

    val payloadCount = readPayloadCount(extras)
    if (payloadCount != null) {
      LauncherBadge.setCount(context, payloadCount)
      return
    }
    LauncherBadge.increment(context, messageId)
  }

  private fun readPayloadCount(extras: android.os.Bundle): Int? {
    val keys =
        arrayOf(
            "badge",
            "badgeCount",
            "notification_count",
            "gcm.notification.notification_count",
            "gcm.notification.badge",
        )
    for (key in keys) {
      val raw = extras.getString(key) ?: extras.get(key)?.toString() ?: continue
      val value = raw.toIntOrNull() ?: continue
      if (value >= 0) {
        return value
      }
    }
    return null
  }
}
