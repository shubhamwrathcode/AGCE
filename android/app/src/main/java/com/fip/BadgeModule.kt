package com.agcx.exchange

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class BadgeModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "BadgeModule"

  @ReactMethod
  fun getBadgeCount(promise: Promise) {
    try {
      promise.resolve(LauncherBadge.getCount(reactContext))
    } catch (error: Exception) {
      promise.reject("BADGE_ERROR", error)
    }
  }

  @ReactMethod
  fun setBadgeCount(count: Int, promise: Promise) {
    try {
      promise.resolve(LauncherBadge.setCount(reactContext, count))
    } catch (error: Exception) {
      promise.reject("BADGE_ERROR", error)
    }
  }

  @ReactMethod
  fun applyBadge(messageId: String?, payloadCount: Int, promise: Promise) {
    try {
      val next =
          if (payloadCount >= 0) {
            LauncherBadge.setCount(reactContext, payloadCount)
          } else {
            LauncherBadge.increment(reactContext, messageId)
          }
      promise.resolve(next)
    } catch (error: Exception) {
      promise.reject("BADGE_ERROR", error)
    }
  }
}
