# NodeCode Studio

A Blender/Unreal-flavoured, **language-agnostic node editor for structured code**. You
write snippet collections once — VS Code snippet style — and every `${field}` becomes a
tab stop on a node while every `@{body}` becomes a statement connector drawn in the
indented region. The editor expands your templates into readable source and keeps a JSON
graph IR beside it.

There is no built-in transpiler, parser or language server. The "compiler" only:

1. finds statement chains by walking white **exec** pins,
2. recurses into **body** slots and adds indentation,
3. substitutes value fields from inline editors or coloured **value** wires.

That means the same graph model works for JavaScript, Python, Kotlin, Swift, C#, GDScript,
Lua, SQL or anything else you can describe with indentation and templates. A project can
target **two language collections at once**, so one graph emits e.g. `src/main.kt` and
`src/main.swift` from the same nodes.

---

## Quick start

The app is plain HTML/CSS/JS with **no build step and no dependencies**.

```bash
cd nodecode-studio
bash serve.sh          # http://127.0.0.1:8000/
```

Opening `index.html` from `file://` also works, but browsers restrict storage there, so
the app falls back to IndexedDB (or memory). Serving over HTTP gives you OPFS, the
primary storage adapter.

On Android (Termux/OpenCode shell) the same command works; open the printed URL in
Chrome. Use the app's **Export** button to get a real `.zip` you can move anywhere.

### First five minutes

1. **New project** → name it. No language dialog: pick target **Languages** in the
   sidebar and the project inherits extension, indent, comment prefix and empty-body text
   from those collections. Choose up to two targets.
2. Open a collection in **Collections** and click a node to add it at the last canvas
   mouse position. The checkbox beside a row enables/disables it in quick-add.
3. Double-click empty canvas → type a snippet name → **Enter** to add a node.
4. Drag from a white triangle (**exec out**) to another node's left notch (**exec in**).
   While dragging, start typing: the wire becomes an *add & connect* search filtered to
   compatible nodes.
5. Drag from a coloured circle (**value**) to a matching input pin, or just type in the
   inline editor inside the code.
6. Connections into a `@{body}` slot nest the chain inside the braces / colon block.
   A **Function** node's body compiles in its own scope and the function also shows up as
   a callable entry in the sidebar.
7. Graph edits autosave (700 ms debounce). The code dock updates with a hash badge and a
   language switcher when two targets are set.
8. **Export** downloads `project.json`, `nodecode_ir/*.json`, one `src/*.<ext>` file per
   target and the `library/` collections as one zip.

Handy keys: `Ctrl/Cmd+S` save · `Ctrl/Cmd+Z` undo · `Ctrl/Cmd+Shift+Z` redo ·
`Ctrl/Cmd+D` duplicate · `Ctrl/Cmd+C/V` copy/paste · `Delete` remove · `F` frame ·
`Space`+drag pan · wheel/pinch zoom.

---

## Project layout

A project lives in browser storage (or in an exported zip) with this shape:

```
projects/<slug>/
  project.json            settings, graph list, target languages, enabled snippets
  nodecode_ir/<graph>.json   graph IR: nodes, edges, viewport, output hashes
  src/<graph>.<ext>          generated (or adopted) source, one per target
library/<collection>.json     snippet collections, one file per collection
```

`project.json`:

```json
{
  "format": "nodecode-project/1",
  "id": "my-project",
  "name": "My Project",
  "language": "kotlin",
  "languageLabel": "Kotlin",
  "extension": "kt",
  "indent": "4",
  "comment": "//",
  "emptyBody": "",
  "targets": ["kotlin-core", "swift-core"],
  "graphs": ["main"],
  "activeGraph": "main",
  "selected": { "kotlin-core": ["if", "log"] }
}
```

`targets` holds collection ids in output order (primary first, at most two). The scalar
language/extension/indent/comment/emptyBody fields mirror the primary target so old
projects keep working.

`nodecode_ir/<graph>.json`:

```json
{
  "format": "nodecode-ir/1",
  "graph": "main",
  "language": "kotlin",
  "targets": ["kotlin-core", "swift-core"],
  "nodes": [{ "id": "n_ab12", "snippet": "kotlin-core/if", "x": 40, "y": 60,
              "values": { "condition": "ready" }, "label": "" }],
  "edges": [{ "id": "e_cd34",
              "from": { "node": "n_ab12", "pin": "body:body" },
              "to":   { "node": "n_ef56", "pin": "exec" } }],
  "view": { "x": 90, "y": 80, "zoom": 1 },
  "output": {
    "path": "src/main.kt",
    "hash": "fnv1a64:...",
    "generatedAt": "...",
    "targets": [
      { "collection": "kotlin-core", "path": "src/main.kt", "hash": "fnv1a64:..." },
      { "collection": "swift-core", "path": "src/main.swift", "hash": "fnv1a64:..." }
    ]
  },
  "codeOverride": false
}
```

