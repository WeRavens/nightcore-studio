package com.weravens.nightcorestudio.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.weravens.nightcorestudio.BuildConfig
import com.weravens.nightcorestudio.ui.theme.NightcoreColors
import com.weravens.nightcorestudio.viewmodel.NightcoreUiState

@Composable
fun SettingsScreen(
    state: NightcoreUiState,
    onKeepScreenOnChange: (Boolean) -> Unit,
    onRescan: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current

    Column(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = modifier
            .fillMaxSize()
            .background(NightcoreColors.DeepBlack)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 10.dp),
    ) {
        Text(
            text = "NATIVE ENGINE",
            color = NightcoreColors.BrightCyan,
            fontSize = 10.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = 1.6.sp,
        )
        Text(
            text = "Settings",
            color = NightcoreColors.TextPrimary,
            fontSize = 24.sp,
            fontWeight = FontWeight.Bold,
        )

        // Display Card
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(NightcoreColors.DarkNavy)
                .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(16.dp))
                .padding(16.dp),
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Keep Screen On",
                    color = NightcoreColors.TextPrimary,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = "Prevent screen sleep while enjoying the live visualizer.",
                    color = NightcoreColors.TextSecondary,
                    fontSize = 12.sp,
                )
            }
            Switch(
                checked = state.keepScreenOn,
                onCheckedChange = onKeepScreenOnChange,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = NightcoreColors.DeepBlack,
                    checkedTrackColor = NightcoreColors.BrightCyan,
                ),
            )
        }

        // Rescan action
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(NightcoreColors.DarkNavy)
                .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(16.dp))
                .clickable(onClick = onRescan)
                .padding(16.dp),
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Rescan Device Music",
                    color = NightcoreColors.TextPrimary,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = "${state.tracks.size} audio files currently indexed",
                    color = NightcoreColors.TextSecondary,
                    fontSize = 12.sp,
                )
            }
            Icon(Icons.Rounded.Refresh, contentDescription = null, tint = NightcoreColors.BrightCyan)
        }

        // Privacy Policy link
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(NightcoreColors.DarkNavy)
                .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(16.dp))
                .clickable {
                    runCatching {
                        val intent = Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://nightcore.weravens.com/privacy.html")
                        )
                        context.startActivity(intent)
                    }
                }
                .padding(16.dp),
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Privacy Policy",
                    color = NightcoreColors.TextPrimary,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = "nightcore.weravens.com/privacy.html",
                    color = NightcoreColors.TextSecondary,
                    fontSize = 12.sp,
                )
            }
            Icon(
                Icons.AutoMirrored.Rounded.OpenInNew,
                contentDescription = null,
                tint = NightcoreColors.BrightCyan,
            )
        }

        // Architecture summary
        Column(
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(NightcoreColors.DarkNavy)
                .border(1.dp, NightcoreColors.BorderSubtle, RoundedCornerShape(16.dp))
                .padding(16.dp),
        ) {
            Text(
                text = "About Native Engine",
                color = NightcoreColors.TextPrimary,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                text = "Version ${BuildConfig.VERSION_NAME} (Tahap 1)",
                color = NightcoreColors.BrightCyan,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                text = "• Kotlin + Jetpack Compose (Material 3)\n• AndroidX Media3 ExoPlayer & MediaSessionService\n• Background Playback & Lockscreen Controls\n• Zero-Permission PCM Spectrum Visualizer\n• Hardware Equalizer & Bass Boost\n• 100% On-Device by WeRavens",
                color = NightcoreColors.TextSecondary,
                fontSize = 12.sp,
                lineHeight = 18.sp,
            )
        }

        Spacer(modifier = Modifier.height(12.dp))
    }
}
