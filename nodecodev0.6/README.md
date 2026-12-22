# NodeCode Studio v0.6

A browser-based node graph editor that compiles graphs into structured source
code. This is the v0.6 line of [trikos529/nodecodev0.5](https://github.com/trikos529/nodecodev0.5),
rebuilt as a static zero-dependency web app with a Plasticity-inspired dark
interface and three new capabilities:

- **Node Maker** — mark up real code with comment markers and watch a live node
  preview (and the exact JSON that will be stored) before saving.
- **Collections** — send the node to an existing collection or create a new one,
  scoped to the open project's emit targets.
- **Code → node sync** — editing a generated file and changing only parameter
  literals updates the matching node fields (structure edits are offered as a
  code override instead).
- **Repository-mirrored graph storage** — graph JSON lives under
  `nodecode_ir/` with the same folder tree as `src/`, one JSON per source file.
- **Aliases** — every node has searchable aliases (e.g. `print`, `log`, `echo`
  all find C++ `std::cout`).
- **AI collections** — describe a pack in plain words; offline mode curates
  from installed packs, or configure an OpenAI-compatible endpoint to generate
  brand-new templates.

## Run

It is a static site. Serve the folder over HTTP for OPFS storage:

```bash
cd nodecodev0.6
./launch.sh          # Linux: starts the server and opens the default browser
# or: bash serve.sh  # headless server only, runs python3 -m http.server 8000
# open http://localhost:8000
```

On Windows, double-click `launch.bat` (or run it from `cmd`) to start the
server on port 8000 and open the browser. Both launch scripts accept an
optional port argument, e.g. `./launch.sh 9000` or `launch.bat 9000`, and fall
back between Python and Node.js if one is unavailable.

Opening `index.html` from `file://` also works: storage falls back to
IndexedDB (or memory as a last resort), and Export still writes a real zip.

## Layout

```
index.html          shell + script order
css/app.css         Plasticity-style theme
js/library-seed.js  seed collections (JS, C++, Python, Kotlin, Swift) + demo graph
js/core.js          utilities: slug, fnv1a64, diff, zip, toasts
js/storage.js       OPFS / IndexedDB / memory store + repo-mirrored paths
js/model.js         template grammar, pins, collections, IR
js/compile.js       graph -> code (one or two language targets)
js/sync.js          code -> node parameter sync
js/canvas.js        DOM/SVG graph canvas (pan, zoom, pinch, wires)
js/ui.js            top tabs, sidebar, palette, code dock, menus/modals
js/nodemaker.js     @node marker authoring + live preview + save
js/ai.js            AI collection prompt, offline + remote generation
js/main.js          controller: projects, graphs, save, undo, export
```

## Storage layout

Everything lives in the browser's private file store (or IndexedDB) and is
exported as a zip with the same shape:

```
projects/<project>/
  project.json                   { targets, graphs, selected, ... }
  nodecode_ir/<graphBase>.json   graph IR, one per source file
  <graphBase>.<ext>              generated code (same tree as the graph path)
library/<collection>.json        snippet collections
```

A graph is named by its repository-relative path without extension, e.g.
`src/ui/panel`. Its IR is `nodecode_ir/src/ui/panel.json` and a JavaScript
target emits `src/ui/panel.js` — the JSON folder tree mirrors the code tree 1:1.
Legacy extension-less names such as `main` are mapped under `src/`.

## Node Maker

Switch to the **Node Maker** tab. Markers are ordinary comments in the
selected language:

| Marker | Meaning |
| --- | --- |
| `@node <id> \| <Label>` … `@end` | wraps the template code |
| `@alias print log echo` | searchable alternative names |
| `@category Output` | node colour/category |
| `@kind statement \| expression` | flow node vs value node |
| `@output number` | output type for expression nodes |
| `@field text \| text \| string \| "Hi" \| text \| opt1,opt2` | slot label, type, default, UI, select options |
| `@scope function` | marks a callable block |
| `@notes ...` | notes shown in search/tooltips |
| `@{body}` on its own line | statement connector slot |

Inside the template, `${name}` is a value slot (pin + inline editor),
`${name?}` is optional, and `@{body}` is a body slot. The **Mark node**,
**Mark field** and **Mark body** buttons in the toolbar insert these markers
around the editor selection.

The right pane previews the live node and its JSON. Choose a collection in the
dropdown and press **Add to collection** (adds or replaces the node by id), or
type a new name and press **Create collection**. When the open project has room
for another emit target (max two), the saved collection is attached to it.

Nodes marked `@scope function` are listed under **Functions in this graph** in
the sidebar; pressing one adds a `call` node (from the same or a target language
pack) with its `callee` pre-filled to the function name, next to the
definition.

## Editing generated code

Open the code dock with the `</>` button. Press the pencil (or edit the
textarea) and change a literal inside a value slot, then **Apply**
(Ctrl+Enter): the matching node field is updated and the file regenerated.
If the edit changes structure instead, you can keep it as a code override or
discard it. A file changed outside the app shows a diff banner with *Rebuild
from graph* and *Keep edited code*.

## AI collections

Sidebar → **Make collection with AI…** (or the Node Maker toolbar). Without an
endpoint the dialog builds a collection from the installed packs matching your
description. Expand **AI endpoint settings** to use any OpenAI-compatible
`/chat/completions` API from the browser — the prompt is also available via
**Copy prompt** for pasting into a chat. Generated JSON can be edited before
saving.

## Android APK wrapper

`nodecodev0.6-android/` is a ready-to-build Android WebView project that bundles
this web app. It cannot be compiled into a signed APK in the authoring
environment (no Android SDK), but opens directly in Android Studio or builds
with Gradle 8.7+ — see `nodecodev0.6-android/README.md`. Keep the two folders as
siblings so the Gradle assets source path resolves.

## Notes

- This tree is a standalone v0.6 rebuild; the old v0.5 test suite and
  `example-project/` were not carried over.
- Export writes `<project>.zip` with `projects/<id>/...` plus `library/`.
