package com.weravens.nightcorestudio.data

import android.net.Uri

enum class TrackSortOrder(val label: String) {
    RECENT("Recent"),
    TITLE("A–Z"),
    DURATION("Duration"),
    ARTIST("Artist"),
}

data class DeviceTrack(
    val id: Long,
    val title: String,
    val artist: String,
    val album: String,
    val albumId: Long,
    val durationMs: Long,
    val sizeBytes: Long,
    val mimeType: String,
    val dateAddedSec: Long,
    val contentUriString: String,
) {
    val contentUri: Uri
        get() = Uri.parse(contentUriString)
}

/**
 * Pure filter + sort helper for Device Music search and queue ordering.
 */
fun filterAndSortTracks(
    tracks: List<DeviceTrack>,
    query: String,
    sortOrder: TrackSortOrder,
): List<DeviceTrack> {
    val trimmed = query.trim().lowercase()
    val filtered = if (trimmed.isEmpty()) {
        tracks
    } else {
        tracks.filter { track ->
            track.title.lowercase().contains(trimmed) ||
                track.artist.lowercase().contains(trimmed) ||
                track.album.lowercase().contains(trimmed)
        }
    }

    return when (sortOrder) {
        TrackSortOrder.RECENT -> filtered.sortedByDescending { it.dateAddedSec }
        TrackSortOrder.TITLE -> filtered.sortedBy { it.title.lowercase() }
        TrackSortOrder.DURATION -> filtered.sortedByDescending { it.durationMs }
        TrackSortOrder.ARTIST -> filtered.sortedBy { it.artist.lowercase() }
    }
}
