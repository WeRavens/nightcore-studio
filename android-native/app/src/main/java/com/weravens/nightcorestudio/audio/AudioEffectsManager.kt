package com.weravens.nightcorestudio.audio

import android.media.audiofx.BassBoost
import android.media.audiofx.Equalizer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlin.math.roundToInt

data class NightcoreFxState(
    val eqEnabled: Boolean = true,
    val bassBoostPercent: Int = 20,
    val eqBandsDb: List<Float> = listOf(2.5f, 0.5f, 0.0f, 1.5f, 3.0f),
)

/**
 * Shared singleton holding active Equalizer & BassBoost parameters so the ViewModel
 * updates hardware audio effects instantaneously even during background playback.
 */
object NightcoreFxStateHolder {
    private val _state = MutableStateFlow(NightcoreFxState())
    val state: StateFlow<NightcoreFxState> = _state.asStateFlow()

    fun update(next: NightcoreFxState) {
        _state.value = next
    }
}

/**
 * Safe wrapper around Android hardware [Equalizer] and [BassBoost] bound to ExoPlayer's
 * audio session ID. Gracefully no-ops on devices or emulators without AudioFX support.
 */
class AudioEffectsManager {
    private var equalizer: Equalizer? = null
    private var bassBoost: BassBoost? = null
    private var attachedSessionId: Int = 0

    fun attach(audioSessionId: Int, currentState: NightcoreFxState) {
        if (audioSessionId <= 0 || audioSessionId == attachedSessionId) {
            apply(currentState)
            return
        }
        release()
        attachedSessionId = audioSessionId

        equalizer = runCatching {
            Equalizer(0, audioSessionId)
        }.getOrNull()

        bassBoost = runCatching {
            BassBoost(0, audioSessionId)
        }.getOrNull()

        apply(currentState)
    }

    fun apply(state: NightcoreFxState) {
        val eq = equalizer
        if (eq != null) {
            runCatching {
                eq.enabled = state.eqEnabled
                val bandCount = eq.numberOfBands.toInt()
                val range = eq.bandLevelRange
                if (bandCount > 0 && range != null && range.size >= 2) {
                    val minMb = range[0].toFloat()
                    val maxMb = range[1].toFloat()
                    for (i in 0 until bandCount) {
                        val mappedIndex = if (bandCount == state.eqBandsDb.size) {
                            i
                        } else {
                            ((i.toFloat() / (bandCount - 1).coerceAtLeast(1)) * (state.eqBandsDb.size - 1)).roundToInt()
                                .coerceIn(0, state.eqBandsDb.lastIndex)
                        }
                        val db = state.eqBandsDb[mappedIndex].coerceIn(-12f, 12f)
                        val normalized = (db + 12f) / 24f
                        val levelMb = (minMb + normalized * (maxMb - minMb)).roundToInt().toShort()
                        eq.setBandLevel(i.toShort(), levelMb)
                    }
                }
            }
        }

        val bb = bassBoost
        if (bb != null) {
            runCatching {
                val active = state.eqEnabled && state.bassBoostPercent > 0
                bb.enabled = active
                val strength = (state.bassBoostPercent.coerceIn(0, 100) * 10).toShort()
                if (bb.strengthSupported) {
                    bb.setStrength(strength)
                }
            }
        }
    }

    fun release() {
        attachedSessionId = 0
        runCatching { equalizer?.release() }
        runCatching { bassBoost?.release() }
        equalizer = null
        bassBoost = null
    }
}
