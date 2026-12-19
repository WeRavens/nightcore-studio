# Google Play Store Release Guide — NIGHTCORE STUDIO

This guide walks through signing, building, and publishing **NIGHTCORE STUDIO** (`com.weravens.nightcorestudio`) by **WeRavens** to the Google Play Store using Capacitor 9.

> **Important Security Note:** Never commit `*.jks`, `*.keystore`, or `android/keystore.properties` to Git. All three patterns are already excluded in `.gitignore`. Keep an encrypted offline backup of your upload keystore and passwords—losing them requires requesting an upload key reset from Google Play Support.

---

## 1. Create a Private Upload Keystore

Generate a dedicated RSA upload keystore locally (run outside the repository, or move it immediately to a secure vault such as `~/.keystores/`):

```powershell
# Windows PowerShell (ensure JDK keytool is on PATH)
New-Item -ItemType Directory -Force "$HOME\.keystores" | Out-Null
keytool -genkeypair -v `
  -keystore "$HOME\.keystores\nightcore-upload.jks" `
  -storetype JKS `
  -keyalg RSA `
  -keysize 2048 `
  -validity 10000 `
  -alias nightcore-upload
```

Or on macOS / Linux:

```bash
mkdir -p ~/.keystores
keytool -genkeypair -v \
  -keystore ~/.keystores/nightcore-upload.jks \
  -storetype JKS \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -alias nightcore-upload
```

Fill in the certificate details (e.g., `O=WeRavens`, `CN=WeRavens`) and save the keystore password, key alias (`nightcore-upload`), and key password in your password manager.

---

## 2. Configure Local Signing & GitHub Actions Secrets

### A. Local signing (`android/keystore.properties` — never committed)

Create `android/keystore.properties` with forward slashes (or escaped backslashes) for the keystore path:

```properties
storeFile=C:/Users/<you>/.keystores/nightcore-upload.jks
storePassword=<YOUR_KEYSTORE_PASSWORD>
keyAlias=nightcore-upload
keyPassword=<YOUR_KEY_PASSWORD>
```

When `android/keystore.properties` is absent (or `ANDROID_KEYSTORE_PATH` is unset), Gradle still completes unsigned verification builds cleanly without failing configuration.

### B. GitHub Secrets (for CI/CD release bundles)

Encode the `.jks` file as a single-line Base64 string:

```powershell
# Windows PowerShell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\.keystores\nightcore-upload.jks")) | Set-Clipboard
```

```bash
# macOS / Linux
base64 -w 0 ~/.keystores/nightcore-upload.jks
```

Add the following secrets under **GitHub Repository → Settings → Secrets and variables → Actions**:

| Secret Name | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Single-line Base64 string of `nightcore-upload.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password (`storePassword`) |
| `ANDROID_KEY_ALIAS` | Key alias (e.g. `nightcore-upload`) |
| `ANDROID_KEY_PASSWORD` | Key password (`keyPassword`) |

`android/app/build.gradle` also supports these environment variables directly during builds:
- `ANDROID_KEYSTORE_PATH` (path to the decoded `.jks` file in CI)
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`
- `ANDROID_VERSION_CODE` (or `-PandroidVersionCode=<int>`)
- `ANDROID_VERSION_NAME` (or `-PandroidVersionName=<string>`)

---

## 3. Build a Signed Android App Bundle (`.aab`)

