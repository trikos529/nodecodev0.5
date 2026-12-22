# NodeCode Studio v0.6 — Android WebView wrapper

A tiny native Android shell that opens the sibling `../nodecodev0.6` web app in
a full-screen `WebView`. The web files are bundled as assets at build time, so
the APK works offline and uses the same code as the browser version.

## What the wrapper does

- Serves the bundled app from `https://appassets.androidplatform.net/assets/index.html`
  via `shouldInterceptRequest`, giving the page a secure `https` origin so OPFS
  (and IndexedDB as fallback) work normally.
- Adds a `window.NodeCodeAndroid.saveBlob(name, mime, base64)` bridge used by
  `core.js` to save project exports and code downloads to
  `Downloads/NodeCode/` on Android 10+ (or the app's external Downloads folder
  on older versions).
- Supports `<input type="file">` through Android's document picker (collection
  import).
- Sends external links to the system browser; Back navigates WebView history
  before exiting.
- Declares the `INTERNET` permission for optional AI endpoint calls.

## Build the APK

Requirements: JDK 17 and either Android Studio (Ladybug or newer) or a local
Gradle 8.7+ with Android SDK Platform 35 installed.

> Keep `nodecodev0.6-android/` next to `nodecodev0.6/` — `app/build.gradle` adds
> `../nodecodev0.6` as an assets source directory, so edits to the web app are
> picked up automatically on the next build.

A prebuilt, debug-signed APK is included at
`NodeCodeStudio-v0.6.0.apk` in this folder. You can copy it to a phone and
install it directly (allow installing unknown apps for your file manager).

### Android Studio

1. Open the `nodecodev0.6-android` folder.
2. Let Gradle sync (it will download Android Gradle Plugin 8.6.1 and Gradle 8.7).
3. Choose **Build → Build App Bundle(s) / APK(s) → Build APK(s)**.
4. The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`.

### Command line

The Gradle wrapper JAR is not included in this source drop (binary files cannot
be generated in this environment). Generate it once, then build:

```bash
cd nodecodev0.6-android
gradle wrapper --gradle-version 8.7
./gradlew assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
```

If you already have Gradle 8.7+ installed you can also just run
`gradle assembleDebug`.

Install on a connected device:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Or copy the APK to the phone and open it (allow installing unknown apps for
your file manager).

## App details

- Package: `com.nodecode.studio`
- Version: `0.6.0` (versionCode 1)
- Min SDK: 24 (Android 7.0)
- Target SDK: 34
- Compile SDK: 35
- No third-party Android dependencies (uses only the platform `WebView`).
