package com.weravens.nightcorestudio.ui.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.weravens.nightcorestudio.data.DeviceMusicRepository
import com.weravens.nightcorestudio.data.DeviceTrack
import com.weravens.nightcorestudio.ui.theme.NightcoreColors

@Composable
fun AlbumArtThumb(
    track: DeviceTrack?,
    repository: DeviceMusicRepository,
    size: Dp = 48.dp,
    cornerRadius: Dp = 12.dp,
    modifier: Modifier = Modifier,
) {
    var artwork by remember(track?.id) { mutableStateOf<ImageBitmap?>(null) }

    LaunchedEffect(track?.id) {
        artwork = if (track != null) repository.loadAlbumArt(track) else null
    }

    val shape = RoundedCornerShape(cornerRadius)
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(
                Brush.linearGradient(
                    colors = listOf(NightcoreColors.ElevatedNavy, NightcoreColors.DarkNavy)
                )
            )
            .border(1.dp, NightcoreColors.BorderSubtle, shape),
    ) {
        val loaded = artwork
        if (loaded != null) {
            Image(
                bitmap = loaded,
                contentDescription = track?.album ?: "Album art",
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            Icon(
                imageVector = Icons.Rounded.MusicNote,
                contentDescription = null,
                tint = NightcoreColors.BrightCyan,
                modifier = Modifier.size(size * 0.45f),
            )
        }
    }
}
