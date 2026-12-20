package com.weravens.nightcorestudio.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.weravens.nightcorestudio.audio.BUILTIN_NIGHTCORE_PRESETS
import com.weravens.nightcorestudio.audio.NightcorePreset
import com.weravens.nightcorestudio.ui.theme.NightcoreColors
import com.weravens.nightcorestudio.viewmodel.NightcoreUiState

@Composable
fun PresetsScreen(
    state: NightcoreUiState,
    onApplyPreset: (NightcorePreset) -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptics = LocalHapticFeedback.current

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(NightcoreColors.DeepBlack)
            .padding(horizontal = 16.dp),
    ) {
        Spacer(modifier = Modifier.height(10.dp))
        Text(
            text = "ONE-TAP PROFILES",
            color = NightcoreColors.BrightCyan,
            fontSize = 10.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = 1.6.sp,
        )
        Text(
            text = "Presets",
            color = NightcoreColors.TextPrimary,
            fontSize = 24.sp,
            fontWeight = FontWeight.Bold,
        )
        Text(
            text = "Instant Nightcore speed, pitch, bass & EQ tuned for mobile speakers and headphones.",
            color = NightcoreColors.TextSecondary,
            fontSize = 12.sp,
        )

        Spacer(modifier = Modifier.height(14.dp))

        LazyVerticalGrid(
            columns = GridCells.Fixed(2),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            contentPadding = PaddingValues(bottom = 16.dp),
            modifier = Modifier.weight(1f),
        ) {
            items(BUILTIN_NIGHTCORE_PRESETS, key = { it.id }) { preset ->
                val isActive = state.activePresetId == preset.id && !state.abOriginal
                val shape = RoundedCornerShape(18.dp)
                Column(
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(shape)
                        .background(
                            if (isActive) {
                                Brush.linearGradient(
                                    colors = listOf(
                                        NightcoreColors.PrimaryBlue.copy(alpha = 0.28f),
                                        NightcoreColors.ElevatedNavy,
                                    )
                                )
                            } else {
                                Brush.linearGradient(
                                    colors = listOf(NightcoreColors.DarkNavy, NightcoreColors.DarkNavy)
                                )
                            }
                        )
                        .border(
                            1.dp,
                            if (isActive) NightcoreColors.BrightCyan else NightcoreColors.BorderSubtle,
                            shape,
                        )
                        .clickable {
                            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onApplyPreset(preset)
                        }
                        .padding(14.dp),
                ) {
                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(NightcoreColors.ElevatedNavy)
                                .padding(horizontal = 7.dp, vertical = 3.dp),
                        ) {
                            Text(
                                text = preset.tag.uppercase(),
                                color = if (isActive) NightcoreColors.BrightCyan else NightcoreColors.TextSecondary,
                                fontSize = 9.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Text(
                            text = "%.2f×".format(preset.speed),
                            color = NightcoreColors.BrightCyan,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }

                    Text(
                        text = preset.name,
                        color = NightcoreColors.TextPrimary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                    )

                    Text(
                        text = preset.subtitle,
                        color = NightcoreColors.TextSecondary,
                        fontSize = 11.sp,
                        lineHeight = 15.sp,
                    )

                    val sign = if (preset.pitchSemitones >= 0f) "+" else ""
                    Text(
                        text = "$sign%.1f st · Bass ${preset.bassBoostPercent}%".format(preset.pitchSemitones),
                        color = if (isActive) NightcoreColors.TextPrimary else NightcoreColors.TextMuted,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }
        }
    }
}
