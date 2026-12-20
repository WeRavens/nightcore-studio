package com.weravens.nightcorestudio.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// NIGHTCORE STUDIO official palette — Deep Black / Dark Navy / Electric Blue / Cyan (NO purple)
object NightcoreColors {
    val DeepBlack = Color(0xFF050811)
    val DarkNavy = Color(0xFF0B1222)
    val ElevatedNavy = Color(0xFF111B30)
    val BorderSubtle = Color(0x2838BDF8)
    val PrimaryBlue = Color(0xFF2563EB)
    val BrightBlue = Color(0xFF3B82F6)
    val AccentCyan = Color(0xFF06B6D4)
    val BrightCyan = Color(0xFF22D3EE)
    val Emerald = Color(0xFF10B981)
    val Amber = Color(0xFFF59E0B)
    val TextPrimary = Color(0xFFF1F5F9)
    val TextSecondary = Color(0xFF94A3B8)
    val TextMuted = Color(0xFF7B8CA4)
}

private val NightcoreColorScheme = darkColorScheme(
    primary = NightcoreColors.PrimaryBlue,
    onPrimary = NightcoreColors.TextPrimary,
    secondary = NightcoreColors.AccentCyan,
    onSecondary = NightcoreColors.DeepBlack,
    tertiary = NightcoreColors.BrightCyan,
    background = NightcoreColors.DeepBlack,
    onBackground = NightcoreColors.TextPrimary,
    surface = NightcoreColors.DarkNavy,
    onSurface = NightcoreColors.TextPrimary,
    surfaceVariant = NightcoreColors.ElevatedNavy,
    onSurfaceVariant = NightcoreColors.TextSecondary,
    outline = NightcoreColors.BorderSubtle,
)

@Composable
fun NightcoreStudioTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = NightcoreColorScheme,
        content = content,
    )
}
