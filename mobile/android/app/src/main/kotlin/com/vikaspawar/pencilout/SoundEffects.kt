package com.vikaspawar.pencilout

import android.content.res.AssetManager
import android.media.AudioAttributes
import android.media.SoundPool
import io.flutter.FlutterInjector

/** Polyphonic one-shot effects baked from the source's Web Audio voices. */
internal class SoundEffects(private val assets: AssetManager) {
    private val pool = SoundPool.Builder()
        .setMaxStreams(12)
        .setAudioAttributes(AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_GAME)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build())
        .build()
    private val sounds = HashMap<String, Int>()
    private val ready = HashSet<Int>()
    @Volatile private var active = true

    init {
        pool.setOnLoadCompleteListener { _, id, status -> if (status == 0) synchronized(ready) { ready.add(id) } }
    }

    fun load(names: List<String>) {
        val loader = FlutterInjector.instance().flutterLoader()
        for (name in names) {
            if (sounds.containsKey(name)) continue
            try {
                assets.openFd(loader.getLookupKeyForAsset("assets/original/sfx/$name.wav")).use {
                    sounds[name] = pool.load(it, 1)
                }
            } catch (error: Exception) {
                android.util.Log.w("PencilOut", "Missing sound $name", error)
            }
        }
    }

    fun play(name: String) {
        val id = sounds[name] ?: return
        if (!active || synchronized(ready) { id !in ready }) return
        pool.play(id, 1f, 1f, 1, 0, 1f)
    }

    fun setActive(value: Boolean) {
        active = value
        if (value) pool.autoResume() else pool.autoPause()
    }

    fun release() = pool.release()
}