Pin keys are stable: `exec`, `out`, `value:<field>`, `body:<slot>`. Body slots are
outputs even though they render on the inner side of the block.

---

## Snippet collections

One JSON file per collection, `format: "nodecode-collection/1"`. See
[`library/js-core.json`](library/js-core.json) for the reference file,
[`library/kotlin-core.json`](library/kotlin-core.json) and
[`library/swift-core.json`](library/swift-core.json) for a matched language pair, and
[`examples/python-core.json`](examples/python-core.json) for a second language.

```json
{
  "format": "nodecode-collection/1",
  "id": "python-core",
  "name": "Python Core",
  "language": "python",
  "languageLabel": "Python",
  "extension": "py",
  "indent": "4",
  "comment": "#",
  "emptyBody": "pass",
  "color": "#3f7fbf",
  "categories": { "Flow": "#3f7fbf", "Output": "#c07a3f" },
  "nodes": [
    {
      "id": "if",
      "label": "If",
      "category": "Flow",
      "kind": "statement",
      "template": "if ${condition}:\n@{body}",
      "fields": {
        "condition": { "label": "condition", "ui": "text", "type": "boolean", "default": "True" }
      },
      "notes": "The colon lives in the template."
    },
    {
      "id": "number",
      "label": "Number",
      "category": "Values",
      "kind": "expression",
      "outputType": "number",
      "template": "${value}",
      "fields": { "value": { "ui": "number", "type": "number", "default": "0" } }
    }
  ]
}
```

### Language metadata

| Key | Meaning |
| --- | --- |
| `language` | Machine id used to match counterparts and pick a default label. |
| `languageLabel` | Display name in the Languages list and dock switcher. |
| `extension` | Output extension (`js`, `py`, `kt`, `swift`…). |
| `indent` | `2`, `4` or `tab`; used for every emitted level. |
| `comment` | Line comment prefix for the generated-file header. |
| `emptyBody` | Text emitted for an empty `@{body}` (`pass` for Python). |

Presets for common languages fill these fields automatically when omitted.

### Template grammar

| Syntax | Meaning |
| --- | --- |
| `${name}` | Value slot: data input pin + inline editor. |
| `${name?}` | Optional value slot: when empty the slot and one preceding space disappear (`return ${value?}` → `return`). |
| `@{name}` | Body slot: an exec output inside the indented region. **Must be alone on its line.** |
| `\${`, `\@{` | Escaped literal text. |

Templates may span lines; the compiler strips the template's own leading whitespace and
re-indents each level with the project's `indent` setting. Expression templates must
render on one line (multiple template lines are joined with spaces).

### Node fields

| Key | Values |
| --- | --- |
| `kind` | `statement` or `expression` |
| `outputType` | for expressions: `any`, `number`, `string`, `boolean`, `list`, `object` |
| `scope` | `"function"` marks a block whose body compiles in its own scope and which is offered as a callable entry |
| `noExecIn` / `noExecOut` | hide the exec pin (chains start/end here) |
| `fields.<name>.ui` | `text`, `number`, `select`, `checkbox`, `textarea` |
| `fields.<name>.type` | drives pin colour and link compatibility |
| `fields.<name>.options` | choices for `ui: "select"` |
| `fields.<name>.default` | initial literal shown in the inline editor |

Rules the validator enforces: every node needs an `id` and non-empty `template`; body
slots must be alone on a line; at most one body slot per line. Errors are reported but a
collection with at least one usable node still loads, so a typo never bricks the app.

### Functions and scopes

Any statement node with `@{body}` already owns an indented scope. A node marked
`"scope": "function"` goes one step further: its body is compiled as a nested scope, it
renders a **scope** badge, and every instance in the current graph appears under
**Functions in this graph** in the sidebar. Clicking one drops a matching `call` node at
the last canvas position, pre-filled with the function's name.

### Importing

**Collections → Import collection…** (or the start screen button) accepts a `.json` file.
Re-importing the same `id` asks before replacing `library/<id>.json`. Use the checkbox in
the Collections list to enable or disable individual snippets for quick-add — this is
project-specific.

---

## Language targets and dual output

The **Languages** section lists every loaded collection that declares a language. Click a
row to toggle it as a target (primary first, second badge). At most two targets are
allowed; the order is the order in which you picked them.

