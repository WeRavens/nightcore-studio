package com.weravens.nightcorestudio.audio

import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.roundToLong

object NightcoreMath {
    const val MIN_SPEED = 0.5f
    const val MAX_SPEED = 2.0f
    const val MIN_PITCH_SEMITONES = -12f
    const val MAX_PITCH_SEMITONES = 12f

    private val LN2 = ln(2.0)

    fun clampSpeed(speed: Float): Float {
        if (!speed.isFinite()) return 1.0f
        return speed.coerceIn(MIN_SPEED, MAX_SPEED)
    }

    fun clampPitchSemitones(semitones: Float): Float {
        if (!semitones.isFinite()) return 0.0f
        return semitones.coerceIn(MIN_PITCH_SEMITONES, MAX_PITCH_SEMITONES)
    }

    fun speedToSemitones(speed: Float): Float {
        val safe = clampSpeed(speed)
        return (12.0 * (ln(safe.toDouble()) / LN2)).toFloat()
    }

    fun semitonesToPitchFactor(semitones: Float): Float {
        val safe = clampPitchSemitones(semitones)
        return 2.0.pow(safe.toDouble() / 12.0).toFloat()
    }

    /**
     * Returns `(effectiveSpeed, effectivePitchFactor)` for Media3 `PlaybackParameters`.
     * When `abOriginal` is true, returns `(1.0f, 1.0f)` so users can instantly A/B compare.
     */
    fun computeEffectivePlaybackParams(
        speed: Float,
        pitchSemitones: Float,
        linked: Boolean,
        abOriginal: Boolean,
    ): Pair<Float, Float> {
        if (abOriginal) {
            return 1.0f to 1.0f
        }
        val safeSpeed = clampSpeed(speed)
        val pitchFactor = if (linked) safeSpeed else semitonesToPitchFactor(pitchSemitones)
        return safeSpeed to pitchFactor.coerceIn(MIN_SPEED, MAX_SPEED)
    }

    fun computeTransformedDurationMs(sourceDurationMs: Long, effectiveSpeed: Float): Long {
        if (sourceDurationMs <= 0L) return 0L
        val safeSpeed = clampSpeed(effectiveSpeed)
        return (sourceDurationMs / safeSpeed.toDouble()).roundToLong()
    }

    fun formatTimecodeMs(ms: Long): String {
        val safeSeconds = (ms.coerceAtLeast(0L) / 1000L)
        val hours = safeSeconds / 3600L
        val minutes = (safeSeconds % 3600L) / 60L
        val seconds = safeSeconds % 60L
        return if (hours > 0L) {
            "%d:%02d:%02d".format(hours, minutes, seconds)
        } else {
            "%d:%02d".format(minutes, seconds)
        }
    }
}
