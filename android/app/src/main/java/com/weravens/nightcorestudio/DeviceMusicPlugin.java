package com.weravens.nightcorestudio;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.webkit.MimeTypeMap;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

@CapacitorPlugin(
    name = "DeviceMusic",
    permissions = {
        @Permission(
            alias = "audioModern",
            strings = { Manifest.permission.READ_MEDIA_AUDIO }
        ),
        @Permission(
            alias = "audioLegacy",
            strings = { Manifest.permission.READ_EXTERNAL_STORAGE }
        )
    }
)
public class DeviceMusicPlugin extends Plugin {

    private static final int MAX_TRACKS = 2000;
    private static final long MIN_DURATION_MS = 5000L;
    private static final long MAX_AUDIO_BYTES = 250L * 1024L * 1024L;
    private static final String TEMP_FILE_PREFIX = "device-music-active-";
    private static final Pattern ALLOWED_AUDIO_PATH_PATTERN =
        Pattern.compile("^/external/audio/media/\\d+$");

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private String getAudioPermissionAlias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            ? "audioModern"
            : "audioLegacy";
    }

    private String mapPermissionState(PermissionState state) {
        if (state == PermissionState.GRANTED) {
            return "granted";
        }
        if (state == PermissionState.DENIED) {
            return "denied";
        }
        return "prompt";
    }

    private void deleteTempFiles(File cacheDir, String onlyExactName) {
        if (cacheDir == null || !cacheDir.exists()) {
            return;
        }
        if (onlyExactName != null) {
            if (!onlyExactName.startsWith(TEMP_FILE_PREFIX)
                || onlyExactName.contains("/")
                || onlyExactName.contains("\\")
                || onlyExactName.contains("..")) {
                return;
            }
            File target = new File(cacheDir, onlyExactName);
            if (target.exists()) {
                //noinspection ResultOfMethodCallIgnored
                target.delete();
            }
            return;
        }
        File[] files = cacheDir.listFiles();
        if (files == null) {
            return;
        }
        for (File file : files) {
            if (file.getName().startsWith(TEMP_FILE_PREFIX)) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }
    }

    private Context getAppContextSafe() {
        Context ctx = getContext();
        return ctx != null ? ctx.getApplicationContext() : null;
    }

    private Uri validateMusicUri(ContentResolver resolver, String uriString) {
        if (uriString == null || uriString.isEmpty()) {
            return null;
        }
        Uri parsed = Uri.parse(uriString);
        if (!"content".equals(parsed.getScheme())
            || !"media".equals(parsed.getAuthority())
            || parsed.getQuery() != null
            || parsed.getFragment() != null) {
            return null;
        }
        String path = parsed.getPath();
        if (path == null || !ALLOWED_AUDIO_PATH_PATTERN.matcher(path).matches()) {
            return null;
        }
        String[] projection = new String[] { MediaStore.Audio.Media.IS_MUSIC };
        try (Cursor cursor = resolver.query(parsed, projection, null, null, null)) {
            if (cursor == null || !cursor.moveToFirst()) {
                return null;
            }
            int isMusic = cursor.getInt(0);
            return isMusic != 0 ? parsed : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    private String resolveExtension(Uri uri, String mimeType) {
        String ext = null;
        if (mimeType != null && !mimeType.isEmpty()) {
            ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType);
        }
        if (ext == null || ext.isEmpty()) {
            String path = uri.getLastPathSegment();
            if (path != null) {
                int dot = path.lastIndexOf('.');
                if (dot >= 0 && dot + 1 < path.length()) {
                    ext = path.substring(dot + 1);
                }
            }
        }
        if (ext == null || ext.isEmpty()) {
            return ".mp3";
        }
        String clean = ext.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        return clean.isEmpty() ? ".mp3" : "." + clean;
    }

    @Override
    public void load() {
        super.load();
        Context appCtx = getAppContextSafe();
        if (appCtx != null) {
            deleteTempFiles(appCtx.getCacheDir(), null);
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        executor.shutdownNow();
        try {
            executor.awaitTermination(500, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        Context appCtx = getAppContextSafe();
        if (appCtx != null) {
            deleteTempFiles(appCtx.getCacheDir(), null);
        }
    }

    private void runOnExecutor(PluginCall call, Runnable task) {
        if (executor.isShutdown()) {
            call.reject("Device music plugin is shutting down");
            return;
        }
        try {
            executor.execute(task);
        } catch (RejectedExecutionException ex) {
            call.reject("Device music plugin is unavailable", ex);
        }
    }

    @PluginMethod
    public void checkAudioPermission(PluginCall call) {
        PermissionState state = getPermissionState(getAudioPermissionAlias());
        JSObject ret = new JSObject();
        ret.put("status", mapPermissionState(state));
        call.resolve(ret);
    }

    @PluginMethod
    public void requestAudioPermission(PluginCall call) {
        PermissionState state = getPermissionState(getAudioPermissionAlias());
        if (state == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("status", "granted");
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias(getAudioPermissionAlias(), call, "audioPermissionCallback");
    }

    @PermissionCallback
    private void audioPermissionCallback(PluginCall call) {
        PermissionState state = getPermissionState(getAudioPermissionAlias());
        JSObject ret = new JSObject();
        ret.put("status", mapPermissionState(state));
        call.resolve(ret);
    }

    @PluginMethod
    public void scanTracks(PluginCall call) {
        if (getPermissionState(getAudioPermissionAlias()) != PermissionState.GRANTED) {
            call.reject("Audio permission not granted");
            return;
        }

        Context appCtx = getAppContextSafe();
        if (appCtx == null) {
            call.reject("Application context unavailable");
            return;
        }

        runOnExecutor(call, () -> {
            JSArray tracks = new JSArray();
            ContentResolver resolver = appCtx.getContentResolver();
            Uri collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;

            String[] projection = new String[] {
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.TITLE,
                MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.ALBUM,
                MediaStore.Audio.Media.DISPLAY_NAME,
                MediaStore.Audio.Media.DURATION,
                MediaStore.Audio.Media.SIZE,
                MediaStore.Audio.Media.MIME_TYPE,
                MediaStore.Audio.Media.DATE_ADDED
            };

            String selection =
                MediaStore.Audio.Media.IS_MUSIC + " != 0 AND " +
                MediaStore.Audio.Media.DURATION + " >= " + MIN_DURATION_MS;
            String sortOrder = MediaStore.Audio.Media.DATE_ADDED + " DESC";

            try (Cursor cursor = resolver.query(collection, projection, selection, null, sortOrder)) {
                if (cursor != null) {
                    int idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID);
                    int titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE);
                    int artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST);
                    int albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM);
                    int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME);
                    int durationCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION);
                    int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE);
                    int mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE);
                    int dateCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_ADDED);

                    int count = 0;
                    while (cursor.moveToNext() && count < MAX_TRACKS) {
                        long id = cursor.getLong(idCol);
                        long sizeBytes = cursor.getLong(sizeCol);
                        if (sizeBytes <= 0 || sizeBytes > MAX_AUDIO_BYTES) {
                            continue;
                        }

                        long durationMs = cursor.getLong(durationCol);
                        String rawTitle = cursor.getString(titleCol);
                        String rawArtist = cursor.getString(artistCol);
                        String rawAlbum = cursor.getString(albumCol);
                        String displayName = cursor.getString(nameCol);
                        String mimeType = cursor.getString(mimeCol);
                        long dateAdded = cursor.getLong(dateCol);

                        Uri contentUri = ContentUris.withAppendedId(collection, id);
                        String safeDisplayName =
                            (displayName != null && !displayName.trim().isEmpty())
                                ? displayName.trim()
                                : ("track-" + id + resolveExtension(contentUri, mimeType));
                        String safeTitle =
                            (rawTitle != null && !rawTitle.trim().isEmpty())
                                ? rawTitle.trim()
                                : safeDisplayName;
                        String safeArtist =
                            (rawArtist != null && !rawArtist.trim().isEmpty() && !"<unknown>".equalsIgnoreCase(rawArtist.trim()))
                                ? rawArtist.trim()
                                : "Unknown Artist";
                        String safeAlbum =
                            (rawAlbum != null && !rawAlbum.trim().isEmpty() && !"<unknown>".equalsIgnoreCase(rawAlbum.trim()))
                                ? rawAlbum.trim()
                                : "Unknown Album";

                        JSObject track = new JSObject();
                        track.put("id", "android-" + id);
                        track.put("title", safeTitle);
                        track.put("artist", safeArtist);
                        track.put("album", safeAlbum);
                        track.put("fileName", safeDisplayName);
                        track.put("durationSec", durationMs > 0 ? durationMs / 1000.0 : 0.0);
                        track.put("sizeBytes", sizeBytes);
                        track.put("mimeType", mimeType != null ? mimeType : "audio/mpeg");
                        track.put("dateAdded", dateAdded);
                        track.put("contentUri", contentUri.toString());
                        tracks.put(track);
                        count++;
                    }
                }

                JSObject result = new JSObject();
                result.put("tracks", tracks);
                result.put("folderLabel", "Device Music");
                call.resolve(result);
            } catch (Exception ex) {
                call.reject("Failed to scan device music: " + ex.getMessage(), ex);
            }
        });
    }

    @PluginMethod
    public void prepareTrackFile(PluginCall call) {
        if (getPermissionState(getAudioPermissionAlias()) != PermissionState.GRANTED) {
            call.reject("Audio permission not granted");
            return;
        }

        Context appCtx = getAppContextSafe();
        if (appCtx == null) {
            call.reject("Application context unavailable");
            return;
        }

        String uriString = call.getString("contentUri", "");
        runOnExecutor(call, () -> {
            ContentResolver resolver = appCtx.getContentResolver();
            Uri uri = validateMusicUri(resolver, uriString);
            if (uri == null) {
                call.reject("Invalid or unauthorized audio URI");
                return;
            }

            File cacheDir = appCtx.getCacheDir();
            String mimeType = resolver.getType(uri);
            String ext = resolveExtension(uri, mimeType);
            String tempName = TEMP_FILE_PREFIX + UUID.randomUUID().toString() + ext;
            File outFile = new File(cacheDir, tempName);

            long totalBytes = 0;
            byte[] buffer = new byte[65536];

            try (
                InputStream in = resolver.openInputStream(uri);
                FileOutputStream out = new FileOutputStream(outFile, false)
            ) {
                if (in == null) {
                    call.reject("Unable to open selected audio track");
                    return;
                }
                int read;
                while ((read = in.read(buffer)) != -1) {
                    totalBytes += read;
                    if (totalBytes > MAX_AUDIO_BYTES) {
                        out.close();
                        //noinspection ResultOfMethodCallIgnored
                        outFile.delete();
                        call.reject("Audio file exceeds the 250 MB limit");
                        return;
                    }
                    out.write(buffer, 0, read);
                }
                out.flush();

                JSObject result = new JSObject();
                result.put("filePath", outFile.getAbsolutePath());
                result.put("tempFileName", tempName);
                result.put("mimeType", mimeType != null ? mimeType : "audio/mpeg");
                result.put("sizeBytes", totalBytes);
                call.resolve(result);
            } catch (Exception ex) {
                //noinspection ResultOfMethodCallIgnored
                outFile.delete();
                call.reject("Failed to read audio track: " + ex.getMessage(), ex);
            }
        });
    }

    @PluginMethod
    public void cleanupTempFile(PluginCall call) {
        Context appCtx = getAppContextSafe();
        String tempName = call.getString("tempFileName", "");
        if (appCtx != null && tempName != null && !tempName.isEmpty()) {
            deleteTempFiles(appCtx.getCacheDir(), tempName);
        }
        call.resolve();
    }
}
