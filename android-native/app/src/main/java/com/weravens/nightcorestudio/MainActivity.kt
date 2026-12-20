package com.weravens.nightcorestudio

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Equalizer
import androidx.compose.material.icons.rounded.LibraryMusic
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.media3.common.util.UnstableApi
import com.weravens.nightcorestudio.ui.components.MiniPlayerBar
import com.weravens.nightcorestudio.ui.components.NowPlayingSheet
import com.weravens.nightcorestudio.ui.screens.MusicLibraryScreen
import com.weravens.nightcorestudio.ui.screens.PresetsScreen
import com.weravens.nightcorestudio.ui.screens.SettingsScreen
import com.weravens.nightcorestudio.ui.screens.StudioFxScreen
import com.weravens.nightcorestudio.ui.theme.NightcoreColors
import com.weravens.nightcorestudio.ui.theme.NightcoreStudioTheme
import com.weravens.nightcorestudio.viewmodel.NightcoreViewModel

private enum class StudioTab(val label: String, val icon: ImageVector) {
    MUSIC("Music", Icons.Rounded.LibraryMusic),
    STUDIO("Studio", Icons.Rounded.Equalizer),
    PRESETS("Presets", Icons.Rounded.AutoAwesome),
    SETTINGS("Settings", Icons.Rounded.Settings),
}

@UnstableApi
class MainActivity : ComponentActivity() {

    private fun requiredAudioPermission(): String {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        )

        setContent {
            NightcoreStudioTheme {
                val vm: NightcoreViewModel = viewModel()
                val state by vm.uiState.collectAsStateWithLifecycle()
                val snackbarHostState = remember { SnackbarHostState() }

                var activeTab by rememberSaveable { mutableStateOf(StudioTab.MUSIC) }
                var showNowPlaying by rememberSaveable { mutableStateOf(false) }

                val audioPermissionLauncher = rememberLauncherForActivityResult(
                    contract = ActivityResultContracts.RequestPermission(),
                ) { granted ->
                    vm.onPermissionResult(granted)
                }

                val openDocumentLauncher = rememberLauncherForActivityResult(
                    contract = ActivityResultContracts.OpenDocument(),
                ) { uri ->
                    if (uri != null) {
                        vm.openSingleDocument(uri)
                    }
                }

                LaunchedEffect(Unit) {
                    val granted = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        requiredAudioPermission(),
                    ) == PackageManager.PERMISSION_GRANTED
                    vm.onPermissionResult(granted)
                }

                LaunchedEffect(state.keepScreenOn) {
                    if (state.keepScreenOn) {
                        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    } else {
                        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                }

                LaunchedEffect(state.statusMessage) {
                    val message = state.statusMessage
                    if (message != null) {
                        snackbarHostState.showSnackbar(message)
                        vm.clearStatusMessage()
                    }
                }

                Scaffold(
                    containerColor = NightcoreColors.DeepBlack,
                    snackbarHost = { SnackbarHost(snackbarHostState) },
                    bottomBar = {
                        Column(
                            modifier = Modifier
                                .background(NightcoreColors.DarkNavy)
                                .navigationBarsPadding(),
                        ) {
                            MiniPlayerBar(
                                state = state,
                                repository = vm.repository,
                                onExpand = { showNowPlaying = true },
                                onTogglePlay = { vm.togglePlayPause() },
                                onNext = { vm.skipNext() },
                            )

                            NavigationBar(
                                containerColor = NightcoreColors.DarkNavy,
                                contentColor = NightcoreColors.TextPrimary,
                            ) {
                                StudioTab.entries.forEach { tab ->
                                    val selected = activeTab == tab
                                    NavigationBarItem(
                                        selected = selected,
                                        onClick = { activeTab = tab },
                                        icon = { Icon(tab.icon, contentDescription = tab.label) },
                                        label = { Text(tab.label) },
                                        colors = NavigationBarItemDefaults.colors(
                                            selectedIconColor = NightcoreColors.BrightCyan,
                                            selectedTextColor = NightcoreColors.BrightCyan,
                                            indicatorColor = NightcoreColors.PrimaryBlue.copy(alpha = 0.24f),
                                            unselectedIconColor = NightcoreColors.TextSecondary,
                                            unselectedTextColor = NightcoreColors.TextSecondary,
                                        ),
                                    )
                                }
                            }
                        }
                    },
                ) { innerPadding ->
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .statusBarsPadding()
                            .padding(innerPadding),
                    ) {
                        when (activeTab) {
                            StudioTab.MUSIC -> MusicLibraryScreen(
                                state = state,
                                repository = vm.repository,
                                onRequestPermission = {
                                    audioPermissionLauncher.launch(requiredAudioPermission())
                                },
                                onRescan = { vm.rescanTracks() },
                                onOpenDocument = { openDocumentLauncher.launch(arrayOf("audio/*")) },
                                onSearchChange = { vm.setSearchQuery(it) },
                                onSortChange = { vm.setSortOrder(it) },
                                onCyclePreset = { vm.cycleQuickPreset() },
                                onTrackClick = { vm.playTrackFromFilteredList(it) },
                                onTogglePlay = { vm.togglePlayPause() },
                            )

                            StudioTab.STUDIO -> StudioFxScreen(
                                state = state,
                                onSpeedChange = { vm.setSpeed(it) },
                                onPitchChange = { vm.setPitchSemitones(it) },
                                onToggleLink = { vm.toggleLinked() },
                                onToggleAbOriginal = { vm.toggleAbOriginal() },
                                onEqEnabledChange = { vm.setEqEnabled(it) },
                                onBassBoostChange = { vm.setBassBoostPercent(it) },
                                onEqBandChange = { idx, db -> vm.setEqBandDb(idx, db) },
                                onResetFx = { vm.resetFx() },
                                onSelectVisualizer = { vm.setVisualizerStyle(it) },
                            )

                            StudioTab.PRESETS -> PresetsScreen(
                                state = state,
                                onApplyPreset = { vm.applyPreset(it) },
                            )

                            StudioTab.SETTINGS -> SettingsScreen(
                                state = state,
                                onKeepScreenOnChange = { vm.setKeepScreenOn(it) },
                                onRescan = { vm.rescanTracks() },
                            )
                        }
                    }
                }

                if (showNowPlaying) {
                    NowPlayingSheet(
                        state = state,
                        repository = vm.repository,
                        onDismiss = { showNowPlaying = false },
                        onTogglePlay = { vm.togglePlayPause() },
                        onNext = { vm.skipNext() },
                        onPrev = { vm.skipPrevious() },
                        onSeek = { vm.seekTo(it) },
                        onToggleShuffle = { vm.toggleShuffle() },
                        onToggleRepeat = { vm.toggleRepeat() },
                        onToggleAbOriginal = { vm.toggleAbOriginal() },
                        onSelectSpeed = { vm.setSpeed(it) },
                        onSelectVisualizer = { vm.setVisualizerStyle(it) },
                    )
                }
            }
        }
    }
}
