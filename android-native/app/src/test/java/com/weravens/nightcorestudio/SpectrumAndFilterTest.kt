package com.weravens.nightcorestudio

import android.net.Uri
import com.weravens.nightcorestudio.audio.SPECTRUM_BAND_COUNT
import com.weravens.nightcorestudio.audio.analyzePcm16IntoBands
import com.weravens.nightcorestudio.data.DeviceTrack
import com.weravens.nightcorestudio.data.TrackSortOrder
import com.weravens.nightcorestudio.data.filterAndSortTracks
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin

class SpectrumAndFilterTest {
    @Test
    fun analyzesSilenceAndSineIntoBoundedBands() {
        val silence = ShortArray(512)
        val silentBands = analyzePcm16IntoBands(silence, silence.size, channels = 2)
        assertEquals(SPECTRUM_BAND_COUNT, silentBands.size)
        assertTrue(silentBands.all { it == 0f })

        val sine = ShortArray(1024) { i ->
            (sin(2.0 * PI * 440.0 * i / 44100.0) * 18000.0).toInt().toShort()
        }
        val sineBands = analyzePcm16IntoBands(sine, sine.size, channels = 2)
        assertTrue(sineBands.all { it.isFinite() && it in 0f..1f })
        assertTrue(sineBands.any { it > 0.1f })
    }

    @Test
    fun filtersAndSortsTracksAcrossAllModes() {
        val tracks = listOf(
            DeviceTrack(1L, "Zephyr", "Claris", "Album C", 1L, 120_000L, 1000L, "audio/mpeg", 10L, "content://media/external/audio/media/1"),
            DeviceTrack(2L, "Aurora", "Sawano", "Album A", 2L, 240_000L, 2000L, "audio/mpeg", 30L, "content://media/external/audio/media/2"),
            DeviceTrack(3L, "Eclipse", "Aimer", "Album B", 3L, 180_000L, 3000L, "audio/mpeg", 20L, "content://media/external/audio/media/3"),
        )

        assertEquals(listOf(2L, 3L, 1L), filterAndSortTracks(tracks, "", TrackSortOrder.RECENT).map { it.id })
        assertEquals(listOf(2L, 3L, 1L), filterAndSortTracks(tracks, "", TrackSortOrder.TITLE).map { it.id })
        assertEquals(listOf(2L, 3L, 1L), filterAndSortTracks(tracks, "", TrackSortOrder.DURATION).map { it.id })
        assertEquals(listOf(3L, 1L, 2L), filterAndSortTracks(tracks, "", TrackSortOrder.ARTIST).map { it.id })
        assertEquals(listOf(3L), filterAndSortTracks(tracks, "aimer", TrackSortOrder.RECENT).map { it.id })
    }
}
