/* NodeCode Studio — application controller. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const U = NC.util;
  const M = NC.model;
  const C = NC.compiler;

  const app = {
    projects: [],
    project: null,
    lib: null,
    graph: null,
    selection: new Set(),
    selectedEdge: null,
    clipboard: null,
    codeInfo: null,
    saveState: { state: 'idle', label: '—' },
    dirtyGraphs: new Set(),
    history: [],
    future: [],
    _saving: false,
    _saveChain: null,
    _saveTimer: null,
    ready: false,
    _externalEdit: false,
    _addCount: 0,
    _fnSig: null,
    dockLanguage: null,

    /* ---------- boot ---------- */
    async init() {
      if (this._booted) return;
      this._booted = true;
      NC.ui.init();
      NC.canvas.init();
      this.setSaveState('idle', '—');
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          this.saveNow();
        }
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.flush();
      });

      try {
        await NC.fs.init();
        try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* ignore */ }
        await NC.store.seedLibrary();
        await this.loadLibrary();
        this.projects = await NC.store.listProjects();
      } catch (err) {
        console.error(err);
        U.toast('Storage failed to start: ' + err.message, 'err', 6000);
      }
      NC.ui.refresh();

      const params = new URLSearchParams(location.search);
      if (params.has('demo')) {
        try {
          if (this.projects.length) await this.openProject(this.projects[0].id);
          else await this.createProject({
            name: 'Demo · Hello World', language: 'javascript', extension: 'js',
            indent: '2', comment: '//', emptyBody: '', demo: true,
            targets: ['js-core']
          });
        } catch (e) { U.toast('Demo failed: ' + e.message, 'err', 5000); }
      } else if (params.has('new')) {
        NC.ui.newProjectModal();
      }

      this.ready = true;
      document.documentElement.setAttribute('data-app-ready', '1');
    },

    setSaveState(state, label) {
      this.saveState = { state, label };
      const el = document.getElementById('save-state');
      if (el) { el.textContent = label; el.dataset.state = state; }
    },

    /* ---------- library ---------- */
    async loadLibrary() {
      const raws = await NC.store.loadLibrary();
      const cols = [];
      const problems = [];
      for (const raw of raws) {
        const norm = M.normalizeCollection(raw);
        if (!norm.collection) { problems.push((raw && raw.id) || '?'); continue; }
        cols.push(norm.collection);
        if (norm.errors.length) console.warn('[collection]', norm.collection.id, norm.errors);
      }
      this.lib = M.buildLibrary(cols);
      if (problems.length) U.toast('Skipped broken collection files: ' + problems.join(', '), 'warn', 5000);
    },

    selectedIdsFor(collId) {
      const col = this.lib && this.lib.collections[collId];
      if (!col) return [];
      if (!this.project) return col.nodes.map(n => n.id);
      const sel = this.project.selected ? this.project.selected[collId] : undefined;
      return Array.isArray(sel) ? sel : col.nodes.map(n => n.id);
    },

    quickAddCandidates(connectFrom) {
      if (!this.lib || !this.project) return [];
      const out = [];
      const typeOk = (a, b) => !a || !b || a === 'any' || b === 'any' || a === b;
      const targets = Array.isArray(this.project.targets) ? this.project.targets : [];
      const ids = targets.length
        ? targets.filter(id => this.lib.collections[id])
        : this.lib.order;
      for (const collId of ids) {
        const col = this.lib.collections[collId];
        const enabled = this.selectedIdsFor(collId);
        for (const def of col.nodes) {
          if (!enabled.includes(def.id)) continue;
          if (connectFrom) {
            const fromOut = connectFrom.dir === 'out';
            if (connectFrom.kind === 'exec') {
              if (fromOut) { if (!(def.kind === 'statement' && !def.noExecIn)) continue; }
              else { if (!(def.kind === 'statement' && !def.noExecOut)) continue; }
            } else {
              const pins = M.pinsFor(def);
              const ok = fromOut
                ? pins.some(p => p.dir === 'in' && p.kind === 'value' && typeOk(connectFrom.type, p.type))
                : (def.kind === 'expression' && typeOk(connectFrom.type, def.outputType));
              if (!ok) continue;
            }
          }
          out.push({ ref: collId + '/' + def.id, collection: col, def });
        }
      }
      return out;
    },

    /* ---------- language targets ---------- */
    applyTargetSettings(project) {
      const p = project || this.project;
      if (!p) return;
      const primaryId = Array.isArray(p.targets) ? p.targets[0] : null;
      const col = primaryId && this.lib ? this.lib.collections[primaryId] : null;
      if (!col) {
        if (Array.isArray(p.targets) && p.targets.length) {
          p.languageLabel = M.languageLabel(p.language || 'any');
          return;
        }
        p.language = 'any';
        p.languageLabel = 'No language yet';
        p.extension = 'txt';
        p.indent = '2';
        p.comment = '//';
        p.emptyBody = '';
        return;
      }
      p.language = col.language;
      p.languageLabel = col.languageLabel;
      p.extension = col.extension;
      p.indent = col.indent;
      p.comment = col.comment;
      p.emptyBody = col.emptyBody;
    },

    inferTargets() {
      if (!this.project || !this.graph || !this.lib) return false;
      if (Array.isArray(this.project.targets) && this.project.targets.length) return false;
      const ids = [];
      for (const node of this.graph.nodes) {
        const hit = M.resolveRef(this.lib, node.snippet);
        if (!hit) continue;
        if (!ids.includes(hit.collection.id)) ids.push(hit.collection.id);
        if (ids.length >= 2) break;
      }
      if (!ids.length) return false;
      this.project.targets = ids;
      return true;
    },

    targetCollections() {
      if (!this.project || !this.lib) return [];
      const ids = Array.isArray(this.project.targets) ? this.project.targets : [];
      return ids.map(id => this.lib.collections[id]).filter(Boolean);
    },

    isTarget(collectionId) {
      return !!(this.project && Array.isArray(this.project.targets) && this.project.targets.includes(collectionId));
    },

    ensureTarget(collection) {
      if (!this.project || !collection) return false;
      if (!Array.isArray(this.project.targets)) this.project.targets = [];
      const targets = this.project.targets;
      if (!targets.length) {
        this.project.targets = [collection.id];
        this.applyTargetSettings();
        if (NC.ui.renderLanguages) NC.ui.renderLanguages();
        if (NC.ui.renderLibrary) NC.ui.renderLibrary();
        return true;
      }
      if (targets.includes(collection.id)) return true;
      if (targets.length >= 2) {
        U.toast('Two target languages are already set. Remove one under Languages first.', 'warn', 4200);
        return false;
      }
      this.project.targets = targets.concat(collection.id);
      if (NC.ui.renderLanguages) NC.ui.renderLanguages();
      return true;
    },

    async setTargets(ids) {
      if (!this.project || !this.lib) return;
      const clean = [];
      for (const id of (ids || [])) {
        if (this.lib.collections[id] && !clean.includes(id)) clean.push(id);
        if (clean.length >= 2) break;
      }
      this.project.targets = clean;
      this.applyTargetSettings();
      this.dockLanguage = null;
      await this.saveNow({ force: true });
      NC.ui.renderLanguages();
      NC.ui.renderLibrary();
      NC.ui.refresh();
      NC.canvas.render();
      const names = clean.map(id => this.lib.collections[id].languageLabel).join(' + ');
      U.toast(clean.length ? 'Compiling to ' + names : 'No target language chosen yet', 'ok');
    },

    async toggleTarget(collectionId) {
      if (!this.project) return;
      const ids = Array.isArray(this.project.targets) ? this.project.targets.slice() : [];
      const at = ids.indexOf(collectionId);
      if (at >= 0) ids.splice(at, 1);
      else if (ids.length >= 2) {
        U.toast('A project compiles to two languages at most. Turn one off first.', 'warn', 3600);
        return;
      } else ids.push(collectionId);
      await this.setTargets(ids);
    },

    /* Counterpart problems for the node badge (dual-language projects). */
    counterpartIssues(nodeId) {
      if (!this.project || !this.graph || !this.lib) return [];
      const targets = Array.isArray(this.project.targets) ? this.project.targets : [];
      if (targets.length < 2) return [];
      const node = M.nodeById(this.graph, nodeId);
      if (!node) return [];
      const own = M.resolveRef(this.lib, node.snippet);
      if (!own) return [];
      const issues = [];
      for (const cid of targets) {
        const col = this.lib.collections[cid];
        if (!col || col.id === own.collection.id) continue;
        const hit = this.lib.byRef[col.id + '/' + own.def.id];
        if (!hit) issues.push(col.languageLabel + ': no counterpart');
        else if (!M.sameShape(own.def, hit.def)) issues.push(col.languageLabel + ': pins differ');
      }
      return issues;
    },

    /* Functions defined in the current graph, offered as callable nodes. */
    functionEntries() {
      if (!this.graph || !this.lib) return [];
      const out = [];
      for (const node of this.graph.nodes) {
        const hit = M.resolveRef(this.lib, node.snippet);
        if (!hit || hit.def.scope !== 'function') continue;
        const name = M.fieldValue(node, hit.def, 'name') || hit.def.label;
        out.push({ node, def: hit.def, collection: hit.collection, name });
      }
      return out;
    },

    addCallNode(fnNodeId) {
      if (!this.graph || !this.lib) return;
      const fnNode = M.nodeById(this.graph, fnNodeId);
      const hit = fnNode && M.resolveRef(this.lib, fnNode.snippet);
      if (!hit) { U.toast('That function is gone.', 'warn'); return; }
      const name = M.fieldValue(fnNode, hit.def, 'name') || hit.def.label;
      if (!this.ensureTarget(hit.collection)) return;
      const targets = this.targetCollections();
      const col = targets.find(c => c.id === hit.collection.id) || targets[0] || hit.collection;
      const ref = col.id + '/call';
      if (!this.lib.byRef[ref]) {
        U.toast(col.name + ' has no "call" node to wire this function into.', 'warn', 3600);
        return;
      }
      const p = NC.canvas.lastPointerGraph() || this.centerGraphPoint();
      this.pushHistory();
      const node = M.addNode(this.graph, this.lib, ref, p.x - 30, p.y - 20, { callee: name, args: '' });
      this.selection = new Set([node.id]);
      this.markChanged();
      U.toast('Call to ' + name + '()', 'ok', 1600);
    },

    addNodeAtPointer(ref) {
      if (!this.graph || !this.lib) return;
      const hit = M.resolveRef(this.lib, ref);
      if (!hit) return;
      if (!this.ensureTarget(hit.collection)) return;
      const p = NC.canvas.lastPointerGraph() || this.centerGraphPoint();
      this.pushHistory();
      const node = this.addNode(ref, p.x - 30, p.y - 18, true);
      this.markChanged();
      return node;
    },

    /* ---------- projects ---------- */
    async refreshProjects() {
      this.projects = await NC.store.listProjects();
      if (!this.project) NC.ui.refresh();
    },

    async createProject(opts) {
      const base = U.slugify(opts.name, 'project');
      let id = base, i = 2;
      while (await NC.fs.exists('projects/' + id)) id = base + '-' + i++;
      const now = new Date().toISOString();
      const project = {
        format: 'nodecode-project/1',
        id,
        name: opts.name || 'Untitled Project',
        language: opts.language || 'any',
        languageLabel: opts.languageLabel || (opts.targets && opts.targets.length ? '' : (opts.language ? M.languageLabel(opts.language) : 'No language yet')),
        extension: String(opts.extension || 'txt').replace(/^\./, '').toLowerCase() || 'txt',
        indent: opts.indent || '2',
        comment: typeof opts.comment === 'string' ? opts.comment : '//',
        emptyBody: typeof opts.emptyBody === 'string' ? opts.emptyBody : '',
        targets: Array.isArray(opts.targets) ? opts.targets.filter(Boolean).slice(0, 2) : [],
        graphs: ['main'],
        activeGraph: 'main',
        createdAt: now,
        updatedAt: now,
        selected: {}
      };
      if (project.targets.length) this.applyTargetSettings(project);

      let graph;
      if (opts.demo && NC.DEMO_GRAPH && this.lib && this.lib.collections['js-core']) {
        graph = M.hydrateGraph(U.deepClone(NC.DEMO_GRAPH), 'main');
        graph.view = { x: 70, y: 40, zoom: 0.9 };
      } else {
        graph = M.newGraph('main');
        graph.view = { x: 90, y: 80, zoom: 1 };
      }

      this.project = project;
      this.graph = graph;
      this.selection.clear();
      this.selectedEdge = null;
      this.history = [];
      this.future = [];
      this.dirtyGraphs.clear();
      this._externalEdit = false;
      this._fnSig = null;

      await NC.store.saveProject(project);
      await this.saveNow({ force: true });
      await this.refreshProjects();
      this.afterProjectOpen({ fit: true });
      U.toast('Project created in ' + NC.fs.mode.toUpperCase() + ' storage', 'ok');
    },

    async openProject(id) {
      if (this.project && this.project.id === id) return;
      await this.flush();
      const project = await NC.store.loadProject(id);
      if (!project) { U.toast('Project "' + id + '" was not found.', 'err'); await this.refreshProjects(); return; }
      if (!Array.isArray(project.graphs) || !project.graphs.length) project.graphs = ['main'];
      if (!project.selected || typeof project.selected !== 'object') project.selected = {};
      this.project = project;
      this.selection.clear();
      this.selectedEdge = null;
      this.history = [];
      this.future = [];
      this.dirtyGraphs.clear();
      this._externalEdit = false;
      this._fnSig = null;
      const name = project.graphs.includes(project.activeGraph) ? project.activeGraph : project.graphs[0];
      await this.loadGraphInternal(name, { fit: true });
      project.activeGraph = name;
      if (this.inferTargets()) this.applyTargetSettings(project);
      await NC.store.saveProject(project);
      this.afterProjectOpen({ fit: true });
    },

    afterProjectOpen(opts) {
      NC.ui.setCodeOpen(window.innerWidth > 900);
      NC.ui.refresh();
      NC.canvas.render();
      NC.canvas.applyView();
      if (opts && opts.fit) setTimeout(() => NC.canvas.fit(), 30);
      if (window.innerWidth <= 900) document.getElementById('app').classList.remove('sidebar-open');
    },

    async loadGraphInternal(name, opts) {
      let ir = null;
      try { ir = await NC.store.loadGraph(this.project.id, name); } catch (e) { console.warn(e); }
      const graph = ir ? M.hydrateGraph(ir, name) : M.newGraph(name);
      graph.name = name;
      this.graph = graph;
      this.selection.clear();
      this.selectedEdge = null;
      this._externalEdit = false;
      this._fnSig = null;
      this.history = [];
      this.future = [];
      NC.canvas.render();
      NC.ui.refresh();
      await this.saveNow();
      if (opts && opts.fit) setTimeout(() => NC.canvas.fit(), 20);
    },

    async setGraph(name) {
      if (!this.project || !this.graph || this.graph.name === name) return;
      await this.flush();
      this.project.activeGraph = name;
      await NC.store.saveProject(this.project);
      await this.loadGraphInternal(name, { fit: false });
      // saved viewport from IR is applied by render
      NC.ui.renderTabs();
      NC.ui.renderFiles();
    },

    async createGraph(label) {
      if (!this.project) return;
      const name = M.uniqueGraphName(this.project, label);
      this.project.graphs.push(name);
      this.project.activeGraph = name;
      await NC.store.saveProject(this.project);
      const graph = M.newGraph(name);
      this.graph = graph;
      this.selection.clear();
      this.history = [];
      this.future = [];
      NC.canvas.render();
      await this.saveNow({ force: true });
      NC.ui.refresh();
      setTimeout(() => NC.canvas.fit(), 20);
      U.toast('Created nodecode_ir/' + name + '.json');
    },

    /* Every src/ file a graph may own, one per target language. */
    graphSourcePaths(name, ir) {
      const outs = this.targetCollections().map(col => ({ extension: col.extension, language: col.language }));
      if (!outs.length && this.project) outs.push({ extension: this.project.extension || 'txt' });
      const out = this.outputPaths(name, outs);
      const recorded = ir && ir.output && Array.isArray(ir.output.targets) ? ir.output.targets : [];
      for (const t of recorded) {
        if (t && t.path && !out.includes(t.path)) out.push(t.path);
      }
      return out;
    },

    async renameGraph(oldName, label) {
      if (!this.project) return;
      const name = M.uniqueGraphName({ graphs: this.project.graphs.filter(g => g !== oldName) }, label);
      if (name === oldName) return;
      await this.flush();
      const ir = await NC.store.loadGraph(this.project.id, oldName);
      if (ir) {
        await NC.store.saveGraph(this.project.id, name, { ...ir, graph: name });
      }
      for (const rel of this.graphSourcePaths(oldName, ir)) {
        const src = await NC.fs.read(NC.store.P.projectDir(this.project.id) + '/' + rel);
        if (src == null) continue;
        const next = 'src/' + name + rel.slice(('src/' + oldName).length);
        await NC.fs.write(NC.store.P.projectDir(this.project.id) + '/' + next, src);
        await NC.fs.remove(NC.store.P.projectDir(this.project.id) + '/' + rel);
      }
      await NC.fs.remove('projects/' + this.project.id + '/nodecode_ir/' + oldName + '.json');
      this.project.graphs = this.project.graphs.map(g => g === oldName ? name : g);
      if (this.project.activeGraph === oldName) this.project.activeGraph = name;
      if (this.graph && this.graph.name === oldName) {
        this.graph.name = name;
        if (this.graph.output) this.graph.output.path = this.graphSourcePaths(name, ir)[0];
      }
      await NC.store.saveProject(this.project);
      NC.ui.refresh();
      await this.saveNow({ force: true });
      U.toast('Renamed to ' + name, 'ok');
    },

    async deleteGraph(name) {
      if (!this.project || this.project.graphs.length <= 1) return;
      const ok = await NC.ui.confirm({
        title: 'Delete graph',
        message: 'Delete nodecode_ir/' + name + '.json and its generated code files? This cannot be undone.',
        confirmLabel: 'Delete', danger: true
      });
      if (!ok) return;
      await this.flush();
      const ir = await NC.store.loadGraph(this.project.id, name);
      this.project.graphs = this.project.graphs.filter(g => g !== name);
      await NC.fs.remove('projects/' + this.project.id + '/nodecode_ir/' + name + '.json');
      for (const rel of this.graphSourcePaths(name, ir)) {
        await NC.fs.remove(NC.store.P.projectDir(this.project.id) + '/' + rel);
      }
      if (this.project.activeGraph === name) this.project.activeGraph = this.project.graphs[0];
      await NC.store.saveProject(this.project);
      if (this.graph && this.graph.name === name) {
        await this.loadGraphInternal(this.project.activeGraph, { fit: true });
      }
      NC.ui.refresh();
      U.toast('Deleted ' + name);
    },

    async duplicateGraph(name) {
      if (!this.project) return;
      await this.flush();
      const ir = await NC.store.loadGraph(this.project.id, name);
      if (!ir) return;
      const newName = M.uniqueGraphName(this.project, name + '-copy');
      const graph = M.hydrateGraph({ ...ir, graph: newName }, newName);
      graph.output = null;
      graph.codeOverride = false;
      const idx = this.project.graphs.indexOf(name);
      this.project.graphs.splice(idx + 1, 0, newName);
      this.project.activeGraph = newName;
      this.graph = graph;
      this.selection.clear();
      this.history = [];
      this.future = [];
      await NC.store.saveProject(this.project);
      NC.canvas.render();
      await this.saveNow({ force: true });
      NC.ui.refresh();
      setTimeout(() => NC.canvas.fit(), 20);
      U.toast('Duplicated to ' + newName, 'ok');
    },

    async deleteProject(id) {
      const target = id || (this.project && this.project.id);
      if (!target) return;
      await NC.store.deleteProject(target);
      if (this.project && this.project.id === target) {
        this.project = null;
        this.graph = null;
        this.codeInfo = null;
        this.selection.clear();
        this.selectedEdge = null;
        this.history = [];
        this.future = [];
        NC.canvas.clear();
      }
      await this.refreshProjects();
      NC.ui.refresh();
      U.toast('Project deleted');
    },

    /* ---------- output / dual source ---------- */
    outputPath(name) {
      return 'src/' + name + '.' + ((this.project && this.project.extension) || 'txt');
    },

    outputPaths(name, outputs) {
      const list = outputs && outputs.length ? outputs : [{ extension: this.project && this.project.extension }];
      const used = new Set();
      return list.map(o => {
        const ext = String(o.extension || (this.project && this.project.extension) || 'txt').replace(/^\./, '') || 'txt';
        let path = 'src/' + name + '.' + ext;
        if (used.has(path)) path = 'src/' + name + '.' + (o.language || 'lang') + '.' + ext;
        used.add(path);
        return path;
      });
    },

    activeOutput() {
      const info = this.codeInfo;
      if (!info) return null;
      const list = info.outputs || [];
      if (!list.length) return info;
      const key = this.dockLanguage;
      return list.find(o => (o.collectionId || o.language) === key) ||
        list.find(o => o.language === key) ||
        list[0];
    },

    /* Saves are serialized: every call queues behind the previous one and resolves
       only after its own write has finished, so callers can await a real save. */
    saveNow(opts) {
      if (!this.project || !this.graph) return Promise.resolve();
      const step = () => this._saveOnce(opts || {});
      const run = (this._saveChain || Promise.resolve()).then(step, step);
      this._saveChain = run.then(() => {}, () => {});
      return run;
    },

    async _saveOnce(opts) {
      if (!this.project || !this.graph) return;
      this._saving = true;
      this.setSaveState('saving', 'Saving…');
      const p = this.project, g = this.graph;
      try {
        const compiled = C.compile(g, this.lib, p);
        const prevTargets = g.output && Array.isArray(g.output.targets) ? g.output.targets : [];
        const paths = this.outputPaths(g.name, compiled.outputs);
        const infos = [];
        const nextTargets = [];
        let anyStale = false;

        for (let i = 0; i < compiled.outputs.length; i++) {
          const out = compiled.outputs[i];
          const path = paths[i];
          const abs = NC.store.P.projectDir(p.id) + '/' + path;
          const prev = prevTargets.find(t => t.path === path) ||
            prevTargets.find(t => (out.collectionId ? t.collection === out.collectionId : !t.collection));
          const actual = await NC.fs.read(abs);
          let display = out.code;
          let stale = false;
          let actualText = actual;
          let hash = prev && prev.hash;

          if (g.codeOverride) {
            display = actual != null ? actual : out.code;
            hash = actual != null ? 'fnv1a64:' + U.fnv1a64(actual) : hash;
          } else if (out.errors.length) {
            // never overwrite a file this language cannot compile cleanly
            display = actual != null ? actual : out.code;
            actualText = actual;
          } else if (actual == null || opts.force) {
            if (actual !== out.code) {
              await NC.fs.write(abs, out.code);
              actualText = out.code;
            }
            hash = 'fnv1a64:' + U.fnv1a64(out.code);
            this._externalEdit = false;
          } else if (actual !== out.code) {
            const actualHash = 'fnv1a64:' + U.fnv1a64(actual);
            if (prev && prev.hash && prev.hash !== actualHash) {
              stale = true;
              display = actual;
            } else {
              await NC.fs.write(abs, out.code);
              actualText = out.code;
              hash = 'fnv1a64:' + U.fnv1a64(out.code);
            }
          } else if (!hash) {
            hash = 'fnv1a64:' + U.fnv1a64(out.code);
          }

          if (stale) anyStale = true;
          const info = {
            language: out.language,
            languageLabel: out.languageLabel,
            collectionId: out.collectionId,
            extension: out.extension,
            path,
            expected: out.code,
            actual: actualText,
            displayText: display,
            errors: out.errors,
            warnings: out.warnings,
            stale,
            override: !!g.codeOverride,
            hash
          };
          infos.push(info);
          nextTargets.push({
            collection: out.collectionId || null,
            language: out.language,
            languageLabel: out.languageLabel,
            extension: out.extension,
            path,
            hash: hash || null,
            generatedAt: new Date().toISOString()
          });
        }

        const legacyOutputPath = g.output && g.output.path;
        const primary = infos[0];
        g.output = {
          path: primary.path,
          hash: primary.hash,
          generatedAt: new Date().toISOString(),
          targets: nextTargets
        };

        /* When the target languages change, old generated files for this graph
           are no longer part of the output and should not linger. */
        const keep = new Set(paths);
        const obsolete = prevTargets
          .map(t => t && t.path)
          .filter(p => p && !keep.has(p));
        if (legacyOutputPath && !keep.has(legacyOutputPath)) obsolete.push(legacyOutputPath);
        if (g.name && obsolete.length) {
          const dir = NC.store.P.projectDir(p.id);
          for (const rel of new Set(obsolete)) await NC.fs.remove(dir + '/' + rel);
        }

        const ir = M.serializeGraph(g, p);
        await NC.store.saveGraph(p.id, g.name, ir);
        p.updatedAt = new Date().toISOString();
        await NC.store.saveProject(p);

        this.codeInfo = {
          path: primary.path,
          expected: primary.expected,
          actual: primary.actual,
          displayText: primary.displayText,
          errors: primary.errors,
          allErrors: infos.reduce((acc, o) => acc.concat(o.errors), []),
          warnings: primary.warnings,
          stale: anyStale,
          override: !!g.codeOverride,
          hash: primary.hash,
          language: primary.language,
          outputs: infos
        };
        this.dirtyGraphs.delete(g.name);
        this.setSaveState('saved', 'Saved');
        NC.ui.renderTabs();
        NC.ui.refreshCode();
        const entry = this.projects.find(x => x.id === p.id);
        if (entry) { entry.updatedAt = p.updatedAt; entry.graphs = p.graphs.slice(); }
      } catch (err) {
        console.error('[save]', err);
        this.setSaveState('error', 'Error');
        U.toast('Save failed: ' + err.message, 'err', 5000);
      }
      this._saving = false;
    },

    scheduleSave(quiet) {
      if (!this.project || !this.graph) return;
      if (!quiet) this.setSaveState('saving', 'Unsaved');
      clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(() => {
        this._saveTimer = null;
        this.saveNow();
      }, 700);
    },

    async flush() {
      if (this._saveTimer) { clearTimeout(this._saveTimer); this._saveTimer = null; }
      if (this.project && this.graph) await this.saveNow();
    },

    async rebuildCode() {
      if (!this.project || !this.graph) return;
      this.graph.codeOverride = false;
      this._externalEdit = false;
      await this.saveNow({ force: true });
      NC.ui.refreshCode();
      U.toast('Code regenerated from the graph', 'ok');
    },

    async adoptCode() {
      if (!this.project || !this.graph) return;
      const infos = this.codeInfo && this.codeInfo.outputs && this.codeInfo.outputs.length
        ? this.codeInfo.outputs
        : [{ path: this.outputPath(this.graph.name), language: this.project.language, extension: this.project.extension, collectionId: null }];
      const targets = [];
      for (const info of infos) {
        const actual = await NC.fs.read(NC.store.P.projectDir(this.project.id) + '/' + info.path);
        if (actual == null) continue;
        targets.push({
          collection: info.collectionId || null,
          language: info.language,
          languageLabel: info.languageLabel,
          extension: info.extension,
          path: info.path,
          hash: 'fnv1a64:' + U.fnv1a64(actual),
          generatedAt: new Date().toISOString()
        });
      }
      if (!targets.length) { U.toast('No code file to keep.', 'warn'); return; }
      this.graph.codeOverride = true;
      this._externalEdit = false;
      this.graph.output = {
        path: targets[0].path,
        hash: targets[0].hash,
        generatedAt: new Date().toISOString(),
        targets
      };
      await this.saveNow();
      NC.ui.refreshCode();
      U.toast('Keeping the edited code; graph output is paused', 'ok');
    },

    showDiff() {
      const info = this.activeOutput();
      if (!info) return;
      if (info.actual == null) { U.toast('There is no code file to compare yet.', 'warn'); return; }
      NC.ui.showDiff(info.expected, info.actual, info.path);
    },

    currentCodeText() {
      const info = this.activeOutput();
      if (!info) return '';
      return info.displayText != null ? info.displayText : (info.expected || '');
    },

    /* ---------- graph mutations ---------- */
    pushHistory() {
      if (!this.graph) return;
      this.history.push(JSON.stringify({ nodes: this.graph.nodes, edges: this.graph.edges }));
      if (this.history.length > 90) this.history.shift();
      this.future.length = 0;
      this._pendingSnap = null;
    },

    applySnapshot(str) {
      const snap = JSON.parse(str);
      this.graph.nodes = snap.nodes;
      this.graph.edges = snap.edges;
      this.selection.clear();
      this.selectedEdge = null;
      NC.canvas.render();
      this.markChanged({ code: true, render: false });
    },

    undo() {
      if (!this.history.length) { U.toast('Nothing to undo', 'warn', 1200); return; }
      this.future.push(JSON.stringify({ nodes: this.graph.nodes, edges: this.graph.edges }));
      this.applySnapshot(this.history.pop());
    },

    redo() {
      if (!this.future.length) { U.toast('Nothing to redo', 'warn', 1200); return; }
      this.history.push(JSON.stringify({ nodes: this.graph.nodes, edges: this.graph.edges }));
      this.applySnapshot(this.future.pop());
    },

    markChanged(opts) {
      if (!this.graph) return;
      this.dirtyGraphs.add(this.graph.name);
      this.setSaveState('saving', 'Unsaved');
      if (!opts || opts.render !== false) NC.canvas.render();
      if (!opts || opts.code !== false) this.scheduleSave();
      NC.ui.renderTabs();
      this.syncFunctions();
    },

    /* Keep the "Functions in this graph" list in step without rebuilding the
       whole sidebar on every drag. */
    syncFunctions() {
      if (!this.project || !this.lib || !this.graph) return;
      const sig = this.functionEntries().map(e => e.node.id + ':' + e.name).join('|');
      if (this._fnSig === null) { this._fnSig = sig; return; }
      if (this._fnSig === sig) return;
      this._fnSig = sig;
      NC.ui.renderLibrary();
    },

    centerGraphPoint() {
      const r = document.getElementById('viewport').getBoundingClientRect();
      const v = this.graph ? this.graph.view : { x: 0, y: 0, zoom: 1 };
      return {
        x: (r.width / 2 - v.x) / v.zoom - 100,
        y: (r.height / 2 - v.y) / v.zoom - 40
      };
    },

    nodeLabel(node) {
      const hit = M.resolveRef(this.lib, node.snippet);
      return node.label || (hit ? hit.def.label : node.snippet);
    },

    select(id) {
      this.selection.clear();
      if (id) this.selection.add(id);
      this.selectedEdge = null;
      NC.canvas.selectionChanged();
    },

    clearSelection() {
      this.selection.clear();
      this.selectedEdge = null;
      NC.canvas.selectionChanged();
      NC.canvas.drawWires();
    },

    selectionChanged() {
      NC.canvas.selectionChanged();
    },

    notifySelection() { /* reserved for a status readout */ },

    selectEdge(id) {
      this.selectedEdge = id;
      this.selection.clear();
      NC.canvas.selectionChanged();
      NC.canvas.drawWires();
    },

    deleteEdge(id) {
      if (!this.graph) return;
      this.pushHistory();
      M.removeEdge(this.graph, id);
      if (this.selectedEdge === id) this.selectedEdge = null;
      this.markChanged({ code: true, render: false });
      NC.canvas.drawWires();
      NC.canvas.updateStats();
    },

    deleteSelection() {
      if (!this.graph) return;
      if (this.selectedEdge) { this.deleteEdge(this.selectedEdge); return; }
      if (!this.selection.size) return;
      this.pushHistory();
      M.removeNodes(this.graph, [...this.selection]);
      this.selection.clear();
      this.markChanged();
    },

    duplicateSelection() {
      if (!this.graph || !this.selection.size) return;
      const nodes = this.graph.nodes.filter(n => this.selection.has(n.id));
      const edges = this.graph.edges.filter(e => this.selection.has(e.from.node) && this.selection.has(e.to.node));
      this.clipboard = { nodes: U.deepClone(nodes), edges: U.deepClone(edges) };
      this.pasteClipboard();
    },

    copySelection() {
      if (!this.graph || !this.selection.size) return;
      const nodes = this.graph.nodes.filter(n => this.selection.has(n.id));
      const edges = this.graph.edges.filter(e => this.selection.has(e.from.node) && this.selection.has(e.to.node));
      this.clipboard = { nodes: U.deepClone(nodes), edges: U.deepClone(edges) };
      U.toast(nodes.length + ' node' + (nodes.length === 1 ? '' : 's') + ' copied', 'ok', 1400);
    },

    pasteClipboard() {
      if (!this.graph) return;
      if (!this.clipboard || !this.clipboard.nodes.length) { U.toast('Clipboard is empty', 'warn', 1400); return; }
      this.pushHistory();
      const idMap = new Map();
      const offset = 42;
      for (const src of this.clipboard.nodes) {
        const copy = {
          id: U.uid('n'),
          snippet: src.snippet,
          x: Math.round(src.x + offset),
          y: Math.round(src.y + offset),
          values: U.deepClone(src.values || {}),
          label: src.label || ''
        };
        idMap.set(src.id, copy.id);
        this.graph.nodes.push(copy);
      }
      for (const e of this.clipboard.edges) {
        const from = idMap.get(e.from.node), to = idMap.get(e.to.node);
        if (!from || !to) continue;
        this.graph.edges.push({
          id: U.uid('e'),
          from: { node: from, pin: e.from.pin },
          to: { node: to, pin: e.to.pin }
        });
      }
      this.selection = new Set(idMap.values());
      this.selectedEdge = null;
      this.markChanged();
      U.toast('Pasted ' + idMap.size + ' node' + (idMap.size === 1 ? '' : 's'), 'ok', 1400);
    },

    addNode(ref, x, y, select) {
      if (!this.graph) return null;
      const node = M.addNode(this.graph, this.lib, ref, x, y);
      if (select !== false) {
        this.selection = new Set([node.id]);
        this.selectedEdge = null;
      }
      return node;
    },

    addNodeFromPalette(ref) {
      if (!this.graph) return;
      const hit = M.resolveRef(this.lib, ref);
      if (hit && !this.ensureTarget(hit.collection)) return;
      const c = this.centerGraphPoint();
      this._addCount = (this._addCount + 1) % 7;
      const off = this._addCount * 18;
      this.pushHistory();
      const node = this.addNode(ref, c.x + off, c.y + off);
      this.markChanged();
      if (node) NC.canvas.focusNode(node.id, 100);
    },

    addNodeInteractive(ref, connectFrom, graphX, graphY) {
      if (!this.graph) return;
      const hit = M.resolveRef(this.lib, ref);
      if (hit && !this.ensureTarget(hit.collection)) return;
      let x = graphX, y = graphY;
      if (x == null || y == null) {
        if (connectFrom) {
          const p = NC.canvas.pinGraphPos(connectFrom.node, connectFrom.pin, connectFrom.dir);
          if (p) {
            x = p.x + (connectFrom.dir === 'out' ? 210 : -300);
            y = p.y - 26;
          }
        }
        if (x == null) {
          const c = this.centerGraphPoint();
          this._addCount = (this._addCount + 1) % 7;
          x = c.x + this._addCount * 18;
          y = c.y + this._addCount * 18;
        }
      }
      this.pushHistory();
      const node = this.addNode(ref, x, y, true);
      let connected = false;
      if (connectFrom && node) connected = this.connectNodeTo(node, connectFrom, true);
      this.markChanged();
      if (!connected && connectFrom) U.toast('Node added, but no compatible pin was found.', 'warn');
      return node;
    },

    connectNodeTo(node, connectFrom, silent) {
      if (!this.graph) return false;
      const hit = M.resolveRef(this.lib, node.snippet);
      if (!hit) return false;
      const def = hit.def;
      const candidates = M.pinsFor(def).filter(p => p.dir !== connectFrom.dir && p.kind === connectFrom.kind);
      const scored = candidates.map(p => {
        let from, to;
        if (connectFrom.dir === 'out') {
          from = connectFrom;
          to = { node: node.id, pin: p.key, dir: 'in', kind: p.kind, type: p.type };
        } else {
          from = { node: node.id, pin: p.key, dir: 'out', kind: p.kind, type: p.type };
          to = connectFrom;
        }
        return { p, from, to, res: M.canConnect(this.graph, this.lib, from, to) };
      }).filter(x => x.res.ok);
      if (!scored.length) {
        if (!silent) U.toast('No compatible pin on this node.', 'warn');
        return false;
      }
      scored.sort((a, b) => {
        const at = a.p.type === connectFrom.type ? 0 : 1;
        const bt = b.p.type === connectFrom.type ? 0 : 1;
        return at - bt;
      });
      const pick = scored[0];
      M.connect(this.graph, pick.from, pick.to, pick.res.replace);
      return true;
    },

    connect(from, to) {
      if (!this.graph) return;
      const res = M.canConnect(this.graph, this.lib, from, to);
      if (!res.ok) { U.toast(res.reason || 'Cannot connect', 'warn'); return false; }
      this.pushHistory();
      M.connect(this.graph, from, to, res.replace);
      this.markChanged({ code: true, render: false });
      NC.canvas.measurePins();
      NC.canvas.drawWires();
      NC.canvas.updateStats();
      return true;
    },

    disconnectNode(id) {
      if (!this.graph) return;
      this.pushHistory();
      this.graph.edges = this.graph.edges.filter(e => e.from.node !== id && e.to.node !== id);
      this.markChanged({ code: true, render: false });
      NC.canvas.drawWires();
      NC.canvas.updateStats();
    },

    /* field edits */
    beginFieldEdit(nodeId, name) {
      if (!this.graph) return;
      this._pendingSnap = JSON.stringify({ nodes: this.graph.nodes, edges: this.graph.edges });
      this._editKey = nodeId + ':' + name;
    },

    setFieldValue(nodeId, name, value) {
      const node = this.graph && M.nodeById(this.graph, nodeId);
      if (!node) return;
      if (this._pendingSnap) {
        this.history.push(this._pendingSnap);
        if (this.history.length > 90) this.history.shift();
        this.future.length = 0;
        this._pendingSnap = null;
      }
      M.setFieldValue(node, name, value);
      this.dirtyGraphs.add(this.graph.name);
      this.setSaveState('saving', 'Unsaved');
      this.scheduleSave();
      NC.canvas.drawWires();
      this.syncFunctions();
    },

    /* node / snippet helpers */
    async renameNode(id) {
      const node = this.graph && M.nodeById(this.graph, id);
      if (!node) return;
      const hit = M.resolveRef(this.lib, node.snippet);
      const value = await NC.ui.prompt({
        title: 'Rename node',
        label: 'Label',
        value: node.label || '',
        placeholder: hit ? hit.def.label : node.snippet,
        hint: 'Leave empty to use the snippet label.'
      });
      if (value == null) return;
      this.pushHistory();
      node.label = value.trim();
      this.markChanged();
    },

    addAfter(id) {
      const node = this.graph && M.nodeById(this.graph, id);
      if (!node) return;
      const hit = M.resolveRef(this.lib, node.snippet);
      if (!hit || hit.def.noExecOut) { U.toast('This node has no exec output.', 'warn'); return; }
      const el = document.querySelector('.node[data-id="' + String(id).replace(/["\\]/g, '\\$&') + '"]');
      const r = el ? el.getBoundingClientRect() : document.getElementById('viewport').getBoundingClientRect();
      NC.ui.quickAdd({
        x: r.left + r.width + 24,
        y: r.top,
        graphX: node.x + (el ? el.offsetWidth : 220) + 70,
        graphY: node.y,
        connectFrom: { node: id, pin: 'exec', dir: 'out', kind: 'exec', type: 'exec' }
      });
    },

    openQuickAddAtNode(nodeId, slot, ev) {
      const node = this.graph && M.nodeById(this.graph, nodeId);
      const r = document.getElementById('viewport').getBoundingClientRect();
      NC.ui.quickAdd({
        x: ev && ev.clientX ? ev.clientX : r.left + r.width / 2,
        y: ev && ev.clientY ? ev.clientY : r.top + 100,
        graphX: node ? node.x + 250 : undefined,
        graphY: node ? node.y + 150 : undefined,
        connectFrom: { node: nodeId, pin: 'body:' + slot, dir: 'out', kind: 'exec', type: 'exec' }
      });
    },

    /* ---------- sidebar selection ---------- */
    toggleSnippet(collId, nodeId) {
      if (!this.project) return;
      const col = this.lib.collections[collId];
      if (!col) return;
      const all = col.nodes.map(n => n.id);
      let list = this.project.selected[collId];
      if (!Array.isArray(list)) list = all.slice();
      if (list.includes(nodeId)) list = list.filter(x => x !== nodeId);
      else list.push(nodeId);
      if (list.length === all.length) delete this.project.selected[collId];
      else this.project.selected[collId] = list;
      this.scheduleSave();
      NC.ui.renderLibrary();
      NC.ui.renderPalette();
      if (!list.includes(nodeId)) {
        const used = this.graph && this.graph.nodes.some(n => n.snippet === collId + '/' + nodeId);
        if (used) U.toast('Disabled a node that is used in this graph — it will report an error until re-enabled.', 'warn', 3600);
      }
    },

    /* ---------- import / export ---------- */
    async importCollection(text, filename) {
      let raw;
      try { raw = JSON.parse(text); } catch (e) { throw new Error('Not valid JSON'); }
      raw.id = raw.id || U.slugify(String(filename || '').replace(/\.json$/i, ''), 'collection');
      raw.id = U.slugify(raw.id, 'collection');
      if (!raw.name) raw.name = raw.id;
      const norm = M.normalizeCollection(raw);
      if (!norm.collection) throw new Error(norm.errors[0] || 'Invalid collection');
      if (this.lib.collections[norm.collection.id]) {
        const ok = await NC.ui.confirm({
          title: 'Replace collection',
          message: 'A collection with id "' + norm.collection.id + '" already exists. Replace library/' + norm.collection.id + '.json?',
          confirmLabel: 'Replace', danger: true
        });
        if (!ok) return;
      }
      await NC.store.saveCollection(raw);
      await this.loadLibrary();
      NC.ui.refresh();
      const warn = norm.errors.length ? ' · ' + norm.errors.length + ' warning' + (norm.errors.length === 1 ? '' : 's') : '';
      U.toast('Imported ' + norm.collection.name + ' (' + norm.collection.nodes.length + ' nodes)' + warn, warn ? 'warn' : 'ok', 3600);
    },

    async exportProject(id) {
      let target = this.project;
      if (id && (!this.project || id !== this.project.id)) target = await NC.store.loadProject(id);
      if (!target) { U.toast('Open or pick a project to export.', 'warn'); return; }
      if (this.project && target.id === this.project.id) await this.flush();
      try {
        const files = await NC.store.exportEntries(target);
        files.push({
          path: target.id + '/README.txt',
          text: 'NodeCode Studio project: ' + target.name + '\n\n' +
            'project.json      settings, graph list, enabled snippets\n' +
            'nodecode_ir/*.json  graph IR (nodes, edges, output hash)\n' +
            'src/*.' + target.extension + '           generated / adoptable code\n' +
            'library/*.json    snippet collections used by the graphs\n\n' +
            'Each IR file records the FNV-1a hash of its output; opening the project in\n' +
            'NodeCode Studio compares that hash with src/ and offers a diff when they differ.\n'
        });
        const blob = U.zipStore(files);
        const res = await U.shareOrDownload(target.id + '.zip', blob);
        if (res === 'shared') U.toast('Project exported', 'ok');
        else if (res === 'downloaded') U.toast('Zip downloaded — check your Downloads folder', 'ok', 3600);
      } catch (err) {
        U.toast('Export failed: ' + err.message, 'err', 5000);
      }
    }
  };

  NC.app = app;
  document.addEventListener('DOMContentLoaded', () => app.init());
  if (document.readyState !== 'loading') app.init();
})();
