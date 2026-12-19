use serde::Serialize;
use std::collections::hash_map::DefaultHasher;
use std::collections::HashSet;
use std::fs::{self, File};
use std::hash::{Hash, Hasher};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;
use tauri::ipc::Response;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

const MAX_SCAN_DEPTH: usize = 5;
const MAX_TRACKS: usize = 2000;
const MAX_AUDIO_BYTES: u64 = 250 * 1024 * 1024;

#[derive(Default)]
struct AuthorizedAudioState {
    files: Arc<Mutex<HashSet<PathBuf>>>,
    approved_roots: Arc<Mutex<HashSet<PathBuf>>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceAudioTrackDto {
    id: String,
    title: String,
    artist: String,
    album: String,
    file_name: String,
    path: String,
    size_bytes: u64,
    mime_type: String,
    date_added: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceMusicScanResponse {
    tracks: Vec<DeviceAudioTrackDto>,
    folder_label: String,
}

fn extension_to_mime(ext: &str) -> Option<&'static str> {
    match ext {
        "mp3" => Some("audio/mpeg"),
        "wav" => Some("audio/wav"),
        "flac" => Some("audio/flac"),
        "ogg" => Some("audio/ogg"),
        "m4a" => Some("audio/mp4"),
        "aac" => Some("audio/aac"),
        "opus" => Some("audio/opus"),
        "webm" => Some("audio/webm"),
        _ => None,
    }
}

fn parse_artist_and_title(stem: &str) -> (String, String) {
    let trimmed = stem.trim();
    if let Some((artist, title)) = trimmed.split_once(" - ") {
        let a = artist.trim();
        let t = title.trim();
        if !a.is_empty() && !t.is_empty() {
            return (a.to_string(), t.to_string());
        }
    }
    ("Unknown Artist".to_string(), trimmed.to_string())
}

fn stable_track_id(canonical: &Path) -> String {
    let mut hasher = DefaultHasher::new();
    canonical.to_string_lossy().hash(&mut hasher);
    format!("tauri-{:016x}", hasher.finish())
}

fn scan_dir_recursive(
    dir: &Path,
    canonical_root: &Path,
    depth: usize,
    tracks: &mut Vec<DeviceAudioTrackDto>,
    authorized: &mut HashSet<PathBuf>,
) {
    if depth > MAX_SCAN_DEPTH || tracks.len() >= MAX_TRACKS {
        return;
    }

    let entries = match fs::read_dir(dir) {
        Ok(iter) => iter,
        Err(_) => return,
    };

    for entry_result in entries {
        if tracks.len() >= MAX_TRACKS {
            break;
        }
        let entry = match entry_result {
            Ok(e) => e,
            Err(_) => continue,
        };
        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };
        if file_type.is_symlink() {
            continue;
        }

        let path = entry.path();
        if file_type.is_dir() {
            scan_dir_recursive(&path, canonical_root, depth + 1, tracks, authorized);
            continue;
        }
        if !file_type.is_file() {
            continue;
        }

        let ext = match path.extension().and_then(|e| e.to_str()) {
            Some(e) => e.to_ascii_lowercase(),
            None => continue,
        };
        let mime_type = match extension_to_mime(&ext) {
            Some(m) => m,
            None => continue,
        };

        let canonical = match fs::canonicalize(&path) {
            Ok(p) => p,
            Err(_) => continue,
        };
        if !canonical.starts_with(canonical_root) {
            continue;
        }

        let metadata = match fs::metadata(&canonical) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if !metadata.is_file() {
            continue;
        }
        let size_bytes = metadata.len();
        if size_bytes == 0 || size_bytes > MAX_AUDIO_BYTES {
            continue;
        }

        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("track")
            .to_string();
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&file_name);
        let (artist, title) = parse_artist_and_title(stem);
        let album = path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("Music")
            .to_string();
        let date_added = metadata
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let path_string = canonical.to_string_lossy().to_string();
        let id = stable_track_id(&canonical);

        authorized.insert(canonical);
        tracks.push(DeviceAudioTrackDto {
            id,
            title,
            artist,
            album,
            file_name,
            path: path_string,
            size_bytes,
            mime_type: mime_type.to_string(),
            date_added,
        });
    }
}

fn default_music_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .audio_dir()
        .or_else(|_| app.path().home_dir().map(|h| h.join("Music")))
        .map_err(|err| format!("Unable to resolve Music folder: {err}"))
}

