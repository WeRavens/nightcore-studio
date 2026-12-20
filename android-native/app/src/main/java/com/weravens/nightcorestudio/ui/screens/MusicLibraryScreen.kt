package com.weravens.nightcorestudio.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.LibraryMusic
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.weravens.nightcorestudio.audio.BUILTIN_NIGHTCORE_PRESETS
import com.weravens.nightcorestudio.audio.NightcoreMath
import com.weravens.nightcorestudio.data.DeviceMusicRepository
import com.weravens.nightcorestudio.data.DeviceTrack
import com.weravens.nightcorestudio.data.TrackSortOrder
import com.weravens.nightcorestudio.ui.components.AlbumArtThumb
import com.weravens.nightcorestudio.ui.theme.NightcoreColors
import com.weravens.nightcorestudio.viewmodel.NightcoreUiState

@Composable
fun MusicLibraryScreen(
    state: NightcoreUiState,
    repository: DeviceMusicRepository,
    onRequestPermission: () -> Unit,
    onRescan: () -> Unit,
    onOpenDocument: () -> Unit,
    onSearchChange: (String) -> Unit,
    onSortChange: (TrackSortOrder) -> Unit,
    onCyclePreset: () -> Unit,
    onTrackClick: (DeviceTrack) -> Unit,
    onTogglePlay: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptics = LocalHapticFeedback.current
    val filtered = state.filteredTracks
    val activePresetName = BUILTIN_NIGHTCORE_PRESETS.firstOrNull { it.id == state.activePresetId }?.name
        ?: "Custom (%.2f×)".format(state.speed)

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(NightcoreColors.DeepBlack)
            .padding(horizontal = 16.dp),
    ) {
        Spacer(modifier = Modifier.height(10.dp))

        // Top Header
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "NIGHTCORE STUDIO",
                    color = NightcoreColors.BrightCyan,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.6.sp,
                )
                Text(
                    text = "Device Music",
                    color = NightcoreColors.TextPrimary,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = if (state.hasAudioPermission) {
                        "${state.tracks.size} tracks detected locally"
                    } else {
                        "Ready to scan device audio"
                    },
                    color = NightcoreColors.TextSecondary,
                    fontSize = 12.sp,
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                IconButton(
                    onClick = onOpenDocument,
                    modifier = Modifier
                        .size(42.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(NightcoreColors.ElevatedNavy)
                        .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(12.dp)),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Add,
                        contentDescription = "Open audio file",
                        tint = NightcoreColors.BrightCyan,
                    )
                }

                if (state.hasAudioPermission) {
                    IconButton(
                        onClick = onRescan,
                        enabled = !state.isScanning,
                        modifier = Modifier
                            .size(42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(NightcoreColors.ElevatedNavy)
                            .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(12.dp)),
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = "Rescan device music",
                            tint = NightcoreColors.TextPrimary,
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        // Active Nightcore Mode Strip (1-tap cycle)
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(
                    Brush.horizontalGradient(
                        colors = listOf(NightcoreColors.PrimaryBlue.copy(alpha = 0.22f), NightcoreColors.DarkNavy)
                    )
                )
                .border(1.dp, NightcoreColors.BrightCyan.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                .clickable {
                    haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                    onCyclePreset()
                }
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(
                    imageVector = Icons.Rounded.GraphicEq,
                    contentDescription = null,
                    tint = NightcoreColors.BrightCyan,
                    modifier = Modifier.size(18.dp),
                )
                Text(
                    text = activePresetName,
                    color = NightcoreColors.TextPrimary,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            Text(
                text = "%.2f×  •  Tap to switch".format(state.speed),
                color = NightcoreColors.BrightCyan,
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }

        Spacer(modifier = Modifier.height(12.dp))

        // Permission Card
        if (!state.hasAudioPermission) {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(NightcoreColors.DarkNavy)
                    .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(18.dp))
                    .padding(18.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(NightcoreColors.PrimaryBlue.copy(alpha = 0.2f)),
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Shield,
                            contentDescription = null,
                            tint = NightcoreColors.BrightCyan,
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Detect Music Automatically",
                            color = NightcoreColors.TextPrimary,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = "Read-only audio permission. 100% local, zero uploads.",
                            color = NightcoreColors.TextSecondary,
                            fontSize = 12.sp,
                        )
                    }
                }

                Button(
                    onClick = onRequestPermission,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = NightcoreColors.PrimaryBlue,
                        contentColor = NightcoreColors.TextPrimary,
                    ),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = "Grant Audio Access & Scan",
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(vertical = 4.dp),
                    )
                }

                Text(
                    text = "Or tap the + button above to open a single audio file without granting library access.",
                    color = NightcoreColors.TextMuted,
                    fontSize = 11.sp,
                )
            }
            Spacer(modifier = Modifier.height(12.dp))
        }

        // Search & Sort
        if (state.tracks.isNotEmpty()) {
            OutlinedTextField(
                value = state.searchQuery,
                onValueChange = onSearchChange,
                singleLine = true,
                placeholder = {
                    Text("Search title, artist, or album…", color = NightcoreColors.TextSecondary, fontSize = 13.sp)
                },
                leadingIcon = {
                    Icon(Icons.Rounded.Search, contentDescription = null, tint = NightcoreColors.TextSecondary)
                },
                trailingIcon = {
                    if (state.searchQuery.isNotEmpty()) {
                        IconButton(onClick = { onSearchChange("") }) {
                            Icon(Icons.Rounded.Close, contentDescription = "Clear search", tint = NightcoreColors.TextSecondary)
                        }
                    }
                },
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = NightcoreColors.BrightCyan,
                    unfocusedBorderColor = NightcoreColors.BorderSubtle,
                    focusedContainerColor = NightcoreColors.DarkNavy,
                    unfocusedContainerColor = NightcoreColors.DarkNavy,
                    focusedTextColor = NightcoreColors.TextPrimary,
                    unfocusedTextColor = NightcoreColors.TextPrimary,
                ),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth(),
            )

            Spacer(modifier = Modifier.height(10.dp))

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
            ) {
                TrackSortOrder.entries.forEach { order ->
                    val selected = order == state.sortOrder
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (selected) NightcoreColors.PrimaryBlue.copy(alpha = 0.25f) else NightcoreColors.DarkNavy)
                            .border(
                                1.dp,
                                if (selected) NightcoreColors.BrightCyan else NightcoreColors.BorderSubtle,
                                RoundedCornerShape(10.dp),
                            )
                            .clickable { onSortChange(order) }
                            .padding(horizontal = 12.dp, vertical = 7.dp),
                    ) {
                        Text(
                            text = order.label,
                            color = if (selected) NightcoreColors.BrightCyan else NightcoreColors.TextSecondary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(10.dp))
        }

        // Content List
        when {
            state.isScanning -> {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier.fillMaxWidth().weight(1f),
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        CircularProgressIndicator(color = NightcoreColors.BrightCyan)
                        Text("Scanning device music…", color = NightcoreColors.TextSecondary, fontSize = 13.sp)
                    }
                }
            }

            state.tracks.isEmpty() && state.hasScannedOnce -> {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier.fillMaxWidth().weight(1f),
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(
                            imageVector = Icons.Rounded.LibraryMusic,
                            contentDescription = null,
                            tint = NightcoreColors.TextSecondary,
                            modifier = Modifier.size(44.dp),
                        )
                        Text(
                            text = "No Music Found",
                            color = NightcoreColors.TextPrimary,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = "Add MP3/WAV/FLAC songs to your device or tap + to pick a file.",
                            color = NightcoreColors.TextSecondary,
                            fontSize = 12.sp,
                        )
                    }
                }
            }

            filtered.isEmpty() && state.searchQuery.isNotEmpty() -> {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier.fillMaxWidth().weight(1f),
                ) {
                    Text(
                        text = "No songs match \"${state.searchQuery}\"",
                        color = NightcoreColors.TextSecondary,
                        fontSize = 13.sp,
                    )
                }
            }

            else -> {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(bottom = 12.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    items(filtered, key = { it.id }) { track ->
                        val isActive = track.id == state.currentTrack?.id
                        val shape = RoundedCornerShape(14.dp)
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(shape)
                                .background(
                                    if (isActive) NightcoreColors.PrimaryBlue.copy(alpha = 0.16f)
                                    else NightcoreColors.DarkNavy
                                )
                                .border(
                                    1.dp,
                                    if (isActive) NightcoreColors.BrightCyan.copy(alpha = 0.5f)
                                    else NightcoreColors.BorderSubtle,
                                    shape,
                                )
                                .clickable {
                                    haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    if (isActive) onTogglePlay() else onTrackClick(track)
                                }
                                .padding(horizontal = 10.dp, vertical = 9.dp),
                        ) {
                            AlbumArtThumb(track = track, repository = repository, size = 48.dp, cornerRadius = 11.dp)

                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = track.title,
                                    color = if (isActive) NightcoreColors.BrightCyan else NightcoreColors.TextPrimary,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Spacer(modifier = Modifier.height(2.dp))
                                Text(
                                    text = "${track.artist}  ·  ${NightcoreMath.formatTimecodeMs(track.durationMs)}",
                                    color = NightcoreColors.TextSecondary,
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }

                            Icon(
                                imageVector = if (isActive && state.isPlaying) {
                                    Icons.Rounded.Pause
                                } else {
                                    Icons.Rounded.PlayArrow
                                },
                                contentDescription = if (isActive && state.isPlaying) "Pause" else "Play",
                                tint = if (isActive) NightcoreColors.BrightCyan else NightcoreColors.TextSecondary,
                                modifier = Modifier.size(24.dp),
                            )
                            Spacer(modifier = Modifier.width(2.dp))
                        }
                    }
                }
            }
        }
    }
}
