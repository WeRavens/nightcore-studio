package com.weravens.nightcorestudio.data

import android.content.ContentUris
import android.content.Context
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.LruCache
import android.util.Size
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.max

class DeviceMusicRepository(private val context: Context) {

    private val artCache = LruCache<Long, ImageBitmap>(64)

    suspend fun scanDeviceTracks(): List<DeviceTrack> = withContext(Dispatchers.IO) {
        val resolver = context.contentResolver
        val collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
        val projection = arrayOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.ALBUM_ID,
            MediaStore.Audio.Media.DISPLAY_NAME,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.SIZE,
            MediaStore.Audio.Media.MIME_TYPE,
            MediaStore.Audio.Media.DATE_ADDED,
        )

        val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0 AND ${MediaStore.Audio.Media.DURATION} >= 5000"
        val sortOrder = "${MediaStore.Audio.Media.DATE_ADDED} DESC"
        val results = mutableListOf<DeviceTrack>()

        runCatching {
            resolver.query(collection, projection, selection, null, sortOrder)?.use { cursor ->
                val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                val titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                val artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                val albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
                val albumIdCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)
                val displayNameCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)
                val durationCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
                val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
                val dateCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_ADDED)

                while (cursor.moveToNext() && results.size < 2000) {
                    val id = cursor.getLong(idCol)
                    val sizeBytes = cursor.getLong(sizeCol)
                    if (sizeBytes <= 0L) continue

                    val displayName = cursor.getString(displayNameCol)?.trim().orEmpty()
                    val rawTitle = cursor.getString(titleCol)?.trim().orEmpty()
                    val rawArtist = cursor.getString(artistCol)?.trim().orEmpty()
                    val rawAlbum = cursor.getString(albumCol)?.trim().orEmpty()

                    val title = rawTitle.ifEmpty {
                        displayName.substringBeforeLast('.').ifEmpty { "Track #$id" }
                    }
                    val artist = if (rawArtist.isEmpty() || rawArtist.equals("<unknown>", ignoreCase = true)) {
                        "Unknown Artist"
                    } else {
                        rawArtist
                    }
                    val album = if (rawAlbum.isEmpty() || rawAlbum.equals("<unknown>", ignoreCase = true)) {
                        "Device Music"
                    } else {
                        rawAlbum
                    }

                    results.add(
                        DeviceTrack(
                            id = id,
                            title = title,
                            artist = artist,
                            album = album,
                            albumId = cursor.getLong(albumIdCol),
                            durationMs = cursor.getLong(durationCol),
                            sizeBytes = sizeBytes,
                            mimeType = cursor.getString(mimeCol) ?: "audio/mpeg",
                            dateAddedSec = cursor.getLong(dateCol),
                            contentUriString = ContentUris.withAppendedId(collection, id).toString(),
                        )
                    )
                }
            }
        }

        results
    }

    suspend fun buildTrackFromDocumentUri(uri: Uri): DeviceTrack? = withContext(Dispatchers.IO) {
        val resolver = context.contentResolver
        var displayName = "Imported Track"
        var sizeBytes = 0L

        runCatching {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIdx = c.getColumnIndex(OpenableColumns.SIZE)
                    if (nameIdx >= 0) {
                        c.getString(nameIdx)?.takeIf { it.isNotBlank() }?.let { displayName = it }
                    }
                    if (sizeIdx >= 0 && !c.isNull(sizeIdx)) {
                        sizeBytes = c.getLong(sizeIdx)
                    }
                }
            }
        }

        var title = displayName.substringBeforeLast('.').ifBlank { displayName }
        var artist = "Unknown Artist"
        var album = "Imported File"
        var durationMs = 0L

        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(context, uri)
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE)
                ?.takeIf { it.isNotBlank() }?.let { title = it.trim() }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST)
                ?.takeIf { it.isNotBlank() }?.let { artist = it.trim() }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM)
                ?.takeIf { it.isNotBlank() }?.let { album = it.trim() }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                ?.toLongOrNull()?.let { durationMs = it }
        } catch (_: Exception) {
            // Keep OpenableColumns fallbacks.
        } finally {
            runCatching { retriever.release() }
        }

        val stableId = -((uri.toString().hashCode().toLong() and 0x7FFFFFFFL) + 1L)
        DeviceTrack(
            id = stableId,
            title = title,
            artist = artist,
            album = album,
            albumId = stableId,
            durationMs = durationMs,
            sizeBytes = sizeBytes,
            mimeType = resolver.getType(uri) ?: "audio/mpeg",
            dateAddedSec = System.currentTimeMillis() / 1000L,
            contentUriString = uri.toString(),
        )
    }

    suspend fun loadAlbumArt(track: DeviceTrack): ImageBitmap? = withContext(Dispatchers.IO) {
        val cacheKey = if (track.albumId > 0L) track.albumId else track.id
        artCache.get(cacheKey)?.let { return@withContext it }

        val bitmap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            runCatching {
                context.contentResolver.loadThumbnail(track.contentUri, Size(256, 256), null)
            }.getOrNull()
        } else {
            null
        } ?: extractEmbeddedArtwork(track.contentUri)

        bitmap?.let {
            val imageBitmap = it.asImageBitmap()
            artCache.put(cacheKey, imageBitmap)
            imageBitmap
        }
    }

    private fun extractEmbeddedArtwork(uri: Uri): android.graphics.Bitmap? {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(context, uri)
            val data = retriever.embeddedPicture ?: return null
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
            val maxDim = max(bounds.outWidth, bounds.outHeight)
            val sampleSize = if (maxDim > 256) (maxDim / 256).coerceAtLeast(1) else 1
            val decodeOptions = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            BitmapFactory.decodeByteArray(data, 0, data.size, decodeOptions)
        } catch (_: Exception) {
            null
        } finally {
            runCatching { retriever.release() }
        }
    }
}