#[tauri::command]
async fn pick_desktop_music_folder(
    app: tauri::AppHandle,
    state: tauri::State<'_, AuthorizedAudioState>,
) -> Result<Option<String>, String> {
    let selected = tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().blocking_pick_folder()
    })
    .await
    .map_err(|err| format!("Folder dialog failed: {err}"))?;

    let Some(file_path) = selected else {
        return Ok(None);
    };
    let path_buf = file_path
        .into_path()
        .map_err(|err| format!("Selected folder path is invalid: {err}"))?;
    let canonical = fs::canonicalize(&path_buf)
        .map_err(|err| format!("Unable to access selected folder: {err}"))?;

    let mut guard = state
        .approved_roots
        .lock()
        .map_err(|_| "Failed to update approved music folders".to_string())?;
    guard.insert(canonical.clone());

    Ok(Some(canonical.to_string_lossy().to_string()))
}

#[tauri::command]
async fn scan_device_music(
    app: tauri::AppHandle,
    state: tauri::State<'_, AuthorizedAudioState>,
    custom_dir: Option<String>,
) -> Result<DeviceMusicScanResponse, String> {
    let root_dir = match custom_dir.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    }) {
        Some(dir) => {
            let candidate = fs::canonicalize(PathBuf::from(dir))
                .map_err(|err| format!("Unable to access music folder: {err}"))?;
            let is_approved = {
                let guard = state
                    .approved_roots
                    .lock()
                    .map_err(|_| "Failed to verify approved folders".to_string())?;
                guard.iter().any(|root| candidate.starts_with(root))
            };
            let is_default = default_music_dir(&app)
                .ok()
                .and_then(|d| fs::canonicalize(d).ok())
                .map(|d| candidate.starts_with(&d))
                .unwrap_or(false);
            if !is_approved && !is_default {
                return Err("Selected folder must be chosen via the native folder picker".to_string());
            }
            candidate
        }
        None => default_music_dir(&app)?,
    };

    let files_state = Arc::clone(&state.files);
    tauri::async_runtime::spawn_blocking(move || {
        let folder_label = root_dir
            .file_name()
            .and_then(|n| n.to_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| "Music".to_string());

        let mut tracks = Vec::new();
        let mut authorized = HashSet::new();

        if root_dir.exists() && root_dir.is_dir() {
            if let Ok(canonical_root) = fs::canonicalize(&root_dir) {
                scan_dir_recursive(&canonical_root, &canonical_root, 0, &mut tracks, &mut authorized);
            }
        }

        tracks.sort_by(|a, b| b.date_added.cmp(&a.date_added));

        let mut guard = files_state
            .lock()
            .map_err(|_| "Failed to update authorized audio list".to_string())?;
        *guard = authorized;

        Ok(DeviceMusicScanResponse {
            tracks,
            folder_label,
        })
    })
    .await
    .map_err(|err| format!("Music scan task failed: {err}"))?
}

#[tauri::command]
async fn read_device_music_file(
    state: tauri::State<'_, AuthorizedAudioState>,
    path: String,
) -> Result<Response, String> {
    let files_state = Arc::clone(&state.files);
    tauri::async_runtime::spawn_blocking(move || {
        let canonical = fs::canonicalize(PathBuf::from(&path))
            .map_err(|err| format!("Unable to resolve audio file: {err}"))?;

        let is_allowed = {
            let guard = files_state
                .lock()
                .map_err(|_| "Failed to check authorized audio list".to_string())?;
            guard.contains(&canonical)
        };

        if !is_allowed {
            return Err("Unauthorized audio file path".to_string());
        }

        let file = File::open(&canonical)
            .map_err(|err| format!("Unable to open audio file: {err}"))?;
        let metadata = file
            .metadata()
            .map_err(|err| format!("Unable to inspect audio file: {err}"))?;
        if !metadata.is_file() || metadata.len() == 0 || metadata.len() > MAX_AUDIO_BYTES {
            return Err("Audio file size is outside allowed bounds".to_string());
        }

        let mut bytes = Vec::with_capacity(metadata.len() as usize);
        file.take(MAX_AUDIO_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|err| format!("Failed to read audio file: {err}"))?;
        if bytes.is_empty() || (bytes.len() as u64) > MAX_AUDIO_BYTES {
            return Err("Audio file size is outside allowed bounds".to_string());
        }
        Ok(Response::new(bytes))
    })
    .await
    .map_err(|err| format!("Audio read task failed: {err}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AuthorizedAudioState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            pick_desktop_music_folder,
            scan_device_music,
            read_device_music_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
