#!/usr/bin/env node
/* NodeCode Studio — end-to-end smoke test.
   Requires a static server:  python3 -m http.server 8123 --bind 127.0.0.1
   Run:  node tests/smoke.js [baseUrl] */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { withPage } = require('./harness');

const BASE = (process.argv[2] || process.env.NC_BASE || 'http://127.0.0.1:8123').replace(/\/$/, '');
const SHOT_DIR = process.env.NC_SHOTS || path.join(os.tmpdir(), 'nc-shots');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(mark + '  ' + name + (ok || detail === undefined ? '' : '\n      ' + JSON.stringify(detail)));
}
const near = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  try { fs.mkdirSync(SHOT_DIR, { recursive: true }); } catch (e) { /* ignore */ }

  /* ---------------- main app flow (http, OPFS) ---------------- */
  const first = await withPage({
    url: BASE + '/?demo=smoke',
    waitExpr: 'NC.app && NC.app.ready && document.querySelectorAll(".node").length > 0',
    console: (type, text) => { if (type !== 'log') console.log('  browser[' + type + ']', text.slice(0, 400)); }
  }, async ({ ev, page, shot }) => {
    const boot = await page();
    check('boots without a page error', boot.bootError == null, boot.bootError);
    check('demo project opens', boot.project === 'Demo · Hello World', boot.project);
    check('demo graph has 10 nodes / 9 links', boot.nodes === 10 && boot.edges === 9, [boot.nodes, boot.edges]);
    check('all nodes rendered in the DOM', boot.domNodes === 10, boot.domNodes);
    check('palette lists the 29 enabled snippets', boot.palette === 29, boot.palette);
    check('demo compiles without errors', Array.isArray(boot.errors) && boot.errors.length === 0, boot.errors);
    check('generated source is not stale', boot.stale === false, boot.stale);
    check('demo output contains the if body and the loop', boot.codeText && boot.codeText.includes('console.log("count is big");') && boot.codeText.includes('for (let i = 0; i < 3; i++) {'));

    await shot(path.join(SHOT_DIR, 'desktop.png'));

    const templates = JSON.stringify({
      ifBlock: 'if (${condition}) {\n@{body}\n}',
      stray: 'x = ${a} @{body}',
      optional: 'print(${value?})',
      escaped: 'literal \\${nope}'
    });

    const r = await ev(`(async () => {
      const M = NC.model, U = NC.util, app = NC.app;
      const T = ${templates};
      const out = {};

      /* --- template grammar --- */
      const t1 = M.parseTemplate(T.ifBlock);
      out.tpl = { values: t1.valueNames, bodies: t1.bodyNames, errors: t1.errors.slice() };
      const t2 = M.parseTemplate(T.stray);
      out.tplStray = t2.errors.slice();
      const t3 = M.parseTemplate(T.optional);
      out.tplOptional = !!(t3.lines[0][1] && t3.lines[0][1].optional);
      const t4 = M.parseTemplate(T.escaped);
      out.tplEscape = (t4.valueNames.length === 0) && String(t4.lines[0][0].text).includes('$' + '{nope}');

      /* --- IR round trip on the demo graph --- */
      const ir1 = M.serializeGraph(app.graph, app.project);
      const ir2 = M.serializeGraph(M.hydrateGraph(JSON.parse(JSON.stringify(ir1)), 'main'), app.project);
      out.roundtrip = JSON.stringify(ir1.nodes) === JSON.stringify(ir2.nodes)
        && JSON.stringify(ir1.edges) === JSON.stringify(ir2.edges);

      /* --- fresh scratch project --- */
      await app.createProject({
        name: 'Smoke Scratch', language: 'javascript', extension: 'js',
        indent: '2', comment: '//', emptyBody: '', demo: false
      });
      out.created = { id: app.project.id, graphs: app.project.graphs.slice(), nodes: app.graph.nodes.length };

      const nLet = app.addNode('js-core/let', 40, 40);
      M.setFieldValue(nLet, 'name', 'x');
      M.setFieldValue(nLet, 'value', '"hi"');
      const nLog = app.addNode('js-core/log', 300, 40);
      M.setFieldValue(nLog, 'value', 'x');
      const nRet = app.addNode('js-core/return', 560, 40);

      const ex = (node, dir) => ({ node: node.id, pin: 'exec', dir, kind: 'exec', type: 'exec' });
      out.linkLet = app.connect(ex(nLet, 'out'), ex(nLog, 'in'));
      out.linkLog = app.connect(ex(nLog, 'out'), ex(nRet, 'in'));
      out.rejectSelf = !app.connect(ex(nRet, 'out'), ex(nRet, 'in'));
      await app.saveNow();
      out.scratchCode = app.codeInfo.expected;
      out.scratchErrors = app.codeInfo.errors.slice();

      /* --- undo / redo --- */
      const before = app.graph.nodes.length;
      app.addNodeFromPalette('js-core/while');
      const afterAdd = app.graph.nodes.length;
      app.undo();
      const afterUndo = app.graph.nodes.length;
      app.redo();
      const afterRedo = app.graph.nodes.length;
      const extra = app.graph.nodes.find(n => n.snippet === 'js-core/while');
      app.selection = new Set(extra ? [extra.id] : []);
      app.deleteSelection();
      const afterDelete = app.graph.nodes.length;
      out.undoRedo = { before, afterAdd, afterUndo, afterRedo, afterDelete };

      /* --- persistence + IR hash --- */
      await app.saveNow({ force: true });
      const ir = await NC.store.loadGraph(app.project.id, 'main');
      const src = await NC.store.readSrc(app.project, 'main');
      out.persist = {
        irHash: ir && ir.output && ir.output.hash,
        srcHash: 'fnv1a64:' + U.fnv1a64(src),
        src: src,
        format: ir && ir.format
      };

      /* --- external edit detection + adoption + rebuild --- */
      await NC.store.writeSrc(app.project, 'main', '// hand edit\\nconsole.log("kept");\\n');
      await app.saveNow();
      out.stale = { stale: app.codeInfo.stale, display: app.codeInfo.displayText, expected: app.codeInfo.expected };
      await app.adoptCode();
      out.adopted = { override: !!app.graph.codeOverride, stale: app.codeInfo.stale, src: await NC.store.readSrc(app.project, 'main') };
      await app.rebuildCode();
      out.rebuilt = {
        override: !!app.graph.codeOverride,
        stale: app.codeInfo.stale,
        src: await NC.store.readSrc(app.project, 'main'),
        expected: app.codeInfo.expected
      };

      /* --- zip export --- */
      const entries = await NC.store.exportEntries(app.project);
      const blob = U.zipStore(entries);
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      out.zip = {
        entries: entries.length,
        size: bytes.length,
        sig: String.fromCharCode(bytes[0], bytes[1]),
        names: entries.map(e => e.path)
      };

      /* --- graph files: create, rename, switch, clean up --- */
      const pid = app.project.id;
      await app.createGraph('extra');
      out.graphs = {
        afterCreate: app.project.graphs.slice(),
        ir: !!(await NC.store.loadGraph(pid, 'extra')),
        src: await NC.fs.exists(NC.store.P.srcFile(app.project, 'extra'))
      };
      await app.renameGraph('extra', 'renamed');
      out.graphs.oldIrGone = !(await NC.fs.exists(NC.store.P.irFile(pid, 'extra')));
      out.graphs.newIr = !!(await NC.store.loadGraph(pid, 'renamed'));
      out.graphs.newSrc = await NC.fs.exists(NC.store.P.srcFile(app.project, 'renamed'));
      out.graphs.afterRename = app.project.graphs.slice();
      await app.setGraph('main');
      out.graphs.active = app.graph.name;
      await NC.fs.remove(NC.store.P.irFile(pid, 'renamed'));
      await NC.fs.remove(NC.store.P.srcFile(app.project, 'renamed'));
      app.project.graphs = app.project.graphs.filter(g => g !== 'renamed');
      await NC.store.saveProject(app.project);
      out.graphs.final = app.project.graphs.slice();

      /* --- snippet toggling updates the palette --- */
      app.toggleSnippet('js-core', 'while');
      out.paletteAfterToggle = document.querySelectorAll('.palette-item:not(.off)').length;
      app.toggleSnippet('js-core', 'while');
      out.paletteRestored = document.querySelectorAll('.palette-item:not(.off)').length;

      /* --- canvas exposes wire geometry --- */
      let expectPins = 0, gotPins = 0;
      app.graph.nodes.forEach(n => {
        const hit = M.resolveRef(app.lib, n.snippet);
        if (!hit) return;
        const hasOut = M.pinsFor(hit.def).some(p => p.dir === 'out' && p.key === 'exec');
        if (!hasOut) return;
        expectPins++;
        if (NC.canvas.pinGraphPos(n.id, 'exec', 'out')) gotPins++;
      });
      out.pins = { expectPins, gotPins };

      /* --- cleanup --- */
      await NC.store.deleteProject(app.project.id);
      app.project = null;
      app.graph = null;
      NC.ui.refresh();
      out.projectsLeft = (await NC.store.listProjects()).map(p => p.id);

      /* --- a second language end to end: import Python, compile, clean up --- */
      const pyText = await (await fetch('examples/python-core.json')).text();
      await app.importCollection(pyText, 'python-core.json');
      out.pyImported = !!(app.lib.collections['python-core']);
      await app.createProject({
        name: 'Py Smoke', language: 'python', extension: 'py',
        indent: '4', comment: '#', emptyBody: 'pass', demo: false
      });
      const pa = app.addNode('python-core/assignment', 40, 40);
      M.setFieldValue(pa, 'target', 'total');
      M.setFieldValue(pa, 'value', '0');
      const pp = app.addNode('python-core/print', 320, 40);
      M.setFieldValue(pp, 'value', '"hi"');
      app.connect(ex(pa, 'out'), ex(pp, 'in'));
      await app.saveNow();
      out.pyCode = app.codeInfo.expected;
      out.pyPath = app.codeInfo.path;
      out.pyErrors = app.codeInfo.errors.slice();
      await NC.store.deleteProject(app.project.id);
      await NC.store.deleteCollection('python-core');
      await app.loadLibrary();
      out.pyCleaned = !app.lib.collections['python-core'];

      /* --- dual-language: name-only project, then Kotlin + Swift ---- */
      out.languagesShipped = ['kotlin-core', 'swift-core'].every(id => !!app.lib.collections[id]);
      await app.createProject({ name: 'Dual Smoke' });
      const createdDual = app.project;
      out.dualStart = {
        targets: createdDual.targets.slice(),
        language: createdDual.language,
        extension: createdDual.extension,
        graphs: createdDual.graphs.slice()
      };
      await app.setTargets(['kotlin-core', 'swift-core']);
      out.dualTargets = app.project.targets.slice();
      const kLet = app.addNode('kotlin-core/let', 80, 80);
      M.setFieldValue(kLet, 'name', 'total');
      M.setFieldValue(kLet, 'value', '1');
      const kLog = app.addNode('kotlin-core/log', 360, 80);
      M.setFieldValue(kLog, 'value', 'total');
      const kFn = app.addNode('kotlin-core/function', 80, 240);
      M.setFieldValue(kFn, 'name', 'greet');
      M.setFieldValue(kFn, 'params', 'name');
      const kFnLog = app.addNode('kotlin-core/log', 360, 360);
      M.setFieldValue(kFnLog, 'value', '"hi"');
      NC.ui.renderLibrary();
      const callableBefore = app.graph.nodes.length;
      out.functionUi = {
        entries: app.functionEntries().map(e => e.name),
        listed: [...document.querySelectorAll('.fn-call')].some(b => /greet/.test(b.textContent))
      };
      app.addCallNode(kFn.id);
      const callNode = app.graph.nodes.find(n => n.snippet === 'kotlin-core/call');
      out.functionUi.added = app.graph.nodes.length === callableBefore + 1 && !!callNode;
      out.functionUi.callee = callNode ? M.fieldValue(callNode, app.lib.byRef['kotlin-core/call'].def, 'callee') : null;
      out.functionUi.scopeTag = !!document.querySelector('.node-scope-tag');
      app.connect(ex(kLet, 'out'), ex(kLog, 'in'));
      app.connect({ node: kFn.id, pin: 'body:body', dir: 'out', kind: 'exec', type: 'exec' }, ex(kFnLog, 'in'));
      await app.saveNow({ force: true });
      const pid2 = app.project.id;
      const dir2 = NC.store.P.projectDir(pid2) + '/';
      out.dual = {
        paths: app.codeInfo.outputs.map(o => o.path),
        kt: await NC.fs.read(dir2 + 'src/main.kt'),
        swift: await NC.fs.read(dir2 + 'src/main.swift'),
        txt: await NC.fs.exists(dir2 + 'src/main.txt'),
        errors: app.codeInfo.allErrors.slice(),
        dock: !!document.querySelector('#code-lang:not([hidden])'),
        langOn: [...document.querySelectorAll('.lang-row.on')].map(b => b.dataset.collection),
        ir: await NC.store.loadGraph(pid2, 'main')
      };
      app.dockLanguage = 'swift-core';
      NC.ui.refreshCode();
      out.dual.dockPath = document.getElementById('code-path').textContent;
      out.dual.dockShowsSwift = document.getElementById('code-text').textContent.includes('func greet');
      app.dockLanguage = 'kotlin-core';
      NC.ui.refreshCode();
      /* a Kotlin-only node must not overwrite the Swift output */
      const kWhen = app.addNode('kotlin-core/when', 640, 80);
      M.setFieldValue(kWhen, 'value', 'x');
      NC.canvas.render();
      const swiftBefore = out.dual.swift;
      await app.saveNow();
      out.dualMissing = {
        swift: await NC.fs.read(dir2 + 'src/main.swift'),
        same: (await NC.fs.read(dir2 + 'src/main.swift')) === swiftBefore,
        errors: app.codeInfo.allErrors.slice(),
        nodeWarn: !!document.querySelector('.node-lang-warn'),
        outputs: app.codeInfo.outputs.length
      };
      await NC.store.deleteProject(pid2);
      app.project = null;
      app.graph = null;
      await app.refreshProjects();
      out.dualCleaned = !(await NC.store.listProjects()).some(p => p.id === pid2);

      return out;
    })()`, true);

    check('template parser finds ${value} + @{body}', near(r.tpl.values, ['condition']) && near(r.tpl.bodies, ['body']) && r.tpl.errors.length === 0, r.tpl);
    check('body slot not alone on a line is rejected', r.tplStray.length === 1, r.tplStray);
    check('optional ${name?} is flagged', r.tplOptional === true);
    check('escaped \\${ is literal text', r.tplEscape === true);
    check('IR survives serialize → hydrate → serialize', r.roundtrip === true);

    check('new project starts empty with one graph', r.created && r.created.nodes === 0 && near(r.created.graphs, ['main']), r.created);
    check('exec links connect in a chain', r.linkLet === true && r.linkLog === true, [r.linkLet, r.linkLog]);
    check('self-link is refused', r.rejectSelf === true);
    const codeLines = String(r.scratchCode || '').split('\n');
    check('scratch code emits let → log → return', codeLines.includes('let x = "hi";') && codeLines.includes('console.log(x);') && codeLines.includes('return;'), codeLines);
    check('optional field is elided with no double space', codeLines.includes('return;') && codeLines.every(l => l === l.replace(/\s+$/, '')), codeLines);
    check('scratch compiles without errors', r.scratchErrors.length === 0, r.scratchErrors);

    check('undo restores, redo reapplies, delete removes', r.undoRedo.afterAdd === 4 && r.undoRedo.afterUndo === 3 && r.undoRedo.afterRedo === 4 && r.undoRedo.afterDelete === 3, r.undoRedo);

    check('saved IR hash matches the saved source', r.persist.irHash && r.persist.irHash === r.persist.srcHash, r.persist);
    check('IR declares format nodecode-ir/1', r.persist.format === 'nodecode-ir/1', r.persist.format);

    check('hand edit marks the output stale', r.stale.stale === true && r.stale.display === '// hand edit\nconsole.log("kept");\n', r.stale);
    check('adopt keeps edited code and turns override on', r.adopted.override === true && r.adopted.src === '// hand edit\nconsole.log("kept");\n', r.adopted);
    check('rebuild restores generated code and clears override', r.rebuilt.override === false && r.rebuilt.src === r.rebuilt.expected && r.rebuilt.stale === false, r.rebuilt);

    check('zip export has the PK signature', r.zip.sig === 'PK' && r.zip.size > 200, r.zip);
    check('zip contains project.json, IR, src and library', ['project.json', 'nodecode_ir/main.json', 'src/main.js', 'library/js-core.json'].every(n => r.zip.names.some(p => p.endsWith(n))), r.zip.names);

    check('new graph file creates IR + code', r.graphs.afterCreate.length === 2 && r.graphs.ir === true && r.graphs.src === true, r.graphs);
    check('renaming a graph moves both files', r.graphs.afterRename.includes('renamed') && !r.graphs.afterRename.includes('extra') && r.graphs.oldIrGone && r.graphs.newIr && r.graphs.newSrc, r.graphs);
    check('switching tabs loads the other graph', r.graphs.active === 'main' && near(r.graphs.final, ['main']), r.graphs);

    check('disabling a snippet greys it out of quick-add', r.paletteAfterToggle === 28 && r.paletteRestored === 29, [r.paletteAfterToggle, r.paletteRestored]);
    check('canvas reports exec-out geometry for statement nodes', r.pins.gotPins === r.pins.expectPins && r.pins.expectPins === 2, r.pins);
    check('scratch project cleaned up', !r.projectsLeft.includes('smoke-scratch'), r.projectsLeft);

    check('Python example imports through the real file flow', r.pyImported === true);
    check('Python project writes src/main.py', r.pyPath === 'src/main.py', r.pyPath);
    check('Python project compiles with colons-free templates', r.pyErrors.length === 0 && r.pyCode.includes('total = 0\nprint("hi")\n'), r.pyCode);
    check('Python collection can be removed again', r.pyCleaned === true);

    check('name-only project starts without a language target', r.dualStart.targets.length === 0 &&
      r.dualStart.language === 'any' && r.dualStart.extension === 'txt' && near(r.dualStart.graphs, ['main']), r.dualStart);
    check('language rows show both targets', r.languagesShipped && near(r.dualTargets, ['kotlin-core', 'swift-core']) &&
      near(r.dual.langOn, ['kotlin-core', 'swift-core']), r.dual.langOn);
    check('one graph writes one file per target', near(r.dual.paths, ['src/main.kt', 'src/main.swift']) &&
      r.dual.kt != null && r.dual.swift != null, r.dual.paths);
    check('kotlin file uses kotlin syntax, swift file uses swift syntax',
      r.dual.kt.includes('var total = 1') && r.dual.kt.includes('fun greet(name)') &&
      r.dual.swift.includes('var total = 1') && r.dual.swift.includes('func greet(name)'),
      { kt: r.dual.kt, swift: r.dual.swift });
    check('old txt output is removed once targets exist', r.dual.txt === false);
    check('dock exposes a language switch for dual output', r.dual.dock === true);
    check('dock language switch shows the chosen output', r.dual.dockPath === 'src/main.swift' &&
      r.dual.dockShowsSwift === true, { path: r.dual.dockPath, showsSwift: r.dual.dockShowsSwift });
    check('functions in the graph are offered as callable nodes', near(r.functionUi.entries, ['greet']) &&
      r.functionUi.listed === true && r.functionUi.added === true && r.functionUi.callee === 'greet' &&
      r.functionUi.scopeTag === true, r.functionUi);
    check('IR records both target files', r.dual.ir && r.dual.ir.output && r.dual.ir.output.targets.length === 2 &&
      near(r.dual.ir.output.targets.map(t => t.path), ['src/main.kt', 'src/main.swift']), r.dual.ir && r.dual.ir.output);
    check('missing counterpart leaves the other language file intact', r.dualMissing.same === true &&
      r.dualMissing.outputs === 2, r.dualMissing);
    check('missing counterpart is reported in the dock and on the node',
      r.dualMissing.errors.some(e => e.includes('no Swift counterpart')) && r.dualMissing.nodeWarn === true, r.dualMissing);
    check('dual-language project cleaned up', r.dualCleaned === true);
  });

  /* ---------------- file:// fallback ---------------- */
  const fileUrl = 'file://' + path.resolve(__dirname, '..', 'index.html') + '?demo=file';
  await withPage({
    url: fileUrl,
    waitExpr: 'NC.app && NC.app.ready',
    waitTimeout: 20000
  }, async ({ ev, page }) => {
    const info = await page();
    check('file:// boot has no page error', info.bootError == null, info.bootError);
    check('file:// picks a storage adapter', ['opfs', 'idb', 'memory'].includes(info.storage), info.storage);
    const opened = await ev('Boolean(NC.app && NC.app.project)', true);
    console.log('  file:// mode = ' + info.storage + ', demo opened = ' + opened + ', code file = ' + info.codePath);
  });

  /* ---------------- mobile layout ---------------- */
  await withPage({
    url: BASE + '/?demo=mobile',
    viewport: { width: 390, height: 844 },
    waitExpr: 'NC.app && NC.app.ready && document.querySelectorAll(".node").length > 0'
  }, async ({ ev, shot }) => {
    const mobile = await ev(`(async function(){
      var app = document.getElementById('app');
      var sb = document.getElementById('sidebar');
      var dock = document.getElementById('code-dock');
      var before = {
        drawerOffscreen: sb.getBoundingClientRect().right <= 1,
        dockHidden: dock.hidden,
        dockH: dock.getBoundingClientRect().height,
        canvasW: document.getElementById('viewport').getBoundingClientRect().width
      };
      document.getElementById('btn-code').click();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      var after = {
        dockHidden: dock.hidden,
        dockH: dock.getBoundingClientRect().height,
        canvasH: document.getElementById('viewport').getBoundingClientRect().height,
        codeLines: document.querySelectorAll('#code-text .ln').length
      };
      app.classList.add('sidebar-open');
      await new Promise(r => setTimeout(r, 300));
      var drawerOpen = sb.getBoundingClientRect().left >= -1;
      return {
        before, after, drawerOpen,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth
      };
    })()`, true);
    await shot(path.join(SHOT_DIR, 'mobile.png'));
    check('mobile starts with the drawer off-screen and canvas full-width', mobile.before.drawerOffscreen === true && mobile.before.canvasW > 300, mobile.before);
    check('mobile hides the code dock until toggled', mobile.before.dockHidden === true);
    check('code toggle reveals a readable dock', mobile.after.dockHidden === false && mobile.after.dockH > 100 && mobile.after.codeLines > 3, mobile.after);
    check('sidebar button slides the drawer in', mobile.drawerOpen === true, mobile);
    check('mobile has no horizontal overflow', mobile.overflowX <= 0, mobile.overflowX);
  });

  const fails = results.filter(x => !x.ok);
  console.log('\n' + (results.length - fails.length) + '/' + results.length + ' checks passed · screenshots in ' + SHOT_DIR);
  process.exit(fails.length ? 1 : 0);
})().catch(err => {
  console.error('SMOKE CRASHED', err && err.stack || err);
  process.exit(1);
});
