package com.weravens.nightcorestudio.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.weravens.nightcorestudio.audio.SPECTRUM_BAND_COUNT
import com.weravens.nightcorestudio.audio.SpectrumBus
import com.weravens.nightcorestudio.ui.theme.NightcoreColors
import com.weravens.nightcorestudio.viewmodel.VisualizerStyle
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

@Composable
fun VisualizerCanvas(
    style: VisualizerStyle,
    isPlaying: Boolean,
    modifier: Modifier = Modifier,
) {
    val liveBands by SpectrumBus.bands.collectAsStateWithLifecycle()
    val infinite = rememberInfiniteTransition(label = "idle-viz")
    val phase by infinite.animateFloat(
        initialValue = 0f,
        targetValue = (2f * PI).toFloat(),
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2800, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "idle-phase",
    )

    val barBrush = Brush.verticalGradient(
        colors = listOf(
            NightcoreColors.BrightCyan,
            NightcoreColors.BrightBlue,
            NightcoreColors.PrimaryBlue,
        )
    )

    Canvas(modifier = modifier.fillMaxSize()) {
        val w = size.width
        val h = size.height
        val count = SPECTRUM_BAND_COUNT

        fun bandAt(idx: Int): Float {
            val live = liveBands.getOrElse(idx) { 0f }
            return if (isPlaying && live > 0.015f) {
                live.coerceIn(0.04f, 1f)
            } else if (isPlaying) {
                (0.12f + 0.14f * sin(phase * 2.2f + idx * 0.42f)).coerceIn(0.05f, 0.35f)
            } else {
                (0.08f + 0.06f * sin(phase + idx * 0.35f)).coerceIn(0.04f, 0.18f)
            }
        }

        when (style) {
            VisualizerStyle.SPECTRUM -> {
                val gap = w * 0.012f
                val barW = ((w - gap * (count - 1)) / count).coerceAtLeast(2f)
                for (i in 0 until count) {
                    val value = bandAt(i)
                    val barH = (h * 0.88f * value).coerceAtLeast(4f)
                    val x = i * (barW + gap)
                    val y = h - barH
                    drawRoundRect(
                        brush = barBrush,
                        topLeft = Offset(x, y),
                        size = Size(barW, barH),
                        cornerRadius = CornerRadius(barW / 2f, barW / 2f),
                    )
                    // Crisp cyan peak cap
                    drawRoundRect(
                        color = NightcoreColors.BrightCyan,
                        topLeft = Offset(x, (y - 4f).coerceAtLeast(0f)),
                        size = Size(barW, 2.5f),
                        cornerRadius = CornerRadius(2f, 2f),
                    )
                }
            }

            VisualizerStyle.CIRCULAR -> {
                val cx = w / 2f
                val cy = h / 2f
                val minDim = min(w, h)
                val innerR = minDim * 0.25f
                val maxSpike = minDim * 0.20f

                drawCircle(
                    color = NightcoreColors.BorderSubtle,
                    radius = innerR,
                    center = Offset(cx, cy),
                    style = Stroke(width = 2f),
                )

                for (i in 0 until count) {
                    val angle = (i.toFloat() / count) * 2f * PI.toFloat() - (PI / 2f).toFloat()
                    val value = bandAt(i)
                    val r0 = innerR + 4f
                    val r1 = r0 + maxSpike * value + 4f
                    val start = Offset(cx + cos(angle) * r0, cy + sin(angle) * r0)
                    val end = Offset(cx + cos(angle) * r1, cy + sin(angle) * r1)
                    drawLine(
                        color = if (i % 2 == 0) NightcoreColors.BrightCyan else NightcoreColors.BrightBlue,
                        start = start,
                        end = end,
                        strokeWidth = 5f,
                        cap = StrokeCap.Round,
                    )
                }
            }

            VisualizerStyle.WAVEFORM -> {
                val midY = h / 2f
                val stepX = w / (count - 1).coerceAtLeast(1)
                val topPath = Path()
                val bottomPath = Path()

                for (i in 0 until count) {
                    val value = bandAt(i)
                    val amp = h * 0.42f * value
                    val x = i * stepX
                    if (i == 0) {
                        topPath.moveTo(x, midY - amp)
                        bottomPath.moveTo(x, midY + amp)
                    } else {
                        topPath.lineTo(x, midY - amp)
                        bottomPath.lineTo(x, midY + amp)
                    }
                }

                drawLine(
                    color = NightcoreColors.BorderSubtle,
                    start = Offset(0f, midY),
                    end = Offset(w, midY),
                    strokeWidth = 1.5f,
                )
                drawPath(
                    path = topPath,
                    color = NightcoreColors.BrightCyan,
                    style = Stroke(width = 4f, cap = StrokeCap.Round),
                )
                drawPath(
                    path = bottomPath,
                    color = NightcoreColors.BrightBlue,
                    style = Stroke(width = 4f, cap = StrokeCap.Round),
                )
            }
        }
    }
}
