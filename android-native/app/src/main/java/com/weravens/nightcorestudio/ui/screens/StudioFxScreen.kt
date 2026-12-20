package com.weravens.nightcorestudio.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.LinkOff
import androidx.compose.material.icons.rounded.RestartAlt
import androidx.compose.material3.Icon
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.weravens.nightcorestudio.audio.NIGHTCORE_EQ_LABELS
import com.weravens.nightcorestudio.audio.NightcoreMath
import com.weravens.nightcorestudio.ui.components.VisualizerCanvas
import com.weravens.nightcorestudio.ui.theme.NightcoreColors
import com.weravens.nightcorestudio.viewmodel.NightcoreUiState
import com.weravens.nightcorestudio.viewmodel.VisualizerStyle
import kotlin.math.abs

private val STUDIO_QUICK_SPEEDS = listOf(0.85f, 1.00f, 1.15f, 1.25f, 1.35f, 1.45f)

@Composable
fun StudioFxScreen(
    state: NightcoreUiState,
    onSpeedChange: (Float) -> Unit,
    onPitchChange: (Float) -> Unit,
    onToggleLink: () -> Unit,
    onToggleAbOriginal: () -> Unit,
    onEqEnabledChange: (Boolean) -> Unit,
    onBassBoostChange: (Int) -> Unit,
    onEqBandChange: (Int, Float) -> Unit,
    onResetFx: () -> Unit,
    onSelectVisualizer: (VisualizerStyle) -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptics = LocalHapticFeedback.current

    Column(
        verticalArrangement = Arrangement.spacedBy(14.dp),
        modifier = modifier
            .fillMaxSize()
            .background(NightcoreColors.DeepBlack)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 10.dp),
    ) {
        // Header
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column {
                Text(
                    text = "REAL-TIME DSP",
                    color = NightcoreColors.BrightCyan,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.6.sp,
                )
                Text(
                    text = "Studio FX",
                    color = NightcoreColors.TextPrimary,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Bold,
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (state.abOriginal) NightcoreColors.Amber.copy(alpha = 0.2f) else NightcoreColors.ElevatedNavy)
                        .border(
                            1.dp,
                            if (state.abOriginal) NightcoreColors.Amber else NightcoreColors.BorderSubtle,
                            RoundedCornerShape(10.dp),
                        )
                        .clickable {
                            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onToggleAbOriginal()
                        }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                ) {
                    Text(
                        text = if (state.abOriginal) "A: ORIG" else "B: NC",
                        color = if (state.abOriginal) NightcoreColors.Amber else NightcoreColors.BrightCyan,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }

                TextButton(onClick = onResetFx) {
                    Icon(Icons.Rounded.RestartAlt, contentDescription = null, tint = NightcoreColors.TextSecondary)
                    Text("Reset", color = NightcoreColors.TextSecondary, fontSize = 12.sp)
                }
            }
        }

        // Live Visualizer Card
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(NightcoreColors.DarkNavy)
                .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(20.dp))
                .padding(14.dp),
        ) {
            VisualizerCanvas(
                style = state.visualizerStyle,
                isPlaying = state.isPlaying,
                modifier = Modifier.fillMaxWidth().height(120.dp),
            )
            Spacer(modifier = Modifier.height(10.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                VisualizerStyle.entries.forEach { style ->
                    val active = state.visualizerStyle == style
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (active) NightcoreColors.PrimaryBlue.copy(alpha = 0.25f) else NightcoreColors.ElevatedNavy)
                            .border(
                                1.dp,
                                if (active) NightcoreColors.BrightCyan else NightcoreColors.BorderSubtle,
                                RoundedCornerShape(8.dp),
                            )
                            .clickable { onSelectVisualizer(style) }
                            .padding(horizontal = 10.dp, vertical = 5.dp),
                    ) {
                        Text(
                            text = style.label,
                            color = if (active) NightcoreColors.BrightCyan else NightcoreColors.TextSecondary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }
        }

        // Speed & Pitch Deck
        Column(
            verticalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(NightcoreColors.DarkNavy)
                .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(20.dp))
                .padding(16.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    text = "Speed & Pitch",
                    color = NightcoreColors.TextPrimary,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                )

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (state.linked) NightcoreColors.PrimaryBlue.copy(alpha = 0.22f) else NightcoreColors.ElevatedNavy)
                        .border(
                            1.dp,
                            if (state.linked) NightcoreColors.BrightCyan else NightcoreColors.BorderSubtle,
                            RoundedCornerShape(10.dp),
                        )
                        .clickable {
                            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onToggleLink()
                        }
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                ) {
                    Icon(
                        imageVector = if (state.linked) Icons.Rounded.Link else Icons.Rounded.LinkOff,
                        contentDescription = null,
                        tint = if (state.linked) NightcoreColors.BrightCyan else NightcoreColors.TextSecondary,
                    )
                    Text(
                        text = if (state.linked) "Linked" else "Unlinked",
                        color = if (state.linked) NightcoreColors.BrightCyan else NightcoreColors.TextSecondary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }

            // Quick speed chips
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
            ) {
                STUDIO_QUICK_SPEEDS.forEach { spd ->
                    val active = abs(state.speed - spd) < 0.01f && !state.abOriginal
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (active) NightcoreColors.PrimaryBlue.copy(alpha = 0.28f) else NightcoreColors.ElevatedNavy)
                            .border(
                                1.dp,
                                if (active) NightcoreColors.BrightCyan else NightcoreColors.BorderSubtle,
                                RoundedCornerShape(10.dp),
                            )
                            .clickable {
                                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                onSpeedChange(spd)
                            }
                            .padding(horizontal = 12.dp, vertical = 7.dp),
                    ) {
                        Text(
                            text = "%.2f×".format(spd),
                            color = if (active) NightcoreColors.BrightCyan else NightcoreColors.TextPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }

            StudioLabeledSlider(
                label = "Playback Speed",
                valueText = "%.2f×".format(state.speed),
                value = state.speed,
                valueRange = NightcoreMath.MIN_SPEED..NightcoreMath.MAX_SPEED,
                onValueChange = onSpeedChange,
            )

            val pitchSign = if (state.pitchSemitones >= 0f) "+" else ""
            StudioLabeledSlider(
                label = "Pitch Shift",
                valueText = "$pitchSign%.2f st".format(state.pitchSemitones),
                value = state.pitchSemitones,
                valueRange = NightcoreMath.MIN_PITCH_SEMITONES..NightcoreMath.MAX_PITCH_SEMITONES,
                onValueChange = onPitchChange,
            )
        }

        // Hardware EQ & Bass Boost
        Column(
            verticalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(NightcoreColors.DarkNavy)
                .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(20.dp))
                .padding(16.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column {
                    Text(
                        text = "Bass Boost & 5-Band EQ",
                        color = NightcoreColors.TextPrimary,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = "Hardware AudioFX bound to ExoPlayer",
                        color = NightcoreColors.TextSecondary,
                        fontSize = 11.sp,
                    )
                }

                Switch(
                    checked = state.eqEnabled,
                    onCheckedChange = onEqEnabledChange,
                    colors = SwitchDefaults.colors(
                        checkedThumbColor = NightcoreColors.DeepBlack,
                        checkedTrackColor = NightcoreColors.BrightCyan,
                        uncheckedThumbColor = NightcoreColors.TextSecondary,
                        uncheckedTrackColor = NightcoreColors.ElevatedNavy,
                    ),
                )
            }

            StudioLabeledSlider(
                label = "Bass Boost",
                valueText = "${state.bassBoostPercent}%",
                value = state.bassBoostPercent.toFloat(),
                valueRange = 0f..100f,
                enabled = state.eqEnabled,
                onValueChange = { onBassBoostChange(it.toInt()) },
            )

            NIGHTCORE_EQ_LABELS.forEachIndexed { idx, freqLabel ->
                val db = state.eqBandsDb.getOrElse(idx) { 0f }
                val sign = if (db >= 0f) "+" else ""
                StudioLabeledSlider(
                    label = freqLabel,
                    valueText = "$sign%.1f dB".format(db),
                    value = db,
                    valueRange = -12f..12f,
                    enabled = state.eqEnabled,
                    onValueChange = { onEqBandChange(idx, it) },
                )
            }
        }

        Spacer(modifier = Modifier.height(8.dp))
    }
}

@Composable
private fun StudioLabeledSlider(
    label: String,
    valueText: String,
    value: Float,
    valueRange: ClosedFloatingPointRange<Float>,
    onValueChange: (Float) -> Unit,
    enabled: Boolean = true,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text(
                text = label,
                color = if (enabled) NightcoreColors.TextPrimary else NightcoreColors.TextMuted,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
            )
            Text(
                text = valueText,
                color = if (enabled) NightcoreColors.BrightCyan else NightcoreColors.TextMuted,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
            )
        }
        Slider(
            value = value.coerceIn(valueRange.start, valueRange.endInclusive),
            onValueChange = onValueChange,
            valueRange = valueRange,
            enabled = enabled,
            colors = SliderDefaults.colors(
                thumbColor = NightcoreColors.BrightCyan,
                activeTrackColor = NightcoreColors.PrimaryBlue,
                inactiveTrackColor = NightcoreColors.ElevatedNavy,
            ),
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