> **JDK & SDK Requirements:**
> - **Java:** Temurin JDK 21 (recommended for Gradle/AGP compatibility; avoid JDK 25 if your local Gradle version reports an unsupported major version).
> - **Android SDK:** `minSdkVersion 26` (Android 8.0+), `compileSdkVersion` / `targetSdkVersion` ≥ `36` (Android 16 — meets Google Play's August 2026 target API requirement).

### Using npm (macOS / Linux / Git Bash)

```bash
ANDROID_VERSION_CODE=1 ANDROID_VERSION_NAME=1.0.0 npm run android:bundle
```

### Using Windows PowerShell

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_VERSION_CODE = "1"
$env:ANDROID_VERSION_NAME = "1.0.0"

npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npx cap sync android
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Push-Location android
.\gradlew.bat bundleRelease
Pop-Location
```

The signed bundle is written to:

```text
android/app/build/outputs/bundle/release/app-release.aab
```

You can verify the signature with:

```bash
jarsigner -verify -verbose -certs android/app/build/outputs/bundle/release/app-release.aab
```

*(Optionally increment `ANDROID_VERSION_CODE` on every Play Console upload; Google Play rejects duplicate version codes.)*

---

## 4. Upload to Google Play Console

1. Open [Google Play Console](https://play.google.com/console) and click **Create app**.
   - **App name:** `NIGHTCORE STUDIO`
   - **Default language:** English (United States)
   - **App or game:** App
   - **Free or paid:** Free
2. Under **Setup → App signing**, keep **Play App Signing** enabled (Google manages the app signing key while your local `.jks` acts as the upload key).
3. Go to **Testing → Internal testing → Create new release**.
   - Confirm Play App Signing activation.
   - Upload `android/app/build/outputs/bundle/release/app-release.aab`.
   - Add concise release notes (e.g., `Initial Android release of NIGHTCORE STUDIO: 100% on-device Nightcore speed/pitch editor, 5-band EQ, reverb, live visualizer, and local WAV/MP3/MP4 export.`).
   - Add your tester email list and roll out to the **Internal Testing Track** first.
4. Install on a physical Android device via the Internal Testing opt-in link and verify:
   - Seamless dark launch (`#050811` splash/background, status bar, and navigation bar).
   - Importing an audio file via the Android system file picker (no storage permission prompt).
   - Playback, DSP sliders, EQ, reverb, and visualizer responsiveness.
   - Exporting WAV/MP3/MP4 and sharing via the native Android Share sheet (`FileProvider`).
   - No crashes or unexpected network/permission requests.
5. Once verified, promote the release to **Closed Testing** (if required for personal accounts) and then **Production**.

---

## 5. Play Console Policy, Data Safety & Store Listing

### App Contact & Privacy Policy
- **Privacy Policy URL:** `https://nightcore.weravens.com/privacy.html`
- **Contact Email:** `dev.weravens@gmail.com`
- **Website:** `https://nightcore.weravens.com`

### Data Safety Answers
NIGHTCORE STUDIO processes all audio, artwork, lyrics, presets, and exports 100% on-device with no accounts, no cloud uploads, no ads, and no analytics beacons in the Android app.

| Question | Answer |
| --- | --- |
| Does your app collect or share any of the required user data types? | **No** ("No data collected / No data shared") |
| Is all of the user data collected by your app encrypted in transit? | N/A (no user data collected) |
| Do you provide a way for users to request that their data is deleted? | N/A (users manage/delete all local data inside the app or by clearing app storage) |

### Additional App Content Declarations
- **Ads:** No, my app does not contain ads.
- **App access:** All functionality is available without special access or login.
- **Content rating:** Complete the IARC questionnaire (no violence, UGC, gambling, or location sharing).
- **Target audience:** General audience (do not select children-only unless designed for Play Families Policy).
- **Permissions declaration:** Zero dangerous runtime permissions requested (no `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `CAMERA`, `RECORD_AUDIO`, or `FOREGROUND_SERVICE`).

### Store Listing Graphics
Generated assets live in `store-assets/`:

| Asset | File Path | Dimensions |
| --- | --- | --- |
| App icon (Hi-res) | `store-assets/play-store-icon-512.png` | `512 × 512` PNG (32-bit, opaque) |
| Feature graphic | `store-assets/feature-graphic-1024x500.png` | `1024 × 500` PNG (opaque) |

You will also need at least **2 phone screenshots** (16:9 or 9:16, minimum 320 px, max 3840 px) captured directly from the running app on a physical device or emulator before submitting to Production.
