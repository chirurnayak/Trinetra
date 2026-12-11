package com.trinetra.trinetra_mobile

import android.view.KeyEvent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    companion object {
        private const val METHOD_CHANNEL = "com.trinetra.trinetra_mobile/volume_control"
        private const val EVENT_CHANNEL = "com.trinetra.trinetra_mobile/volume_events"
        private const val LONG_PRESS_THRESHOLD_MS = 550L
    }

    private var eventSink: EventChannel.EventSink? = null
    private var volumeButtonsEnabled: Boolean = true

    private var volumeUpDownTime: Long = 0L
    private var volumeDownDownTime: Long = 0L
    private var volumeUpLongFired: Boolean = false
    private var volumeDownLongFired: Boolean = false

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, METHOD_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "setEnabled" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: true
                        volumeButtonsEnabled = enabled
                        result.success(volumeButtonsEnabled)
                    }
                    "isEnabled" -> result.success(volumeButtonsEnabled)
                    else -> result.notImplemented()
                }
            }

        EventChannel(flutterEngine.dartExecutor.binaryMessenger, EVENT_CHANNEL)
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    eventSink = events
                }

                override fun onCancel(arguments: Any?) {
                    eventSink = null
                }
            })
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (!volumeButtonsEnabled || eventSink == null) {
            return super.onKeyDown(keyCode, event)
        }

        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
            if (event?.repeatCount == 0) {
                volumeUpDownTime = System.currentTimeMillis()
                volumeUpLongFired = false
            } else if (!volumeUpLongFired && (System.currentTimeMillis() - volumeUpDownTime) >= LONG_PRESS_THRESHOLD_MS) {
                volumeUpLongFired = true
                eventSink?.success("volume_up_long")
            }
            return true
        }

        if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
            if (event?.repeatCount == 0) {
                volumeDownDownTime = System.currentTimeMillis()
                volumeDownLongFired = false
            } else if (!volumeDownLongFired && (System.currentTimeMillis() - volumeDownDownTime) >= LONG_PRESS_THRESHOLD_MS) {
                volumeDownLongFired = true
                eventSink?.success("volume_down_long")
            }
            return true
        }

        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent?): Boolean {
        if (!volumeButtonsEnabled || eventSink == null) {
            return super.onKeyUp(keyCode, event)
        }

        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
            if (!volumeUpLongFired) {
                val heldMs = System.currentTimeMillis() - volumeUpDownTime
                eventSink?.success(if (heldMs >= LONG_PRESS_THRESHOLD_MS) "volume_up_long" else "volume_up_short")
            }
            return true
        }

        if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
            if (!volumeDownLongFired) {
                val heldMs = System.currentTimeMillis() - volumeDownDownTime
                eventSink?.success(if (heldMs >= LONG_PRESS_THRESHOLD_MS) "volume_down_long" else "volume_down_short")
            }
            return true
        }

        return super.onKeyUp(keyCode, event)
    }
}
