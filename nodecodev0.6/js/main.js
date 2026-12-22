/* NodeCode Studio v0.6 — application controller.
   Owns the open project, the active graph, save scheduling, the dual-source
   hash contract (graph JSON ↔ src file), undo/redo, the code editor sync and
   repository-shaped export. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const U = NC.util;
  const M = NC.model;

  const app = {
    view: 'projects',
    project: null,
    projects: [],
    graph: null,
    collections: [],
    lib: null,
    selection: new Set(),
    selectedEdge: null,
    dirtyGraphs: new Set(),
    saveState: { state: 'idle', label: '—' },
    codeInfo: null,
    codeEditMode: false,
    codeDraft: '',
    codeEditSnapshot: null,
    syncState: null,
    dockLanguage: null,
    clipboard: null,
    undoStack: [],
    redoStack: [],
    _saving: false,
    _again: false,
    _editField: null
  };
  NC.app = app;

  app.scheduleSave = U.debounce(() => { app.saveNow(); }, 650);

  /* ---------- boot ---------- */
  app.init = async function () {
    await NC.fs.init();
    await NC.store.seedLibrary();
    NC.ui.init();
    NC.canvas.init();
    if (NC.maker && NC.maker.init) NC.maker.init();

    app.collections = await NC.store.loadLibrary();
    app.lib = M.buildLibrary(app.collections);
    app.projects = await NC.store.listProjects();
    bindGlobalKeys();
    NC.ui.refresh();
    if (app.projects.length && !app.project) {
      /* stay on the launcher: it lists projects with open buttons */
      app.setView('projects');
    }
    window.addEventListener('beforeunload', () => {
      try { app.saveNow(); } catch (e) { /* best effort */ }
    });
    console.info('[nodecode] storage:', NC.fs.mode, '· collections:', app.collections.length);
  };

  function bindGlobalKeys() {
    window.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        app.saveNow();
      }
    });
  }

  function setSaveState(state, label) {
    app.saveState = { state, label };
    const el = document.getElementById('save-state');
    if (el) {
      el.textContent = label;
      el.dataset.state = state;
    }
  }

  /* ---------- views ---------- */
  app.setView = function (view) {
    if (view === 'workspace' && !app.project) return;
    app.view = view;
    if (view === 'workspace') {
      NC.ui.renderView();
      setTimeout(() => { NC.canvas.applyView(); NC.canvas.measurePins(); NC.canvas.drawWires(); }, 30);
    } else if (view === 'maker') {
      NC.ui.renderView();
      if (NC.maker && NC.maker.onShow) NC.maker.onShow();
    } else {
      NC.ui.refresh();
    }
    document.getElementById('app').classList.remove('sidebar-open');
  };

  /* ---------- library ---------- */
  app.reloadLibrary = async function () {
    app.collections = await NC.store.loadLibrary();
    app.lib = M.buildLibrary(app.collections);
    if (app.graph) app.recompute();
    NC.ui.refresh();
    if (app.view === 'maker' && NC.maker && NC.maker.onShow) NC.maker.onShow();
    return app.lib;
  };

  /* Raw (file-shaped) copies: the normalized runtime objects carry parsed
     templates and lookup tables that should not be persisted. */
  app.rawNode = function (def) {
    const fields = {};
    const valueSet = new Set(def.valueSlots || []);
    for (const name of Object.keys(def.fields || {})) {
      if (valueSet.size && !valueSet.has(name)) continue;
      const f = def.fields[name];
      if (!f) continue;
      const out = { label: f.label, ui: f.ui, type: f.type, default: f.default };
      if (f.options && f.options.length) out.options = f.options.slice();
      fields[name] = out;
    }
    const raw = {
      id: def.id,
      label: def.label,
      category: def.category,
      kind: def.kind,
      template: def.template,
      fields
    };
    if (def.aliases && def.aliases.length) raw.aliases = def.aliases.slice();
    if (def.notes) raw.notes = def.notes;
    if (def.scope) raw.scope = def.scope;
    if (def.outputType && def.outputType !== 'any') raw.outputType = def.outputType;
    if (def.noExecIn) raw.noExecIn = true;
    if (def.noExecOut) raw.noExecOut = true;
    if (def.color) raw.color = def.color;
    if (def.source) raw.source = { ...def.source };
    return raw;
  };

  app.rawCollection = function (col) {
    return {
      format: 'nodecode-collection/1',
      id: col.id,
      name: col.name,
      language: col.language,
      languageLabel: col.languageLabel,
      extension: col.extension,
      indent: col.indent,
      comment: col.comment,
      emptyBody: col.emptyBody,
      color: col.color,
      description: col.description || '',
      categories: col.categories || {},
      nodes: col.nodes.map(def => app.rawNode(def))
    };
  };

  app.saveCollectionRaw = async function (raw, opts) {
    const o = opts || {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('A collection must be a JSON object.');
    const res = M.normalizeCollection(raw);
    if (!res.collection) throw new Error(res.errors[0] || 'Invalid collection');
    let col = res.collection;
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(col.id)) {
      throw new Error('Collection id must be slug-like (letters, digits, . _ -).');
    }
    if (!col.nodes.length) throw new Error('A collection needs at least one node.');
    if (o.unique) {
      let id = col.id;
      let n = 2;
      while (app.lib && app.lib.collections[id]) { id = col.id + '-' + n; n++; }
      col.id = id;
    }
    const out = app.rawCollection(col);
    await NC.store.saveCollection(out);
    await app.reloadLibrary();
    return col;
  };

  app.importCollection = async function (text, filename) {
    let raw;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      throw new Error('That file is not JSON: ' + e.message);
    }
    if (Array.isArray(raw)) {
      for (const item of raw) await app.saveCollectionRaw(item, { unique: true });
      U.toast('Imported ' + raw.length + ' collection(s)', 'ok');
      return;
    }
    const col = await app.saveCollectionRaw(raw, { unique: false });
    U.toast('Imported ' + col.name + ' · ' + col.nodes.length + ' nodes from ' + (filename || 'JSON'), 'ok');
    return col;
  };

  /* Adds a collection to the open project's emit targets when there is room. */
  app.useCollectionInProject = async function (colId) {
    if (!app.project) return false;
    if (!Array.isArray(app.project.targets)) app.project.targets = [];
    if (app.project.targets.includes(colId)) return true;
    if (app.project.targets.length >= 2) return false;
    const wasEmpty = app.project.targets.length === 0;
    app.project.targets.push(colId);
    const col = app.lib && app.lib.collections[colId];
    if (col && wasEmpty) {
      app.project.language = col.language;
      app.project.languageLabel = col.languageLabel;
      app.project.extension = col.extension;
      app.project.comment = col.comment;
      app.project.indent = col.indent;
      app.project.emptyBody = col.emptyBody;
    }
    await NC.store.saveProject(app.project);
    await app.recompute();
    NC.ui.refresh();
    return true;
  };

  /* ---------- projects ---------- */
  function uniqueProjectId(base) {
    const slug = U.slugify(base, 'project');
    const ids = new Set(app.projects.map(p => p.id));
    if (!ids.has(slug)) return slug;
    let n = 2;
    while (ids.has(slug + '-' + n)) n++;
    return slug + '-' + n;
  }

  app.createProject = async function (opts) {
    const o = opts || {};
    const name = String(o.name || 'Untitled Project').trim() || 'Untitled Project';
    const id = uniqueProjectId(name);
    const first = app.collections[0] || null;
    const language = first ? first.language : 'cpp';
    const preset = M.languagePreset(language) || { label: M.languageLabel(language), extension: 'txt', comment: '//', indent: '2', emptyBody: '' };
    const project = {
      format: 'nodecode-project/1',
      id,
      name,
      language,
      languageLabel: first ? first.languageLabel : preset.label,
      extension: first ? first.extension : preset.extension,
      comment: first ? first.comment : preset.comment,
      indent: first ? first.indent : preset.indent,
      emptyBody: first ? first.emptyBody : preset.emptyBody,
      targets: first ? [first.id] : [],
      graphs: [],
      selected: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    const graphName = M.uniqueGraphName(project, o.graph || 'src/main');
    project.graphs.push(graphName);
    await NC.store.saveProject(project);
    app.graph = null;
    app.codeInfo = null;
    app.project = project;
    app.projects = [project].concat(app.projects.filter(p => p.id !== project.id));
    await app.setGraph(graphName);
    app.setView('workspace');
    return project;
  };

  app.openProject = async function (id) {
    if (app.project && app.project.id === id && app.graph) {
      app.setView('workspace');
      return;
    }
    await app.saveNow();
    const project = await NC.store.loadProject(id);
    if (!project) { U.toast('Project not found.', 'err'); return; }
    if (!Array.isArray(project.graphs) || !project.graphs.length) {
      project.graphs = [M.uniqueGraphName(project, 'src/main')];
      await NC.store.saveProject(project);
    }
    app.graph = null;
    app.codeInfo = null;
    app.project = project;
    app.projects = [project].concat(app.projects.filter(p => p.id !== project.id));
    await app.setGraph(project.graphs[0]);
    app.setView('workspace');
  };

  app.deleteProject = async function (id) {
    await NC.store.deleteProject(id);
    app.projects = app.projects.filter(p => p.id !== id);
    if (app.project && app.project.id === id) {
      app.project = null;
      app.graph = null;
      app.codeInfo = null;
      app.selection.clear();
      app.setView('projects');
    }
    NC.ui.refresh();
  };

  /* ---------- graphs ---------- */
  app.setGraph = async function (name) {
    if (!app.project) return;
    await app.saveNow({ silent: true });
    app.selection.clear();
    app.selectedEdge = null;
    app.undoStack = [];
    app.redoStack = [];
    app._editField = null;

    let ir = null;
    try {
      ir = await NC.store.loadGraph(app.project.id, name);
    } catch (err) {
      U.toast('Could not read ' + name + ': ' + err.message, 'err', 4200);
    }
    app.graph = ir ? M.hydrateGraph(ir, name) : M.newGraph(name);
    app.graph.outputs = (ir && ir.outputs) || app.graph.outputs || {};
    if (!app.project.graphs.includes(name)) {
      app.project.graphs.push(name);
      await NC.store.saveProject(app.project);
    }
    app.codeEditMode = false;
    app.codeDraft = '';
    app.codeEditSnapshot = null;
    app.syncState = null;
    app.dockLanguage = null;

    await app.recompute();
    await app.saveNow({ silent: true });
    NC.ui.refresh();
    NC.canvas.render();
    NC.canvas.applyView();
  };

  app.createGraph = async function (name) {
    if (!app.project) return;
    const unique = M.uniqueGraphName(app.project, name);
    app.project.graphs.push(unique);
    await NC.store.saveProject(app.project);
    await app.setGraph(unique);
  };

  app.renameGraph = async function (from, to) {
    if (!app.project) return;
    const slug = U.slugifyPath(to, 'src/graph');
    if (!slug || slug === from) return;
    if (app.project.graphs.includes(slug)) { U.toast('A graph named ' + slug + ' already exists.', 'warn'); return; }

    await app.saveNow({ silent: true });
    app.scheduleSave.cancel();
    const ir = await NC.store.loadGraph(app.project.id, from);
    if (ir) {
      ir.graph = slug;
      ir.path = M.graphBase(slug);
      await NC.store.saveGraph(app.project.id, slug, ir);
    }
    /* move every emitted source file */
    const exts = new Set();
    if (ir && ir.outputs) Object.values(ir.outputs).forEach(o => o.extension && exts.add(o.extension));
    if (!exts.size) exts.add(app.project.extension || 'txt');
    for (const ext of exts) {
      const oldPath = NC.P.srcFile(app.project, from, ext);
      const text = await NC.fs.read(oldPath);
      if (text == null) continue;
      await NC.fs.write(NC.P.srcFile(app.project, slug, ext), text);
      await NC.fs.remove(oldPath);
    }
    await NC.fs.remove(NC.P.irFile(app.project.id, from));

    app.project.graphs = app.project.graphs.map(g => g === from ? slug : g);
    if (app.graph && app.graph.name === from) {
      /* rename in place first so the pending save targets the new paths */
      app.graph.name = slug;
      app.graph.path = M.graphBase(slug);
    }
    await NC.store.saveProject(app.project);
    if (app.graph && app.graph.name === slug) {
      await app.setGraph(slug);
    } else {
      NC.ui.refresh();
    }
    U.toast('Renamed to ' + slug, 'ok');
  };

  app.duplicateGraph = async function (name) {
    if (!app.project) return;
    const unique = M.uniqueGraphName(app.project, name + '-copy');
    await app.saveNow({ silent: true });
    const ir = await NC.store.loadGraph(app.project.id, name);
    const copy = ir ? U.deepClone(ir) : M.serializeGraph(M.newGraph(name), app.project);
    copy.graph = unique;
    copy.path = M.graphBase(unique);
    copy.output = null;
    copy.outputs = {};
    await NC.store.saveGraph(app.project.id, unique, copy);
    app.project.graphs.push(unique);
    await NC.store.saveProject(app.project);
    NC.ui.refresh();
    U.toast('Duplicated as ' + unique, 'ok');
  };

  app.deleteGraph = async function (name) {
    if (!app.project) return;
    if (app.project.graphs.length <= 1) { U.toast('A project needs at least one graph.', 'warn'); return; }
    const ok = await NC.ui.confirm({
      title: 'Delete graph',
      message: 'Delete ' + name + ', its nodecode_ir JSON and every generated source file?',
      confirmLabel: 'Delete',
      danger: true
    });
    if (!ok) return;
    await app.saveNow({ silent: true });
    app.scheduleSave.cancel();
    const wasCurrent = !!(app.graph && app.graph.name === name);
    if (wasCurrent) app.graph = null;
    const ir = await NC.store.loadGraph(app.project.id, name);
    const exts = new Set();
    if (ir && ir.outputs) Object.values(ir.outputs).forEach(o => o.extension && exts.add(o.extension));
    if (!exts.size) exts.add(app.project.extension || 'txt');
    for (const ext of exts) await NC.fs.remove(NC.P.srcFile(app.project, name, ext));
    await NC.fs.remove(NC.P.irFile(app.project.id, name));
    app.project.graphs = app.project.graphs.filter(g => g !== name);
    await NC.store.saveProject(app.project);
    if (wasCurrent) await app.setGraph(app.project.graphs[0]);
    else NC.ui.refresh();
  };

  /* ---------- targets ---------- */
  app.isTarget = function (colId) {
    return !!(app.project && Array.isArray(app.project.targets) && app.project.targets.includes(colId));
  };

  app.toggleTarget = async function (colId) {
    if (!app.project) return;
    if (!Array.isArray(app.project.targets)) app.project.targets = [];
    const t = app.project.targets;
    const at = t.indexOf(colId);
    if (at >= 0) t.splice(at, 1);
    else {
      if (t.length >= 2) t.shift();
      t.push(colId);
    }
    const col = app.lib && app.lib.collections[colId];
    const meta = (t.length && app.lib && app.lib.collections[t[0]]) || col;
    if (meta) {
      app.project.language = meta.language;
      app.project.languageLabel = meta.languageLabel;
      app.project.extension = meta.extension;
      app.project.comment = meta.comment;
      app.project.indent = meta.indent;
      app.project.emptyBody = meta.emptyBody;
    }
    await NC.store.saveProject(app.project);
    await app.recompute();
    NC.ui.refresh();
  };

  /* ---------- snippet selection ---------- */
  app.toggleSnippet = function (colId, nodeId) {
    if (!app.project) return;
    if (!app.project.selected) app.project.selected = {};
    const col = app.lib && app.lib.collections[colId];
    if (!col) return;
    const all = col.nodes.map(n => n.id);
    let list = Array.isArray(app.project.selected[colId]) ? app.project.selected[colId].slice() : all.slice();
    if (list.includes(nodeId)) list = list.filter(id => id !== nodeId);
    else list.push(nodeId);
    if (list.length === all.length) delete app.project.selected[colId];
    else app.project.selected[colId] = list;
    NC.ui.renderLibrary();
    app.scheduleSave();
  };

  function snippetEnabled(colId, nodeId) {
    if (!app.project || !app.project.selected) return true;
    const sel = app.project.selected[colId];
    return !Array.isArray(sel) || sel.includes(nodeId);
  }

  /* ---------- compile ---------- */
  app.recompute = async function () {
    if (!app.graph || !app.project) {
      app.codeInfo = null;
      NC.ui.refreshCode();
      return;
    }
    let res;
    try {
      res = NC.compiler.compile(app.graph, app.lib, app.project);
    } catch (err) {
      console.error('[compile]', err);
      app.codeInfo = { outputs: [], allErrors: ['Compiler crashed: ' + err.message], ok: false };
      NC.ui.refreshCode();
      return;
    }
    const outputs = [];
    const stored = app.graph.outputs || {};
    for (const out of res.outputs) {
      const key = out.collectionId || out.language;
      const path = NC.P.srcFile(app.project, app.graph.name, out.extension);
      let disk = null;
      try { disk = await NC.fs.read(path); } catch (e) { disk = null; }
      const expected = out.code;
      const expectedHash = 'fnv1a64:' + U.fnv1a64(expected);
      const saved = stored[key] || null;
      let stale = false;
      let displayText = expected;
      if (app.graph.codeOverride && disk != null) displayText = disk;
      if (disk != null && !app.graph.codeOverride) {
        const diskHash = 'fnv1a64:' + U.fnv1a64(disk);
        const known = saved ? saved.hash : null;
        if (diskHash !== expectedHash && (!known || diskHash !== known)) {
          stale = true;
          displayText = disk;
        }
      }
      outputs.push({
        key,
        collectionId: out.collectionId,
        language: out.language,
        languageLabel: out.languageLabel,
        extension: out.extension,
        errors: out.errors,
        warnings: out.warnings,
        entries: out.entries,
        emitted: out.emitted,
        unreachable: out.unreachable,
        path,
        expected,
        displayText,
        expectedHash,
        hash: saved ? saved.hash : null,
        stale,
        override: !!app.graph.codeOverride
      });
    }
    app.codeInfo = {
      outputs,
      primary: outputs[0] || null,
      allErrors: outputs.reduce((acc, o) => acc.concat(o.errors || []), []),
      allWarnings: outputs.reduce((acc, o) => acc.concat(o.warnings || []), []),
      ok: res.ok
    };
    NC.ui.refreshCode();
  };

  app.activeOutput = function () {
    const info = app.codeInfo;
    if (!info || !info.outputs.length) return null;
    if (app.dockLanguage) {
      const hit = info.outputs.find(o => o.key === app.dockLanguage);
      if (hit) return hit;
    }
    return info.primary;
  };

  app.currentCodeText = function () {
    const view = app.activeOutput();
    if (!view) return '';
    return view.displayText != null ? view.displayText : view.expected;
  };

  /* ---------- saving ---------- */
  app.markChanged = function (opts) {
    const o = opts || {};
    if (!app.graph) return;
    app.dirtyGraphs.add(app.graph.name);
    if (o.code) app.recompute();
    if (o.render) NC.canvas.render();
    else if (o.wires) NC.canvas.measurePinsSoon();
    NC.ui.renderTabs();
    app.scheduleSave();
  };

  app.saveNow = async function (opts) {
    const o = opts || {};
    if (!app.project) return;
    if (app._saving) { app._again = true; return; }
    app._saving = true;
    if (!o.silent) setSaveState('saving', 'Saving…');
    try {
      app.project.updatedAt = new Date().toISOString();
      await NC.store.saveProject(app.project);

      if (app.graph) {
        app.graph.outputs = app.graph.outputs || {};
        const res = NC.compiler.compile(app.graph, app.lib, app.project);
        for (const out of res.outputs) {
          const key = out.collectionId || out.language;
          const path = NC.P.srcFile(app.project, app.graph.name, out.extension);
          const expectedHash = 'fnv1a64:' + U.fnv1a64(out.code);
          const saved = app.graph.outputs[key] || null;
          let write = !app.graph.codeOverride;
          if (write) {
            const disk = await NC.fs.read(path);
            if (disk != null) {
              const diskHash = 'fnv1a64:' + U.fnv1a64(disk);
              /* never clobber a file the user edited outside the app */
              if (diskHash !== expectedHash && (!saved || diskHash !== saved.hash)) write = false;
            }
          }
          if (write) {
            await NC.fs.write(path, out.code);
            app.graph.outputs[key] = {
              path,
              extension: out.extension,
              hash: expectedHash,
              at: new Date().toISOString()
            };
          }
        }
        const ir = M.serializeGraph(app.graph, app.project);
        ir.outputs = app.graph.outputs;
        await NC.store.saveGraph(app.project.id, app.graph.name, ir);
        app.dirtyGraphs.delete(app.graph.name);
      }
      if (!o.silent) setSaveState('saved', 'Saved');
      else if (app.saveState.state !== 'saving') setSaveState('saved', 'Saved');
      if (!o.noRecompute && app.graph) await app.recompute();
    } catch (err) {
      console.error('[save]', err);
      setSaveState('error', 'Save failed');
      U.toast('Save failed: ' + err.message, 'err', 5000);
    } finally {
      app._saving = false;
      if (app._again) {
        app._again = false;
        setTimeout(() => app.saveNow(), 20);
      }
    }
  };

  /* ---------- undo / redo ---------- */
  app.snapshot = function () {
    if (!app.graph) return;
    app.undoStack.push(JSON.stringify({
      nodes: app.graph.nodes,
      edges: app.graph.edges,
      view: app.graph.view
    }));
    if (app.undoStack.length > 60) app.undoStack.shift();
    app.redoStack = [];
  };

  function restore(json) {
    if (!app.graph) return;
    const s = JSON.parse(json);
    app.graph.nodes = s.nodes;
    app.graph.edges = s.edges;
    if (s.view) app.graph.view = s.view;
    app.selection.clear();
    app.selectedEdge = null;
    app._editField = null;
    app.markChanged({ render: true, code: true });
  }

  app.undo = function () {
    if (!app.undoStack.length) { U.toast('Nothing to undo', 'warn', 1500); return; }
    app.redoStack.push(JSON.stringify({
      nodes: app.graph.nodes, edges: app.graph.edges, view: app.graph.view
    }));
    restore(app.undoStack.pop());
  };

  app.redo = function () {
    if (!app.redoStack.length) { U.toast('Nothing to redo', 'warn', 1500); return; }
    app.undoStack.push(JSON.stringify({
      nodes: app.graph.nodes, edges: app.graph.edges, view: app.graph.view
    }));
    restore(app.redoStack.pop());
  };

  /* ---------- selection ---------- */
  app.clearSelection = function () {
    app.selection.clear();
    app.selectedEdge = null;
    NC.canvas.selectionChanged();
  };

  app.selectionChanged = function () {
    NC.canvas.selectionChanged();
  };

  app.notifySelection = function () {
    /* hook for future inspector */
  };

  app.selectEdge = function (id) {
    app.selectedEdge = id;
    app.selection.clear();
    NC.canvas.selectionChanged();
    NC.canvas.drawWires();
  };

  /* ---------- field editing ---------- */
  app.beginFieldEdit = function (nodeId, name) {
    const key = nodeId + ':' + name;
    if (app._editField === key) return;
    app._editField = key;
    app.snapshot();
  };

  app.setFieldValue = function (nodeId, name, value, opts) {
    if (!app.graph) return;
    const node = M.nodeById(app.graph, nodeId);
    if (!node) return;
    M.setFieldValue(node, name, value);
    app.dirtyGraphs.add(app.graph.name);
    app.recompute();
    NC.ui.renderTabs();
    app.scheduleSave();
    if (opts && opts.commit) app.saveNow();
  };

  /* ---------- node actions ---------- */
  function pointerGraph() {
    return NC.canvas.lastPointerGraph();
  }

  function centerGraph() {
    const el = document.getElementById('viewport');
    const r = el.getBoundingClientRect();
    const g = app.graph;
    if (!g) return { x: 100, y: 100 };
    return {
      x: (r.width / 2 - g.view.x) / g.view.zoom - 110,
      y: (r.height / 2 - g.view.y) / g.view.zoom - 60
    };
  }

  app.addNodeInteractive = function (ref, connectFrom, gx, gy) {
    if (!app.graph) return;
    const p = (gx != null && gy != null) ? { x: gx, y: gy } : (pointerGraph() || centerGraph());
    app.snapshot();
    let node;
    try {
      node = M.addNode(app.graph, app.lib, ref, p.x, p.y);
    } catch (err) {
      U.toast(err.message, 'err');
      return;
    }
    if (connectFrom) {
      const to = { node: node.id, pin: connectFrom.kind === 'exec' ? 'exec' : 'out', dir: 'in', kind: connectFrom.kind };
      const hit = M.resolveRef(app.lib, ref);
      const pins = hit ? M.pinsFor(hit.def).filter(pin => pin.dir === 'in' && pin.kind === connectFrom.kind) : [];
      let target = pins[0] || null;
      if (connectFrom.kind === 'value') {
        const ft = connectFrom.type || 'any';
        const matching = pins.find(p => {
          const pt = p.type || 'any';
          return ft === 'any' || pt === 'any' || ft === pt;
        });
        if (matching) target = matching;
      }
      if (target) {
        to.pin = target.key;
        const check = M.canConnect(app.graph, app.lib, connectFrom, to);
        if (check.ok) M.connect(app.graph, connectFrom, to, check.replace);
        else U.toast(check.reason, 'warn', 3000);
      }
    }
    app.selection = new Set([node.id]);
    app.markChanged({ render: true, code: true });
    NC.canvas.measurePinsSoon();
  };

  app.addNodeAtPointer = function (ref) {
    app.addNodeInteractive(ref, null, null, null);
  };

  app.openQuickAddAtNode = function (nodeId, slot) {
    NC.ui.openQuickAddForBody(nodeId, slot);
  };

  app.quickAddCandidates = function (connectFrom) {
    const out = [];
    if (!app.lib) return out;
    for (const cid of app.lib.order) {
      const col = app.lib.collections[cid];
      if (!col) continue;
      for (const def of col.nodes) {
        if (!snippetEnabled(cid, def.id)) continue;
        if (connectFrom) {
          if (connectFrom.kind === 'exec') {
            if (def.kind !== 'statement' || def.noExecIn) continue;
          } else {
            if (def.kind !== 'statement') continue;
            const pins = M.pinsFor(def).filter(p => p.dir === 'in' && p.kind === 'value');
            const okType = pins.some(p => p.type === 'any' || connectFrom.type === 'any' || p.type === connectFrom.type);
            if (!okType) continue;
          }
        }
        out.push({ collection: col, def, ref: cid + '/' + def.id });
      }
    }
    return out;
  };

  app.functionEntries = function () {
    const out = [];
    if (!app.graph) return out;
    for (const node of app.graph.nodes) {
      const hit = M.resolveRef(app.lib, node.snippet);
      if (!hit) continue;
      if (hit.def.scope !== 'function') continue;
      const name = node.values && node.values.name ? node.values.name : hit.def.label;
      out.push({ node, def: hit.def, collection: hit.collection, name });
    }
    return out;
  };

  app.addCallNode = function (nodeId) {
    if (!app.graph) return;
    const fn = app.functionEntries().find(f => f.node.id === nodeId);
    if (!fn) return;
    const lib = app.lib;
    let callRef = null;
    const candidates = [fn.collection.id];
    if (app.project && Array.isArray(app.project.targets)) {
      app.project.targets.forEach(cid => { if (!candidates.includes(cid)) candidates.push(cid); });
    }
    lib.order.forEach(cid => {
      const col = lib.collections[cid];
      if (col && col.language === fn.collection.language && !candidates.includes(cid)) candidates.push(cid);
    });
    lib.order.forEach(cid => { if (!candidates.includes(cid)) candidates.push(cid); });
    for (const cid of candidates) {
      if (lib.byRef[cid + '/call']) { callRef = cid + '/call'; break; }
    }
    if (!callRef) {
      U.toast('No call snippet is installed to call ' + fn.name + '().', 'warn', 3200);
      return;
    }
    app.snapshot();
    let node;
    try {
      node = M.addNode(app.graph, lib, callRef, fn.node.x + 250, fn.node.y + 40);
    } catch (err) {
      U.toast(err.message, 'err');
      return;
    }
    M.setFieldValue(node, 'callee', fn.name);
    app.selection = new Set([node.id]);
    app.selectedEdge = null;
    app.markChanged({ render: true, code: true });
    NC.canvas.focusNode(node.id);
    NC.canvas.measurePinsSoon();
    U.toast('Added call to ' + fn.name + '()', 'ok', 2400);
  };

  app.renameNode = async function (nodeId) {
    const node = app.graph && M.nodeById(app.graph, nodeId);
    if (!node) return;
    const hit = M.resolveRef(app.lib, node.snippet);
    const value = await NC.ui.prompt({
      title: 'Rename node',
      label: 'Label on the canvas',
      value: node.label || (hit ? hit.def.label : ''),
      hint: 'Leave empty to use the snippet label. Names are searchable.'
    });
    if (value == null) return;
    app.snapshot();
    node.label = value.trim();
    app.markChanged({ render: true });
  };

  app.duplicateSelection = function () {
    if (!app.graph || !app.selection.size) return;
    app.snapshot();
    const map = new Map();
    const ids = new Set(app.selection);
    const copies = [];
    for (const node of app.graph.nodes) {
      if (!ids.has(node.id)) continue;
      const copy = { ...U.deepClone(node), id: U.uid('n'), x: node.x + 26, y: node.y + 26 };
      map.set(node.id, copy.id);
      copies.push(copy);
    }
    const edges = [];
    for (const e of app.graph.edges) {
      if (map.has(e.from.node) && map.has(e.to.node)) {
        edges.push({
          id: U.uid('e'),
          from: { node: map.get(e.from.node), pin: e.from.pin },
          to: { node: map.get(e.to.node), pin: e.to.pin }
        });
      }
    }
    app.graph.nodes.push(...copies);
    app.graph.edges.push(...edges);
    app.selection = new Set(copies.map(n => n.id));
    app.markChanged({ render: true, code: true });
    NC.canvas.measurePinsSoon();
  };

  app.copySelection = function () {
    if (!app.graph || !app.selection.size) return;
    const ids = new Set(app.selection);
    app.clipboard = {
      nodes: app.graph.nodes.filter(n => ids.has(n.id)).map(n => U.deepClone(n)),
      edges: app.graph.edges.filter(e => ids.has(e.from.node) && ids.has(e.to.node)).map(e => U.deepClone(e))
    };
    U.toast(app.clipboard.nodes.length + ' node(s) copied', 'ok', 1500);
  };

  app.pasteClipboard = function () {
    if (!app.graph || !app.clipboard || !app.clipboard.nodes.length) {
      U.toast('Clipboard is empty', 'warn', 1600);
      return;
    }
    app.snapshot();
    const map = new Map();
    const created = [];
    for (const node of app.clipboard.nodes) {
      const copy = { ...U.deepClone(node), id: U.uid('n'), x: node.x + 34, y: node.y + 34 };
      map.set(node.id, copy.id);
      created.push(copy);
    }
    const edges = app.clipboard.edges.map(e => ({
      id: U.uid('e'),
      from: { node: map.get(e.from.node), pin: e.from.pin },
      to: { node: map.get(e.to.node), pin: e.to.pin }
    }));
    app.graph.nodes.push(...created);
    app.graph.edges.push(...edges);
    app.selection = new Set(created.map(n => n.id));
    app.markChanged({ render: true, code: true });
    NC.canvas.measurePinsSoon();
  };

  app.deleteSelection = function () {
    if (!app.graph) return;
    if (app.selectedEdge) {
      app.deleteEdge(app.selectedEdge);
      return;
    }
    if (!app.selection.size) return;
    app.snapshot();
    M.removeNodes(app.graph, [...app.selection]);
    app.selection.clear();
    app.markChanged({ render: true, code: true });
  };

  app.addAfter = function (nodeId) {
    if (!app.graph) return;
    const node = M.nodeById(app.graph, nodeId);
    if (!node) return;
    NC.ui.quickAdd({
      x: window.innerWidth * 0.5 - 120,
      y: 120,
      graphX: node.x + 30,
      graphY: node.y + 150,
      connectFrom: { node: nodeId, pin: 'exec', dir: 'out', kind: 'exec', type: 'exec' }
    });
  };

  app.disconnectNode = function (nodeId) {
    if (!app.graph) return;
    app.snapshot();
    app.graph.edges = app.graph.edges.filter(e => e.from.node !== nodeId && e.to.node !== nodeId);
    app.markChanged({ render: true, code: true });
  };

  app.editDefinition = function (ref) {
    app.setView('maker');
    if (NC.maker && NC.maker.loadRef) NC.maker.loadRef(ref);
  };

  /* ---------- edges ---------- */
  app.connect = function (from, to) {
    if (!app.graph) return;
    const check = M.canConnect(app.graph, app.lib, from, to);
    if (!check.ok) { U.toast(check.reason, 'warn', 2600); return; }
    app.snapshot();
    M.connect(app.graph, from, to, check.replace);
    app.markChanged({ render: true, code: true });
    NC.canvas.measurePinsSoon();
  };

  app.deleteEdge = function (id) {
    if (!app.graph) return;
    app.snapshot();
    M.removeEdge(app.graph, id);
    app.selectedEdge = null;
    app.markChanged({ render: true, code: true });
  };

  /* ---------- counterpart check ---------- */
  app.counterpartIssues = function (nodeId) {
    if (!app.graph || !app.project) return [];
    const targets = Array.isArray(app.project.targets) ? app.project.targets : [];
    if (targets.length < 2) return [];
    const node = M.nodeById(app.graph, nodeId);
    if (!node) return [];
    const own = M.resolveRef(app.lib, node.snippet);
    if (!own) return [];
    const issues = [];
    for (const cid of targets) {
      const col = app.lib.collections[cid];
      if (!col || cid === own.collection.id) continue;
      const alt = app.lib.byRef[cid + '/' + own.def.id];
      if (!alt) issues.push(col.languageLabel);
      else if (!M.sameShape(own.def, alt.def)) issues.push(col.languageLabel + ' shape');
    }
    return issues;
  };

  /* ---------- code editor ---------- */
  app.beginCodeEdit = function () {
    const view = app.activeOutput();
    if (!view) return;
    app.codeEditSnapshot = JSON.stringify({
      nodes: app.graph.nodes, edges: app.graph.edges, view: app.graph.view
    });
    app.codeEditMode = true;
    app.codeDraft = view.displayText != null ? view.displayText : view.expected;
    app.syncState = { kind: 'same', count: 0, total: 0 };
    NC.ui.setEditMode(true);
    NC.ui.refreshCode();
  };

  app.codeDraftChanged = function (text) {
    app.codeDraft = text;
    if (!app.graph) return;
    const view = app.activeOutput();
    const cls = NC.sync.classify(app.graph, app.lib, app.project, text, view ? view.collectionId : null);
    const prevTotal = app.syncState ? app.syncState.total : 0;
    if (cls.kind === 'params') {
      app.syncState = { kind: 'params', count: cls.result.updates.length, total: prevTotal + cls.result.updates.length };
      app.dirtyGraphs.add(app.graph.name);
      app.recompute();
      app.scheduleSave();
    } else {
      app.syncState = { kind: cls.kind, count: 0, total: prevTotal };
    }
    NC.ui.refreshCode();
  };

  app.endCodeEdit = async function (apply) {
    if (!app.codeEditMode) return;
    const view = app.activeOutput();
    const text = app.codeDraft;
    const snap = app.codeEditSnapshot;
    const restoreSnapshot = () => {
      if (!snap) return;
      const s = JSON.parse(snap);
      app.graph.nodes = s.nodes;
      app.graph.edges = s.edges;
      if (s.view) app.graph.view = s.view;
    };

    const syncTotal = app.syncState ? app.syncState.total : 0;
    app.codeEditMode = false;
    app.syncState = null;
    app.codeEditSnapshot = null;
    NC.ui.setEditMode(false);

    if (!apply) {
      restoreSnapshot();
      app.markChanged({ render: true, code: true });
      return;
    }

    const cls = NC.sync.classify(app.graph, app.lib, app.project, text, view ? view.collectionId : null);
    if (cls.kind === 'structural') {
      const keep = await NC.ui.confirm({
        title: 'Keep this code as an override?',
        message: 'Only parameter changes can be folded back into nodes. This edit changes the structure, so it can be kept as a hand-written override — or discarded.',
        confirmLabel: 'Keep override'
      });
      if (keep) {
        app.graph.codeOverride = true;
        app.graph.outputs = {};
        if (view) await NC.fs.write(view.path, text);
        await app.saveNow();
        await app.recompute();
        NC.canvas.render();
        NC.ui.refresh();
        U.toast('Kept as a code override', 'ok');
      } else {
        restoreSnapshot();
        app.markChanged({ render: true, code: true });
      }
      return;
    }

    app.graph.codeOverride = false;
    const before = JSON.stringify(app.graph.nodes.map(n => n.values || {}));
    await app.saveNow();
    await app.recompute();
    app.markChanged({ render: true });
    const changed = JSON.stringify(app.graph.nodes.map(n => n.values || {})) !== before;
    if (syncTotal || changed) U.toast((syncTotal || 'Parameter') + (syncTotal === 1 ? ' parameter' : ' parameters') + ' synced to nodes', 'ok');
  };

  app.adoptCode = async function () {
    if (!app.graph) return;
    const view = app.activeOutput();
    app.graph.codeOverride = true;
    app.graph.outputs = {};
    if (view) await NC.fs.write(view.path, view.displayText != null ? view.displayText : view.expected);
    await app.saveNow();
    await app.recompute();
    U.toast('Kept the edited file as an override', 'ok');
  };

  app.rebuildCode = async function () {
    if (!app.graph) return;
    app.graph.codeOverride = false;
    app.graph.outputs = {};
    await app.saveNow();
    await app.recompute();
    U.toast('Regenerated from the graph', 'ok');
  };

  app.showDiff = function () {
    const view = app.activeOutput();
    if (!view) return;
    NC.ui.showDiff(view.expected, view.displayText, view.path);
  };

  /* ---------- export ---------- */
  app.exportProject = async function (id) {
    let project = app.project;
    if (id && (!project || project.id !== id)) project = await NC.store.loadProject(id);
    if (!project) { U.toast('No project to export.', 'warn'); return; }
    await app.saveNow({ silent: true });
    const files = await NC.store.exportEntries(project);
    const header = [
      '# ' + project.name,
      '',
      'Exported from NodeCode Studio v0.6.',
      'nodecode_ir/ mirrors the source tree 1:1 — one JSON per generated file.',
      ''
    ].join('\n');
    files.push({ path: project.id + '/EXPORT.md', text: header });
    const blob = U.zipStore(files);
    const result = await U.shareOrDownload(U.slugify(project.name, 'project') + '.zip', blob);
    if (result === 'downloaded') U.toast('Exported ' + files.length + ' files', 'ok');
  };

  /* ---------- boot ---------- */
  window.addEventListener('DOMContentLoaded', () => {
    app.init().catch(err => {
      console.error('[init]', err);
      if (window.__ncBootError) window.__ncBootError(err && (err.stack || err.message) || String(err));
      U.toast('Startup failed: ' + (err && err.message || err), 'err', 8000);
    });
  });
})();
