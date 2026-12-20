package com.weravens.nightcorestudio

import com.weravens.nightcorestudio.audio.NightcoreMath
import org.junit.Assert.assertEquals
import org.junit.Test

class NightcoreMathTest {
    @Test
    fun clampsSpeedAndPitchSafely() {
        assertEquals(0.5f, NightcoreMath.clampSpeed(0.1f), 0.0001f)
        assertEquals(2.0f, NightcoreMath.clampSpeed(3.0f), 0.0001f)
        assertEquals(1.0f, NightcoreMath.clampSpeed(Float.NaN), 0.0001f)

        assertEquals(-12f, NightcoreMath.clampPitchSemitones(-20f), 0.0001f)
        assertEquals(12f, NightcoreMath.clampPitchSemitones(19f), 0.0001f)
        assertEquals(0f, NightcoreMath.clampPitchSemitones(Float.POSITIVE_INFINITY), 0.0001f)
    }

    @Test
    fun convertsSpeedAndSemitonesAccurately() {
        assertEquals(0f, NightcoreMath.speedToSemitones(1.0f), 0.001f)
        assertEquals(12f, NightcoreMath.speedToSemitones(2.0f), 0.001f)
        assertEquals(-12f, NightcoreMath.speedToSemitones(0.5f), 0.001f)
        assertEquals(3.863f, NightcoreMath.speedToSemitones(1.25f), 0.01f)

        assertEquals(1.0f, NightcoreMath.semitonesToPitchFactor(0f), 0.001f)
        assertEquals(2.0f, NightcoreMath.semitonesToPitchFactor(12f), 0.001f)
    }

    @Test
    fun computesEffectiveParamsForLinkedUnlinkedAndAbBypass() {
        val (ls, lp) = NightcoreMath.computeEffectivePlaybackParams(1.25f, 0f, linked = true, abOriginal = false)
        assertEquals(1.25f, ls, 0.0001f)
        assertEquals(1.25f, lp, 0.0001f)

        val (us, up) = NightcoreMath.computeEffectivePlaybackParams(1.20f, 12f, linked = false, abOriginal = false)
        assertEquals(1.20f, us, 0.0001f)
        assertEquals(2.0f, up, 0.001f)

        val (aspeed, apitch) = NightcoreMath.computeEffectivePlaybackParams(1.45f, 8f, linked = false, abOriginal = true)
        assertEquals(1.0f, aspeed, 0.0001f)
        assertEquals(1.0f, apitch, 0.0001f)
    }

    @Test
    fun computesTransformedDurationAndTimecodes() {
        assertEquals(80_000L, NightcoreMath.computeTransformedDurationMs(100_000L, 1.25f))
        assertEquals(0L, NightcoreMath.computeTransformedDurationMs(0L, 1.25f))
        assertEquals("1:20", NightcoreMath.formatTimecodeMs(80_000L))
        assertEquals("1:02:05", NightcoreMath.formatTimecodeMs(3_725_000L))
        assertEquals("0:00", NightcoreMath.formatTimecodeMs(-500L))
    }
}
