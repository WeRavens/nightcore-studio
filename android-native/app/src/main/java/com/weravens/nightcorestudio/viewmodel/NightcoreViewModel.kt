package com.weravens.nightcorestudio.viewmodel

import android.app.Application
import android.content.ComponentName
import android.net.Uri
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.weravens.nightcorestudio.audio.BUILTIN_NIGHTCORE_PRESETS
import com.weravens.nightcorestudio.audio.NightcoreFxState
import com.weravens.nightcorestudio.audio.NightcoreFxStateHolder
import com.weravens.nightcorestudio.audio.NightcoreMath
import com.weravens.nightcorestudio.audio.NightcorePlaybackService
import com.weravens.nightcorestudio.audio.NightcorePreset
import com.weravens.nightcorestudio.data.DeviceMusicRepository
import com.weravens.nightcorestudio.data.DeviceTrack
import com.weravens.nightcorestudio.data.TrackSortOrder
import com.weravens.nightcorestudio.data.filterAndSortTracks
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

enum class VisualizerStyle(val label: String) {
    SPECTRUM("Spectrum"),
    CIRCULAR("Circular"),
    WAVEFORM("Waveform"),
}

data class NightcoreUiState(
    val hasAudioPermission: Boolean = false,
    val tracks: List<DeviceTrack> = emptyList(),
    val isScanning: Boolean = false,
    val hasScannedOnce: Boolean = false,
    val searchQuery: String = "",
    val sortOrder: TrackSortOrder = TrackSortOrder.RECENT,
    val currentTrack: DeviceTrack? = null,
    val isPlaying: Boolean = false,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val repeatMode: Int = Player.REPEAT_MODE_OFF,
    val shuffleEnabled: Boolean = false,
    val speed: Float = 1.25f,
    val pitchSemitones: Float = NightcoreMath.speedToSemitones(1.25f),
    val linked: Boolean = true,
    val abOriginal: Boolean = false,
    val activePresetId: String? = "classic-nightcore",
    val visualizerStyle: VisualizerStyle = VisualizerStyle.SPECTRUM,
    val eqEnabled: Boolean = true,
    val bassBoostPercent: Int = 20,
    val eqBandsDb: List<Float> = listOf(2.5f, 0.5f, 0.0f, 1.5f, 3.0f),
    val keepScreenOn: Boolean = false,
    val statusMessage: String? = null,
) {
    val filteredTracks: List<DeviceTrack>
        get() = filterAndSortTracks(tracks, searchQuery, sortOrder)

    val effectivePlaybackParams: Pair<Float, Float>
        get() = NightcoreMath.computeEffectivePlaybackParams(speed, pitchSemitones, linked, abOriginal)
}

@UnstableApi
class NightcoreViewModel(application: Application) : AndroidViewModel(application) {

    val repository = DeviceMusicRepository(application)

    private val _uiState = MutableStateFlow(NightcoreUiState())
    val uiState: StateFlow<NightcoreUiState> = _uiState.asStateFlow()

    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var mediaController: MediaController? = null
    private var positionPollJob: Job? = null
    private var queueByMediaId: Map<String, DeviceTrack> = emptyMap()

