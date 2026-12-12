package com.vikaspawar.pencilout

import android.os.Build
import android.os.Bundle
import android.view.HapticFeedbackConstants
import android.view.WindowInsets
import android.view.WindowManager
import io.flutter.FlutterInjector
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val music by lazy {
        val path = FlutterInjector.instance().flutterLoader()
            .getLookupKeyForAsset("assets/original/music.pcm")
        GameMusic(assets, path)
    }

    private val effects by lazy { SoundEffects(assets) }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.vikaspawar.pencilout/music")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "play" -> music.play()
                    "pause" -> music.pause()
                    "volume" -> music.volume((call.arguments as Number).toFloat())
                    "release" -> music.release()
                    "sfxLoad" -> @Suppress("UNCHECKED_CAST") effects.load(call.arguments as List<String>)
                    "sfx" -> effects.play(call.arguments as String)
                    "sfxPause" -> effects.setActive(false)
                    "sfxResume" -> effects.setActive(true)
                    "haptic" -> window.decorView.performHapticFeedback(
                        hapticFor(call.arguments as? String ?: ""),
                    )
                    "loadProgress" -> {
                        result.success(getSharedPreferences("pencilout", MODE_PRIVATE)
                            .getString("progress.v1", null))
                        return@setMethodCallHandler
                    }
                    "saveProgress" -> getSharedPreferences("pencilout", MODE_PRIVATE)
                        .edit().putString("progress.v1", call.arguments as? String).apply()
                    else -> {
                        result.notImplemented()
                        return@setMethodCallHandler
                    }
                }
                result.success(null)
            }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        super.onCreate(savedInstanceState)
        hideStatusBar()
    }

    override fun onDestroy() {
        effects.release()
        super.onDestroy()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideStatusBar()
    }

    private fun hideStatusBar() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.insetsController?.hide(WindowInsets.Type.statusBars())
        }
    }

    /** The game's haptic vocabulary (`Haptic` in game_sounds.dart). */
    private fun hapticFor(name: String): Int {
        val modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
        return when {
            name.startsWith("tick:") || name == "selection" || name == "soft" ->
                HapticFeedbackConstants.CLOCK_TICK
            name == "light" -> HapticFeedbackConstants.KEYBOARD_TAP
            name == "rigid" -> HapticFeedbackConstants.CONTEXT_CLICK
            name == "success" ->
                if (modern) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
            name == "warning" || name == "error" ->
                if (modern) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
            else -> HapticFeedbackConstants.VIRTUAL_KEY
        }
    }
}
