package com.vikaspawar.pencilout

import android.content.res.AssetManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack

/** Streams the intro once, then feeds the score loop without a player restart. */
internal class GameMusic(private val assets: AssetManager, private val assetPath: String) {
    private companion object {
        const val sampleRate = 44100
        const val loopStart = 3563280 // 40.4 seconds, mono PCM16 bytes
        const val blockSize = 4096
    }

    @Volatile private var playing = false
    @Volatile private var closed = false
    @Volatile private var track: AudioTrack? = null
    @Volatile private var gain = 1f
    private var worker: Thread? = null

    @Synchronized fun play() {
        playing = true
        track?.play()
        if (worker == null) {
            closed = false
            worker = Thread(::stream, "Pencil Out music").apply { start() }
        }
    }

    @Synchronized fun pause() {
        playing = false
        track?.pause()
    }

    @Synchronized fun volume(value: Float) {
        gain = value
        track?.setVolume(value)
    }

    @Synchronized fun release() {
        closed = true
        playing = false
        track?.pause()
        worker?.interrupt()
    }

    private fun stream() {
        var output: AudioTrack? = null
        try {
            val pcm = assets.open(assetPath).use { it.readBytes() }
            val minimum = AudioTrack.getMinBufferSize(
                sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT,
            )
            val player = AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_GAME)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build())
                .setAudioFormat(AudioFormat.Builder()
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .build())
                .setTransferMode(AudioTrack.MODE_STREAM)
                .setBufferSizeInBytes(maxOf(minimum, blockSize * 2))
                .build()
            output = player
            synchronized(this) {
                if (closed) return
                track = player
                player.setVolume(gain)
                if (playing) player.play()
            }
            var position = 0
            while (!closed) {
                if (!playing) {
                    Thread.sleep(20)
                    continue
                }
                val count = player.write(
                    pcm, position, minOf(blockSize, pcm.size - position), AudioTrack.WRITE_BLOCKING,
                )
                if (count < 0) break
                position += count
                if (position == pcm.size) position = loopStart
            }
        } catch (_: InterruptedException) {
            // Release from the audio thread after the last write returns.
        } catch (error: Exception) {
            android.util.Log.e("PencilOut", "Music playback failed", error)
        } finally {
            synchronized(this) {
                track = null
                worker = null
                output?.release()
            }
        }
    }
}