    private val playerListener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            _uiState.update { it.copy(isPlaying = isPlaying) }
            if (isPlaying) startPositionPolling() else stopPositionPolling()
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            val ctrl = mediaController ?: return
            _uiState.update {
                it.copy(
                    durationMs = ctrl.duration.takeIf { d -> d > 0L } ?: it.currentTrack?.durationMs ?: 0L,
                    positionMs = ctrl.currentPosition.coerceAtLeast(0L),
                )
            }
        }

        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            val id = mediaItem?.mediaId
            val matched = id?.let { queueByMediaId[it] }
            val ctrl = mediaController
            _uiState.update {
                it.copy(
                    currentTrack = matched ?: it.currentTrack,
                    durationMs = ctrl?.duration?.takeIf { d -> d > 0L } ?: matched?.durationMs ?: it.durationMs,
                    positionMs = 0L,
                )
            }
        }

        override fun onRepeatModeChanged(repeatMode: Int) {
            _uiState.update { it.copy(repeatMode = repeatMode) }
        }

        override fun onShuffleModeEnabledChanged(shuffleModeEnabled: Boolean) {
            _uiState.update { it.copy(shuffleEnabled = shuffleModeEnabled) }
        }
    }

    init {
        syncFxHolder()
        connectMediaController()
    }

    private fun connectMediaController() {
        val app = getApplication<Application>()
        val token = SessionToken(app, ComponentName(app, NightcorePlaybackService::class.java))
        val future = MediaController.Builder(app, token).buildAsync()
        controllerFuture = future
        future.addListener(
            {
                runCatching {
                    val controller = future.get()
                    mediaController = controller
                    controller.addListener(playerListener)
                    applyPlaybackParametersToPlayer()
                    _uiState.update { state ->
                        val activeId = controller.currentMediaItem?.mediaId
                        val currentTrack = activeId?.let { queueByMediaId[it] } ?: state.currentTrack
                        state.copy(
                            isPlaying = controller.isPlaying,
                            repeatMode = controller.repeatMode,
                            shuffleEnabled = controller.shuffleModeEnabled,
                            positionMs = controller.currentPosition.coerceAtLeast(0L),
                            durationMs = controller.duration.takeIf { d -> d > 0L } ?: currentTrack?.durationMs ?: 0L,
                            currentTrack = currentTrack,
                        )
                    }
                    if (controller.isPlaying) {
                        startPositionPolling()
                    }
                }
            },
            ContextCompat.getMainExecutor(app),
        )
    }

    private fun startPositionPolling() {
        positionPollJob?.cancel()
        positionPollJob = viewModelScope.launch {
            while (isActive) {
                val ctrl = mediaController
                if (ctrl != null && ctrl.isPlaying) {
                    _uiState.update {
                        it.copy(
                            positionMs = ctrl.currentPosition.coerceAtLeast(0L),
                            durationMs = ctrl.duration.takeIf { d -> d > 0L } ?: it.durationMs,
                        )
                    }
                }
                delay(100L)
            }
        }
    }

    private fun stopPositionPolling() {
        positionPollJob?.cancel()
        positionPollJob = null
    }

    private fun applyPlaybackParametersToPlayer() {
        val (effectiveSpeed, effectivePitch) = _uiState.value.effectivePlaybackParams
        mediaController?.setPlaybackParameters(PlaybackParameters(effectiveSpeed, effectivePitch))
    }

    private fun syncFxHolder() {
        val state = _uiState.value
        NightcoreFxStateHolder.update(
            NightcoreFxState(
                eqEnabled = state.eqEnabled && !state.abOriginal,
                bassBoostPercent = if (state.abOriginal) 0 else state.bassBoostPercent,
                eqBandsDb = if (state.abOriginal) List(5) { 0f } else state.eqBandsDb,
            )
        )
    }

    private fun DeviceTrack.toMediaItem(): MediaItem {
        val metadata = MediaMetadata.Builder()
            .setTitle(title)
            .setArtist(artist)
            .setAlbumTitle(album)
            .build()
        return MediaItem.Builder()
            .setMediaId(id.toString())
            .setUri(contentUri)
            .setMediaMetadata(metadata)
            .build()
    }

    fun onPermissionResult(granted: Boolean) {
        _uiState.update { it.copy(hasAudioPermission = granted) }
        if (granted) {
            rescanTracks()
        }
    }

    fun rescanTracks() {
        if (_uiState.value.isScanning) return
        viewModelScope.launch {
            _uiState.update { it.copy(isScanning = true) }
            val tracks = repository.scanDeviceTracks()
            _uiState.update {
                it.copy(
                    tracks = tracks,
                    isScanning = false,
                    hasScannedOnce = true,
                    statusMessage = if (tracks.isEmpty()) "No audio tracks found on device." else "Detected ${tracks.size} tracks",
                )
            }
        }
    }

    fun openSingleDocument(uri: Uri) {
        viewModelScope.launch {
            val track = repository.buildTrackFromDocumentUri(uri)
            if (track == null) {
                _uiState.update { it.copy(statusMessage = "Unable to open selected audio file.") }
                return@launch
            }
            val ctrl = mediaController
            queueByMediaId = mapOf(track.id.toString() to track)
            _uiState.update {
                it.copy(
                    currentTrack = track,
                    positionMs = 0L,
                    durationMs = track.durationMs,
                    statusMessage = "Playing ${track.title}",
                )
            }
            if (ctrl != null) {
                ctrl.setMediaItem(track.toMediaItem())
                applyPlaybackParametersToPlayer()
                ctrl.prepare()
                ctrl.play()
            }
        }
    }

    fun playTrackFromFilteredList(track: DeviceTrack) {
        val ctrl = mediaController ?: return
        val queue = _uiState.value.filteredTracks.ifEmpty { listOf(track) }
        val startIndex = queue.indexOfFirst { it.id == track.id }.coerceAtLeast(0)
        queueByMediaId = queue.associateBy { it.id.toString() }
        val mediaItems = queue.map { it.toMediaItem() }

        _uiState.update {
            it.copy(
                currentTrack = track,
                positionMs = 0L,
                durationMs = track.durationMs,
            )
        }
        ctrl.setMediaItems(mediaItems, startIndex, 0L)
        applyPlaybackParametersToPlayer()
        ctrl.prepare()
        ctrl.play()
    }

    fun togglePlayPause() {
        val ctrl = mediaController ?: return
        if (ctrl.isPlaying) {
            ctrl.pause()
        } else if (ctrl.mediaItemCount > 0) {
            if (ctrl.playbackState == Player.STATE_ENDED) {
                ctrl.seekTo(0L)
            }
            ctrl.play()
        } else {
            _uiState.value.filteredTracks.firstOrNull()?.let { playTrackFromFilteredList(it) }
        }
    }

    fun skipNext() {
        val ctrl = mediaController ?: return
        if (ctrl.hasNextMediaItem()) {
            ctrl.seekToNextMediaItem()
        } else if (ctrl.mediaItemCount > 0) {
            ctrl.seekTo(0, 0L)
        }
    }

    fun skipPrevious() {
        val ctrl = mediaController ?: return
        if (ctrl.currentPosition > 3000L) {
            ctrl.seekTo(0L)
        } else if (ctrl.hasPreviousMediaItem()) {
            ctrl.seekToPreviousMediaItem()
        } else if (ctrl.mediaItemCount > 0) {
            ctrl.seekTo(ctrl.mediaItemCount - 1, 0L)
        }
    }

    fun seekTo(positionMs: Long) {
        val safe = positionMs.coerceAtLeast(0L)
        mediaController?.seekTo(safe)
        _uiState.update { it.copy(positionMs = safe) }
    }

    fun toggleRepeat() {
        val ctrl = mediaController ?: return
        val next = when (ctrl.repeatMode) {
            Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
            Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
            else -> Player.REPEAT_MODE_OFF
        }
        ctrl.repeatMode = next
    }

    fun toggleShuffle() {
        val ctrl = mediaController ?: return
        ctrl.shuffleModeEnabled = !ctrl.shuffleModeEnabled
    }

    fun setSpeed(speed: Float) {
        val clamped = NightcoreMath.clampSpeed(speed)
        _uiState.update { state ->
            state.copy(
                speed = clamped,
                pitchSemitones = if (state.linked) NightcoreMath.speedToSemitones(clamped) else state.pitchSemitones,
                activePresetId = null,
                abOriginal = false,
            )
        }
        applyPlaybackParametersToPlayer()
        syncFxHolder()
    }

    fun setPitchSemitones(semitones: Float) {
        val clamped = NightcoreMath.clampPitchSemitones(semitones)
        _uiState.update { state ->
            val nextSpeed = if (state.linked) {
                NightcoreMath.clampSpeed(NightcoreMath.semitonesToPitchFactor(clamped))
            } else {
                state.speed
            }
            state.copy(
                speed = nextSpeed,
                pitchSemitones = clamped,
                activePresetId = null,
                abOriginal = false,
            )
        }
        applyPlaybackParametersToPlayer()
        syncFxHolder()
    }

    fun toggleLinked() {
        _uiState.update { state ->
            val nextLinked = !state.linked
            state.copy(
                linked = nextLinked,
                pitchSemitones = if (nextLinked) NightcoreMath.speedToSemitones(state.speed) else state.pitchSemitones,
            )
        }
        applyPlaybackParametersToPlayer()
    }

    fun toggleAbOriginal() {
        _uiState.update { it.copy(abOriginal = !it.abOriginal) }
        applyPlaybackParametersToPlayer()
        syncFxHolder()
    }

    fun applyPreset(preset: NightcorePreset) {
        _uiState.update {
            it.copy(
                speed = preset.speed,
                pitchSemitones = preset.pitchSemitones,
                linked = preset.linked,
                bassBoostPercent = preset.bassBoostPercent,
                eqBandsDb = preset.eqBandOffsetsDb,
                activePresetId = preset.id,
                abOriginal = false,
            )
        }
        applyPlaybackParametersToPlayer()
        syncFxHolder()
    }

    fun cycleQuickPreset() {
        val ids = listOf("classic-nightcore", "soft-nightcore", "hypercore", "daycore", "normal")
        val currentIdx = ids.indexOf(_uiState.value.activePresetId)
        val nextId = ids[(currentIdx + 1) % ids.size]
        val preset = BUILTIN_NIGHTCORE_PRESETS.first { it.id == nextId }
        applyPreset(preset)
        _uiState.update { it.copy(statusMessage = "Preset: ${preset.name}") }
    }

    fun setEqEnabled(enabled: Boolean) {
        _uiState.update { it.copy(eqEnabled = enabled) }
        syncFxHolder()
    }

    fun setBassBoostPercent(percent: Int) {
        _uiState.update { it.copy(bassBoostPercent = percent.coerceIn(0, 100), activePresetId = null) }
        syncFxHolder()
    }

    fun setEqBandDb(index: Int, db: Float) {
        _uiState.update { state ->
            val updated = state.eqBandsDb.toMutableList()
            if (index in updated.indices) {
                updated[index] = db.coerceIn(-12f, 12f)
            }
            state.copy(eqBandsDb = updated, activePresetId = null)
        }
        syncFxHolder()
    }

    fun resetFx() {
        val normal = BUILTIN_NIGHTCORE_PRESETS.first { it.id == "normal" }
        applyPreset(normal)
    }

    fun setVisualizerStyle(style: VisualizerStyle) {
        _uiState.update { it.copy(visualizerStyle = style) }
    }

    fun setKeepScreenOn(enabled: Boolean) {
        _uiState.update { it.copy(keepScreenOn = enabled) }
    }

    fun setSearchQuery(query: String) {
        _uiState.update { it.copy(searchQuery = query) }
    }

    fun setSortOrder(order: TrackSortOrder) {
        _uiState.update { it.copy(sortOrder = order) }
    }

    fun clearStatusMessage() {
        _uiState.update { it.copy(statusMessage = null) }
    }

    override fun onCleared() {
        stopPositionPolling()
        mediaController?.removeListener(playerListener)
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
        mediaController = null
        super.onCleared()
    }
}
