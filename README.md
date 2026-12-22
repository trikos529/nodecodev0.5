<div align="center">

# NodeCode Studio v0.6

**A browser-based node graph editor that compiles visual graphs into clean, structured source code.**

Static, zero-dependency web app · Offline-capable Android WebView wrapper

[![Latest Release](https://img.shields.io/github/v/release/trikos529/nodecodev0.5?label=release&color=2ea043)](https://github.com/trikos529/nodecodev0.5/releases/latest)
[![Android](https://img.shields.io/badge/Android-7.0%2B-3ddc84?logo=android&logoColor=white)](https://github.com/trikos529/nodecodev0.5/releases/latest)
[![Web](https://img.shields.io/badge/Web-HTML%20%2F%20CSS%20%2F%20JS-f7df1e?logo=javascript&logoColor=black)](#run-the-web-version)

</div>

---

## ✨ Features

| Feature | Description |
| --- | --- |
| **Node Maker** | Mark up real code with comment markers and preview the live node (and the exact JSON that will be stored) before saving. |
| **Collections** | Send nodes to an existing collection or create a new one, scoped to the open project's emit targets. |
| **Code → node sync** | Edit a generated file and change only parameter literals to update matching node fields; structural edits become a code override. |
| **Repo-mirrored storage** | Graph JSON lives under `nodecode_ir/` with the same folder tree as `src/`, one JSON per source file. |
| **Aliases** | Every node is searchable by aliases — e.g. `print`, `log`, and `echo` all find C++ `std::cout`. |
| **AI collections** | Describe a pack in plain words; use offline curation or any OpenAI-compatible endpoint to generate new templates. |
| **Android app** | A lightweight WebView wrapper that bundles the same web app and works fully offline. |

---

## 📥 Download the Android APK

Grab the latest debug-signed APK from the **[Releases page](https://github.com/trikos529/nodecodev0.5/releases/latest)**:

**[⬇️ Download NodeCodeStudio-v0.6.0.apk](https://github.com/trikos529/nodecodev0.5/releases/download/nodecodev0.6/NodeCodeStudio-v0.6.0.apk)**

- Android 7.0+ (min SDK 24, target SDK 34)
- Copy the APK to your phone and open it — allow installing unknown apps for your file manager.
- Or install over ADB:

```bash
adb install -r NodeCodeStudio-v0.6.0.apk
```

---

## 🚀 Run the web version

NodeCode is a static site. Serve the folder over HTTP so OPFS storage works.

| Platform | How to launch |
| --- | --- |
| **Linux** | `cd nodecodev0.6 && ./launch.sh` |
| **Windows** | Double-click `nodecodev0.6\launch.bat` (or run it from `cmd`) |

Both launchers start a local server on port `8000` and open your default
browser. Pass a custom port as the first argument:

```bash
./launch.sh 9000      # Linux
```

```bat
launch.bat 9000
```

The scripts automatically fall back between Python and Node.js if one is
unavailable.

### Headless server (Linux)

```bash
cd nodecodev0.6
bash serve.sh        # python3 -m http.server 8000
# open http://localhost:8000
```

> **Note:** Opening `nodecodev0.6/index.html` directly from `file://` also
> works — storage falls back to IndexedDB (or memory as a last resort), and
> Export still writes a real zip.

---

## 📁 Repository layout

```text
README.md                  Top-level documentation (this file)
nodecodev0.6/              Web app
├── index.html             Shell + script order
├── css/
│   └── app.css            Plasticity-style dark theme
├── js/
│   ├── library-seed.js    Seed collections (JS, C++, Python, Kotlin, Swift) + demo graph
│   ├── core.js            Utilities: slug, fnv1a64, diff, zip, toasts
│   ├── storage.js         OPFS / IndexedDB / memory store + repo-mirrored paths
│   ├── model.js           Template grammar, pins, collections, IR
│   ├── compile.js         Graph → code (one or two language targets)
│   ├── sync.js            Code → node parameter sync
│   ├── canvas.js          DOM/SVG graph canvas (pan, zoom, pinch, wires)
│   ├── ui.js              Tabs, sidebar, palette, code dock, menus/modals
│   ├── nodemaker.js       @node marker authoring + live preview + save
│   ├── ai.js              AI collection prompt, offline + remote generation
│   └── main.js            Controller: projects, graphs, save, undo, export
├── launch.sh              Linux launcher (server + browser)
├── launch.bat             Windows launcher (server + browser)
└── serve.sh               Headless server helper
nodecodev0.6-android/      Android WebView wrapper project
├── app/build.gradle       Bundles ../nodecodev0.6 as app assets
└── app/src/main/          MainActivity, manifest, and resources
```

> Keep `nodecodev0.6/` and `nodecodev0.6-android/` as siblings — `app/build.gradle`
> adds `../nodecodev0.6` as an assets source directory, so edits to the web app
> are picked up automatically on the next Android build.

---

## 🗂️ Storage layout

Everything lives in the browser's private file store (or IndexedDB) and exports
as a zip with the same structure:

```text
projects/<project>/
├── project.json                   { targets, graphs, selected, ... }
├── nodecode_ir/<graphBase>.json   Graph IR, one per source file
└── <graphBase>.<ext>              Generated code (mirrors the graph path)
library/<collection>.json          Snippet collections
```

A graph is named by its repository-relative path without extension, e.g.
`src/ui/panel`. Its IR is `nodecode_ir/src/ui/panel.json`, and a JavaScript
target emits `src/ui/panel.js` — the JSON folder tree mirrors the code tree 1:1.
Legacy extension-less names such as `main` are mapped under `src/`.

---

## 🧩 Node Maker

Switch to the **Node Maker** tab. Markers are ordinary comments in the selected
language:

| Marker | Meaning |
| --- | --- |
| `@node <id> \| <Label>` … `@end` | Wraps the template code |
| `@alias print log echo` | Searchable alternative names |
| `@category Output` | Node colour/category |
| `@kind statement \| expression` | Flow node vs value node |
| `@output number` | Output type for expression nodes |
| `@field text \| text \| string \| "Hi" \| text \| opt1,opt2` | Slot label, type, default, UI, select options |
| `@scope function` | Marks a callable block |
| `@notes ...` | Notes shown in search/tooltips |
| `@{body}` on its own line | Statement connector slot |

Inside a template:

- `${name}` — value slot (pin + inline editor)
- `${name?}` — optional value slot
- `@{body}` — body slot

The **Mark node**, **Mark field**, and **Mark body** toolbar buttons insert
these markers around the editor selection.

The right pane previews the live node and its JSON. Choose a collection from the
dropdown and press **Add to collection** (adds or replaces the node by ID), or
type a new name and press **Create collection**. When the open project has room
for another emit target (max two), the saved collection is attached to it.

Nodes marked `@scope function` appear under **Functions in this graph** in the
sidebar. Pressing one adds a `call` node (from the same or a target language
pack) with its `callee` pre-filled to the function name, next to the definition.

---

## ✏️ Editing generated code

Open the code dock with the `</>` button. Press the pencil (or edit the
textarea), change a literal inside a value slot, then press **Apply**
(`Ctrl+Enter`): the matching node field updates and the file is regenerated.

If the edit changes structure instead, you can keep it as a code override or
discard it. A file changed outside the app shows a diff banner with
**Rebuild from graph** and **Keep edited code**.

---

## 🤖 AI collections

Go to **Sidebar → Make collection with AI…** (or use the Node Maker toolbar).
Without an endpoint, the dialog builds a collection from installed packs that
match your description. Expand **AI endpoint settings** to use any
OpenAI-compatible `/chat/completions` API from the browser — or use
**Copy prompt** to paste it into a chat. Generated JSON can be edited before
saving.

---

## 🛠️ Build the Android APK yourself

**Requirements:** JDK 17 and either Android Studio (Ladybug or newer) or
Gradle 8.7+ with Android SDK Platform 35.

The Gradle wrapper JAR is not included in this tree. Generate it once, then
build:

```bash
cd nodecodev0.6-android
gradle wrapper --gradle-version 8.7
./gradlew assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
```

If you already have Gradle 8.7+, you can simply run `gradle assembleDebug`.
Alternatively, open `nodecodev0.6-android` in Android Studio and choose
**Build → Build App Bundle(s) / APK(s) → Build APK(s)**.

Install on a connected device:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

### App details

| | |
| --- | --- |
| Package | `com.nodecode.studio` |
| Version | `0.6.0` (versionCode 1) |
| Min SDK | 24 (Android 7.0) |
| Target SDK | 34 |
| Compile SDK | 35 |
| Dependencies | None — uses only the platform `WebView` |

The wrapper serves bundled assets from
`https://appassets.androidplatform.net/assets/index.html` so OPFS/IndexedDB work
normally, exposes `window.NodeCodeAndroid.saveBlob(...)` to save exports to
`Downloads/NodeCode/`, supports file-picker imports, and opens external links in
the system browser.

---

## 📝 Notes

- This tree is a standalone v0.6 rebuild; the old v0.5 test suite and
  `example-project/` were not carried over.
- Export writes `<project>.zip` containing `projects/<id>/...` plus `library/`.
- Prebuilt APKs are distributed on the
  [Releases page](https://github.com/trikos529/nodecodev0.5/releases/latest)
  instead of being committed to the repository.
