package com.weravens.nightcorestudio.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Repeat
import androidx.compose.material.icons.rounded.RepeatOne
import androidx.compose.material.icons.rounded.Shuffle
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SkipPrevious
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.media3.common.Player
import com.weravens.nightcorestudio.audio.NightcoreMath
import com.weravens.nightcorestudio.data.DeviceMusicRepository
import com.weravens.nightcorestudio.ui.theme.NightcoreColors
import com.weravens.nightcorestudio.viewmodel.NightcoreUiState
import com.weravens.nightcorestudio.viewmodel.VisualizerStyle
import kotlin.math.abs

private val QUICK_SPEEDS = listOf(0.85f, 1.00f, 1.15f, 1.25f, 1.35f, 1.45f)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NowPlayingSheet(
    state: NightcoreUiState,
    repository: DeviceMusicRepository,
    onDismiss: () -> Unit,
    onTogglePlay: () -> Unit,
    onNext: () -> Unit,
    onPrev: () -> Unit,
    onSeek: (Long) -> Unit,
    onToggleShuffle: () -> Unit,
    onToggleRepeat: () -> Unit,
    onToggleAbOriginal: () -> Unit,
    onSelectSpeed: (Float) -> Unit,
    onSelectVisualizer: (VisualizerStyle) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val haptics = LocalHapticFeedback.current
    val track = state.currentTrack

    var isScrubbing by remember { mutableStateOf(false) }
    var scrubMs by remember { mutableStateOf(0L) }

    val displayPositionMs = if (isScrubbing) scrubMs else state.positionMs
    val effectiveSpeed = state.effectivePlaybackParams.first
    val transformedElapsed = NightcoreMath.computeTransformedDurationMs(displayPositionMs, effectiveSpeed)
    val transformedTotal = NightcoreMath.computeTransformedDurationMs(state.durationMs, effectiveSpeed)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = NightcoreColors.DeepBlack,
        contentColor = NightcoreColors.TextPrimary,
        dragHandle = null,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 14.dp),
        ) {
            // Top bar
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth(),
            ) {
                IconButton(onClick = onDismiss) {
                    Icon(
                        imageVector = Icons.Rounded.KeyboardArrowDown,
                        contentDescription = "Collapse player",
                        tint = NightcoreColors.TextPrimary,
                        modifier = Modifier.size(30.dp),
                    )
                }

                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = "NOW PLAYING",
                        color = NightcoreColors.BrightCyan,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.6.sp,
                    )
                    Text(
                        text = if (state.abOriginal) "Original Bypass" else "%.2f× Nightcore".format(state.speed),
                        color = NightcoreColors.TextSecondary,
                        fontSize = 11.sp,
                    )
                }

                // A/B Original toggle pill
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(
                            if (state.abOriginal) NightcoreColors.Amber.copy(alpha = 0.2f)
                            else NightcoreColors.ElevatedNavy
                        )
                        .border(
                            1.dp,
                            if (state.abOriginal) NightcoreColors.Amber else NightcoreColors.BorderSubtle,
                            RoundedCornerShape(10.dp),
                        )
                        .clickable {
                            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onToggleAbOriginal()
                        }
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                ) {
                    Text(
                        text = if (state.abOriginal) "A: ORIG" else "B: NC",
                        color = if (state.abOriginal) NightcoreColors.Amber else NightcoreColors.BrightCyan,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }

            Spacer(modifier = Modifier.height(16.dp))

            // Large album art + live visualizer stage
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(250.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .background(NightcoreColors.DarkNavy)
                    .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(24.dp))
                    .padding(16.dp),
            ) {
                VisualizerCanvas(
                    style = state.visualizerStyle,
                    isPlaying = state.isPlaying,
                    modifier = Modifier.fillMaxWidth().height(210.dp),
                )
                if (state.visualizerStyle == VisualizerStyle.CIRCULAR || !state.isPlaying) {
                    AlbumArtThumb(
                        track = track,
                        repository = repository,
                        size = 112.dp,
                        cornerRadius = 20.dp,
                    )
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Visualizer style pills
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                VisualizerStyle.entries.forEach { style ->
                    val selected = style == state.visualizerStyle
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (selected) NightcoreColors.PrimaryBlue.copy(alpha = 0.25f) else NightcoreColors.DarkNavy)
                            .border(
                                1.dp,
                                if (selected) NightcoreColors.BrightCyan else NightcoreColors.BorderSubtle,
                                RoundedCornerShape(10.dp),
                            )
                            .clickable { onSelectVisualizer(style) }
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                    ) {
                        Text(
                            text = style.label,
                            color = if (selected) NightcoreColors.BrightCyan else NightcoreColors.TextSecondary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(20.dp))

            // Track Info
            Text(
                text = track?.title ?: "No Track Selected",
                color = NightcoreColors.TextPrimary,
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 2,
                textAlign = TextAlign.Center,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = listOfNotNull(track?.artist, track?.album).joinToString(" · ").ifEmpty { "Device Music" },
                color = NightcoreColors.TextSecondary,
                fontSize = 13.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )

            Spacer(modifier = Modifier.height(18.dp))

            // Scrubber
            val maxDur = state.durationMs.coerceAtLeast(1L).toFloat()
            Slider(
                value = displayPositionMs.coerceIn(0L, state.durationMs.coerceAtLeast(1L)).toFloat(),
                onValueChange = {
                    isScrubbing = true
                    scrubMs = it.toLong()
                },
                onValueChangeFinished = {
                    onSeek(scrubMs)
                    isScrubbing = false
                },
                valueRange = 0f..maxDur,
                colors = SliderDefaults.colors(
                    thumbColor = NightcoreColors.BrightCyan,
                    activeTrackColor = NightcoreColors.BrightBlue,
                    inactiveTrackColor = NightcoreColors.ElevatedNavy,
                ),
                modifier = Modifier.fillMaxWidth(),
            )
            Row(
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    text = NightcoreMath.formatTimecodeMs(transformedElapsed),
                    color = NightcoreColors.TextSecondary,
                    fontSize = 11.sp,
                )
                Text(
                    text = NightcoreMath.formatTimecodeMs(transformedTotal),
                    color = NightcoreColors.TextSecondary,
                    fontSize = 11.sp,
                )
            }

            Spacer(modifier = Modifier.height(14.dp))

            // Primary Transport Controls
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceEvenly,
                modifier = Modifier.fillMaxWidth(),
            ) {
                IconButton(onClick = onToggleShuffle, modifier = Modifier.size(46.dp)) {
                    Icon(
                        imageVector = Icons.Rounded.Shuffle,
                        contentDescription = "Toggle shuffle",
                        tint = if (state.shuffleEnabled) NightcoreColors.BrightCyan else NightcoreColors.TextSecondary,
                    )
                }

                IconButton(onClick = onPrev, modifier = Modifier.size(52.dp)) {
                    Icon(
                        imageVector = Icons.Rounded.SkipPrevious,
                        contentDescription = "Previous track",
                        tint = NightcoreColors.TextPrimary,
                        modifier = Modifier.size(34.dp),
                    )
                }

                IconButton(
                    onClick = {
                        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        onTogglePlay()
                    },
                    modifier = Modifier
                        .size(68.dp)
                        .clip(CircleShape)
                        .background(
                            Brush.linearGradient(
                                colors = listOf(NightcoreColors.PrimaryBlue, NightcoreColors.AccentCyan)
                            )
                        ),
                ) {
                    Icon(
                        imageVector = if (state.isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                        contentDescription = if (state.isPlaying) "Pause" else "Play",
                        tint = NightcoreColors.TextPrimary,
                        modifier = Modifier.size(38.dp),
                    )
                }

                IconButton(onClick = onNext, modifier = Modifier.size(52.dp)) {
                    Icon(
                        imageVector = Icons.Rounded.SkipNext,
                        contentDescription = "Next track",
                        tint = NightcoreColors.TextPrimary,
                        modifier = Modifier.size(34.dp),
                    )
                }

                IconButton(onClick = onToggleRepeat, modifier = Modifier.size(46.dp)) {
                    Icon(
                        imageVector = if (state.repeatMode == Player.REPEAT_MODE_ONE) {
                            Icons.Rounded.RepeatOne
                        } else {
                            Icons.Rounded.Repeat
                        },
                        contentDescription = "Toggle repeat",
                        tint = if (state.repeatMode != Player.REPEAT_MODE_OFF) {
                            NightcoreColors.BrightCyan
                        } else {
                            NightcoreColors.TextSecondary
                        },
                    )
                }
            }

            Spacer(modifier = Modifier.height(18.dp))

            // Quick Speed Strip
            Text(
                text = "INSTANT NIGHTCORE SPEED",
                color = NightcoreColors.TextSecondary,
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 1.2.sp,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(modifier = Modifier.height(8.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
            ) {
                QUICK_SPEEDS.forEach { speedOpt ->
                    val active = !state.abOriginal && abs(state.speed - speedOpt) < 0.01f
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(12.dp))
                            .background(
                                if (active) NightcoreColors.PrimaryBlue.copy(alpha = 0.3f)
                                else NightcoreColors.DarkNavy
                            )
                            .border(
                                1.dp,
                                if (active) NightcoreColors.BrightCyan else NightcoreColors.BorderSubtle,
                                RoundedCornerShape(12.dp),
                            )
                            .clickable {
                                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                onSelectSpeed(speedOpt)
                            }
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                    ) {
                        Text(
                            text = "%.2f×".format(speedOpt),
                            color = if (active) NightcoreColors.BrightCyan else NightcoreColors.TextPrimary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(24.dp))
        }
    }
}