For each graph the compiler runs once per target:

1. Every node is looked up by its **stable node id** in the target collection
   (`js-core/if` ↔ `kotlin-core/if` ↔ `swift-core/if`).
2. A counterpart must exist and expose the same pin/body shape. A missing or
   shape-mismatched counterpart is shown on the node (amber **Missing translation** strip)
   and reported in the dock.
3. A target with errors is **not written**; its previous file stays untouched. The other
   language still compiles normally.
4. Output files are `src/<graph>.<extension>`; if both targets share an extension the
   second becomes `src/<graph>.<language>.<extension>`. When targets change, obsolete
   generated files for that graph are removed.

The dock gets a language selector when there are two outputs. `showDiff`, **Keep edited
code** and hashes are tracked per target inside `graph.output.targets`.

---

## Dual source: graph IR + code

Every graph owns one generated code file per target. The IR stores the FNV-1a 64 hash of
each output that was written. On save:

* **Graph changed, file untouched** → code is regenerated, hash updated.
* **File changed outside the editor** (you edited `src/main.js` by hand) → the app marks
  that output **stale**, shows a banner, and offers:
  * **Rebuild from graph** — overwrite the file with template output.
  * **Keep edited code** — set `codeOverride: true` and stop overwriting until you
    regenerate.
  * **Diff** — line diff between file and graph output.
* **Compile errors** (including a missing counterpart) → the IR still saves, but that
  target's `src/` file is never overwritten.

No magic comment markers are embedded in your source; hashes live in the IR.

---

## Storage

| Adapter | When | Notes |
| --- | --- | --- |
| OPFS | Served over `http(s)://` | Preferred; real files under the origin. |
| IndexedDB | `file://`, OPFS unavailable | Same project layout, stored as blobs. |
| Memory | private mode / blocked storage | Works for the session only; export before closing. |

The start screen and status bar tell you which adapter is active. **Export** builds a
zip in the browser (no server) and uses the share sheet on Android when available.

---

## What ships in this folder

```
index.html              app shell
css/app.css             Blender-dark theme, responsive drawers
js/core.js              utils, FNV-1a hash, LCS line diff, zip writer, toasts
js/storage.js           OPFS → IndexedDB → memory FileStore + project/library CRUD
js/model.js             template parser, collection validation, pins, links, IR
js/compile.js           exec-chain + body-slot compiler
js/canvas.js            node DOM, pins, wires, pan/zoom, marquee, linking
js/ui.js                sidebar, palette, menus, dialogs, code dock, diff view
js/main.js              app controller: lifecycle, autosave, undo, import/export
js/demo-library.js      generated demo collection + graph (do not edit)
library/js-core.json    JavaScript reference collection (29 nodes)
library/kotlin-core.json  Kotlin pack, node ids matched to Swift (27 nodes)
library/swift-core.json   Swift pack, same ids and shapes (26 nodes)
examples/python-core.json  optional Python collection to import
example-project/        a checked-in project.json + IR + generated src
tests/                  build, collection, smoke and interaction harnesses
serve.sh                one-line static server for OPFS
```

`example-project/` is regenerated by `node tests/build.js` and shows exactly what an
export looks like on disk.

---

## Tests

```bash
node tests/build.js        # regenerate demo + example project, assert JS compile
node tests/collections.js  # validate collections, Kotlin↔Swift and function scopes
bash serve.sh 8123 &       # the browser tests need an HTTP origin

node tests/smoke.js        # headless Chrome: model, storage, hashes, dual files, zip, mobile
node tests/interact.js     # real mouse/keyboard: quick-add, wire type-to-search, sidebar adds
```

Both browser tests print screenshots to `$TMPDIR` (override with `NC_SHOTS`) and exit
non-zero on failure. `tests/cdp.js` is a small DevTools-protocol driver for ad-hoc checks
(`NC_EVAL='...' node tests/cdp.js URL`).

---

## Known limits

* No in-app execution or language parsing — generated code is for you to run.
* Each exec output accepts one link; a body slot with several links emits the first (and
  warns).
* A node's field text is literal code when its value pin is empty. Wires always win.
* Dual output translates by matching **node ids**; a node with no same-id counterpart is
  reported and that language is skipped, not machine-translated.
* File watching does not exist; staleness is detected when the project/graph is opened or
  saved, by comparing hashes.
* Undo history is per graph and lives in memory (not persisted).
* There is no include/import node that edits other files.

---

## License / provenance

Built from scratch for this workspace. No external libraries, CDNs or fonts are loaded.
