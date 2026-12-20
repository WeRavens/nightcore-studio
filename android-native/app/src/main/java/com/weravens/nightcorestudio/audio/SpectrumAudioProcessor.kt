package com.weravens.nightcorestudio.audio

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.AudioProcessor.UnhandledAudioFormatException
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

const val SPECTRUM_BAND_COUNT = 32

/**
 * Thread-safe reactive spectrum stream updated directly from ExoPlayer's PCM audio pipeline.
 * Zero RECORD_AUDIO permission required.
 */
object SpectrumBus {
    private val _bands = MutableStateFlow(FloatArray(SPECTRUM_BAND_COUNT))
    val bands: StateFlow<FloatArray> = _bands.asStateFlow()

    fun update(next: FloatArray) {
        _bands.value = next
    }

    fun decayToZero() {
        _bands.value = FloatArray(SPECTRUM_BAND_COUNT)
    }
}

/**
 * Pure helper computing 32 smoothed normalized energy bands (`0f..1f`) from 16-bit interleaved PCM.
 * Employs a fast multi-window envelope + difference filter so low/mid/high bands react naturally
 * with zero heap thrash.
 */
fun analyzePcm16IntoBands(
    samples: ShortArray,
    sampleCount: Int,
    channels: Int,
    bandCount: Int = SPECTRUM_BAND_COUNT,
    previous: FloatArray = FloatArray(bandCount),
    destination: FloatArray = FloatArray(bandCount),
): FloatArray {
    if (sampleCount <= 0 || channels <= 0 || bandCount <= 0) {
        for (i in 0 until bandCount) {
            destination[i] = (previous.getOrElse(i) { 0f } * 0.85f).coerceIn(0f, 1f)
        }
        return destination
    }

    val frames = sampleCount / channels
    if (frames <= 0) {
        for (i in 0 until bandCount) {
            destination[i] = (previous.getOrElse(i) { 0f } * 0.85f).coerceIn(0f, 1f)
        }
        return destination
    }

    val step = max(1, frames / bandCount)
    var prevMono = 0f

    for (b in 0 until bandCount) {
        val startFrame = b * step
        val endFrame = min(frames, startFrame + step)
        if (startFrame >= endFrame) {
            destination[b] = (previous.getOrElse(b) { 0f } * 0.85f).coerceIn(0f, 1f)
            continue
        }

        var sumSq = 0.0
        var diffSq = 0.0
        var count = 0

        var f = startFrame
        while (f < endFrame) {
            val baseIdx = f * channels
            val left = samples[baseIdx] / 32768f
            val right = if (channels > 1 && baseIdx + 1 < sampleCount) samples[baseIdx + 1] / 32768f else left
            val mono = 0.5f * (left + right)
            val diff = mono - prevMono
            prevMono = mono

            sumSq += (mono * mono).toDouble()
            diffSq += (diff * diff).toDouble()
            count++
            f++
        }

        val rms = if (count > 0) sqrt(sumSq / count).toFloat() else 0f
        val hfEnergy = if (count > 0) sqrt(diffSq / count).toFloat() else 0f

        // Blend low-frequency RMS and high-frequency transient energy smoothly across bands.
        val bandRatio = b.toFloat() / max(1, bandCount - 1)
        val raw = (rms * (1.25f - 0.55f * bandRatio) + hfEnergy * (0.45f + 1.35f * bandRatio)) * 2.15f
        val clamped = raw.coerceIn(0f, 1f)

        val prev = previous.getOrElse(b) { 0f }
        destination[b] = if (clamped >= prev) {
            prev + (clamped - prev) * 0.62f
        } else {
            prev + (clamped - prev) * 0.22f
        }.coerceIn(0f, 1f)
    }

    return destination
}

/**
 * Pass-through Media3 `BaseAudioProcessor` that taps 16-bit PCM frames to drive
 * [SpectrumBus] without modifying audio output or requiring microphone permissions.
 */
@UnstableApi
class SpectrumAudioProcessor : BaseAudioProcessor() {
    private var scratchSamples = ShortArray(2048)
    private var prevBands = FloatArray(SPECTRUM_BAND_COUNT)
    private var lastEmitNanos = 0L
    private val emitIntervalNanos = 25_000_000L // ~40 Hz smooth UI feed

    override fun onConfigure(inputAudioFormat: AudioFormat): AudioFormat {
        if (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT) {
            throw UnhandledAudioFormatException(inputAudioFormat)
        }
        return inputAudioFormat
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        val remaining = inputBuffer.remaining()
        if (remaining == 0) return

        val outputBuffer = replaceOutputBuffer(remaining)
        val duplicate = inputBuffer.duplicate().order(ByteOrder.LITTLE_ENDIAN)
        outputBuffer.put(inputBuffer)
        outputBuffer.flip()

        val now = System.nanoTime()
        if (now - lastEmitNanos >= emitIntervalNanos && inputAudioFormat.channelCount > 0) {
            lastEmitNanos = now
            val sampleCount = min(duplicate.remaining() / 2, scratchSamples.size)
            if (sampleCount > 0) {
                for (i in 0 until sampleCount) {
                    scratchSamples[i] = duplicate.getShort()
                }
                val nextCopy = FloatArray(SPECTRUM_BAND_COUNT)
                analyzePcm16IntoBands(
                    samples = scratchSamples,
                    sampleCount = sampleCount,
                    channels = inputAudioFormat.channelCount,
                    bandCount = SPECTRUM_BAND_COUNT,
                    previous = prevBands,
                    destination = nextCopy,
                )
                prevBands = nextCopy
                SpectrumBus.update(nextCopy)
            }
        }
    }

    @Suppress("DEPRECATION")
    override fun onFlush() {
        prevBands = FloatArray(SPECTRUM_BAND_COUNT)
        SpectrumBus.decayToZero()
    }

    override fun onReset() {
        prevBands = FloatArray(SPECTRUM_BAND_COUNT)
        SpectrumBus.decayToZero()
    }
}
