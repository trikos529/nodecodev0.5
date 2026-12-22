/* NodeCode Studio v0.6 — UI shell: top tabs, sidebar, palette, code dock, menus. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const U = NC.util;
  const M = NC.model;

  const dom = {};
  const state = {
    paletteQuery: '',
    openCollections: new Set(),
    defaultsDone: false,
    lastProject: null,
    codeOpen: true,
    menu: null,
    modalClose: null
  };

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'value' && tag === 'textarea') el.value = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'aria' && typeof v === 'object') Object.entries(v).forEach(([ak, av]) => el.setAttribute('aria-' + ak, String(av)));
        else el.setAttribute(k, v);
      }
    }
    for (const child of children.flat()) {
      if (child == null || child === false) continue;
      el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return el;
  }

  function icon(id, cls) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    if (cls) svg.setAttribute('class', cls);
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#' + id);
    svg.appendChild(use);
    return svg;
  }

  function init() {
    dom.app = document.getElementById('app');
    dom.start = document.getElementById('start-screen');
    dom.tabs = document.getElementById('tabs');
    dom.mainTabs = document.getElementById('main-tabs');
    dom.crumb = document.getElementById('crumb');
    dom.files = document.getElementById('file-list');
    dom.filesCount = document.getElementById('files-count');
    dom.library = document.getElementById('library-list');
    dom.libraryCount = document.getElementById('library-count');
    dom.languages = document.getElementById('language-list');
    dom.languageCount = document.getElementById('language-count');
    dom.functionList = document.getElementById('function-list');
    dom.paletteSearch = document.getElementById('palette-search');
    dom.codeLang = document.getElementById('code-lang');
    dom.codeDock = document.getElementById('code-dock');
    dom.codePath = document.getElementById('code-path');
    dom.codeHash = document.getElementById('code-hash');
    dom.codeBanner = document.getElementById('code-banner');
    dom.codeErrors = document.getElementById('compile-errors');
    dom.codePre = document.getElementById('code-pre');
    dom.codeText = document.getElementById('code-text');
    dom.codeEditor = document.getElementById('code-editor');
    dom.codeStats = document.getElementById('code-stats');
    dom.codeFootNote = document.getElementById('code-foot-note');
    dom.saveState = document.getElementById('save-state');
    dom.layer = document.getElementById('layer');
    dom.modalRoot = document.getElementById('modal-root');
    dom.fileInput = document.getElementById('file-import');
    dom.importBtn = document.getElementById('btn-import-collection');
    dom.aiBtn = document.getElementById('btn-ai-collection');
    dom.sidebar = document.getElementById('sidebar');
    dom.viewProjects = document.getElementById('view-projects');
    dom.viewWorkspace = document.getElementById('view-workspace');
    dom.viewMaker = document.getElementById('view-maker');
    dom.tabWorkspace = document.getElementById('tab-workspace');
    dom.editBtn = document.getElementById('btn-edit-code');

    bindChrome();
  }

  function bindChrome() {
    document.getElementById('btn-add').addEventListener('click', () => openQuickAddAtCenter());
    document.getElementById('btn-fit').addEventListener('click', () => NC.canvas.fit());
    document.getElementById('btn-code').addEventListener('click', () => {
      state.codeOpen = !state.codeOpen;
      dom.codeDock.hidden = !state.codeOpen;
      dom.viewWorkspace.classList.toggle('code-open', state.codeOpen);
      if (state.codeOpen) refreshCode();
    });
    document.getElementById('btn-close-code').addEventListener('click', () => {
      state.codeOpen = false;
      dom.codeDock.hidden = true;
      dom.viewWorkspace.classList.remove('code-open');
    });
    document.getElementById('btn-export').addEventListener('click', () => NC.app.exportProject());
    document.getElementById('btn-sidebar').addEventListener('click', () => {
      dom.app.classList.toggle('sidebar-open');
    });
    document.getElementById('btn-projects').addEventListener('click', () => projectsModal());
    document.getElementById('btn-new-file').addEventListener('click', () => newFileModal());
    document.getElementById('btn-rebuild').addEventListener('click', () => NC.app.rebuildCode());
    document.getElementById('btn-copy-code').addEventListener('click', () => copyCode());
    document.getElementById('btn-download-code').addEventListener('click', () => downloadCode());
    dom.editBtn.addEventListener('click', () => {
      if (NC.app.codeEditMode) NC.app.endCodeEdit(true);
      else NC.app.beginCodeEdit();
    });
    dom.codeEditor.addEventListener('input', () => {
      NC.app.codeDraftChanged(dom.codeEditor.value);
      updateEditorStats();
    });
    dom.codeEditor.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        NC.app.endCodeEdit(true);
      }
    });
    dom.codeLang.addEventListener('change', () => {
      NC.app.dockLanguage = dom.codeLang.value || null;
      refreshCode();
    });
    dom.importBtn.addEventListener('click', () => dom.fileInput.click());
    dom.aiBtn.addEventListener('click', () => NC.ai.openDialog());
    dom.fileInput.addEventListener('change', async () => {
      const file = dom.fileInput.files && dom.fileInput.files[0];
      dom.fileInput.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        await NC.app.importCollection(text, file.name);
      } catch (err) {
        U.toast('Import failed: ' + err.message, 'err', 4200);
      }
    });
    dom.paletteSearch.addEventListener('input', () => {
      state.paletteQuery = dom.paletteSearch.value;
      renderPalette();
    });
    dom.mainTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.main-tab');
      if (!btn || btn.disabled) return;
      NC.app.setView(btn.dataset.view);
    });
    document.querySelectorAll('.sec-head[data-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const open = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      });
    });
    document.getElementById('viewport').addEventListener('pointerdown', () => {
      if (window.innerWidth <= 900) dom.app.classList.remove('sidebar-open');
    });
    window.addEventListener('resize', () => clampMenu());
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      closeMenus();
      if (state.modalClose) closeModal();
    });
  }

  /* ---------- view switching ---------- */
  function renderView() {
    const app = NC.app;
    const view = app.view || 'projects';
    dom.viewProjects.hidden = view !== 'projects';
    dom.viewWorkspace.hidden = view !== 'workspace';
    dom.viewMaker.hidden = view !== 'maker';
    dom.tabWorkspace.disabled = !app.project;
    dom.mainTabs.querySelectorAll('.main-tab').forEach(btn => {
      btn.setAttribute('aria-current', btn.dataset.view === view ? 'true' : 'false');
    });
    if (view === 'workspace' && app.graph) setTimeout(() => NC.canvas.applyView(), 0);
  }

  /* ---------- full refresh ---------- */
  function refresh() {
    const app = NC.app;
    const project = app.project;
    document.getElementById('btn-add').disabled = !project;
    document.getElementById('btn-fit').disabled = !project;
    document.getElementById('btn-export').disabled = !project;
    document.getElementById('btn-rebuild').disabled = !project;
    document.getElementById('btn-new-file').disabled = !project;
    dom.paletteSearch.disabled = false;
    renderView();

    if (!project) {
      dom.crumb.textContent = 'No project';
      dom.tabs.innerHTML = '';
      renderStart(app.projects || []);
      dom.files.innerHTML = '';
      dom.filesCount.textContent = '0';
      dom.saveState.textContent = '—';
      dom.saveState.dataset.state = 'idle';
      dom.codeDock.hidden = true;
      renderLanguages();
      renderLibrary();
      return;
    }
    dom.crumb.textContent = project.name;
    dom.crumb.title = project.id;
    renderTabs();
    renderFiles();
    renderLanguages();
    renderLibrary();
    renderSave(app.saveState);
    if (state.codeOpen) {
      dom.codeDock.hidden = false;
      dom.viewWorkspace.classList.add('code-open');
      refreshCode();
    } else {
      dom.codeDock.hidden = true;
      dom.viewWorkspace.classList.remove('code-open');
    }
  }

  function renderSave(s) {
    const v = s || { state: 'idle', label: '—' };
    dom.saveState.textContent = v.label;
    dom.saveState.dataset.state = v.state;
  }

  /* ---------- tabs / files ---------- */
  function baseName(path) {
    const parts = String(path || '').split('/');
    return parts[parts.length - 1] || path;
  }

  function irPathFor(name) {
    return 'nodecode_ir/' + M.graphBase(name) + '.json';
  }

  function renderTabs() {
    const app = NC.app;
    dom.tabs.innerHTML = '';
    if (!app.project) return;
    for (const name of app.project.graphs) {
      const tab = h('button', {
        class: 'doc-tab',
        'aria-current': app.graph && app.graph.name === name ? 'true' : 'false',
        title: name + ' · ' + irPathFor(name),
        onClick: () => NC.app.setGraph(name),
        onContextmenu: (e) => { e.preventDefault(); fileMenu(e.clientX, e.clientY, name); }
      }, icon('i-file'), h('span', { text: baseName(name) }));
      if (app.dirtyGraphs && app.dirtyGraphs.has(name)) tab.appendChild(h('span', { class: 'dirty-dot' }));
      dom.tabs.appendChild(tab);
    }
  }

  function renderFiles() {
    const app = NC.app;
    dom.files.innerHTML = '';
    if (!app.project) return;
    dom.filesCount.textContent = String(app.project.graphs.length);
    app.project.graphs.forEach((name, i) => {
      const dir = name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : '';
      const row = h('button', {
        class: 'file-row',
        'aria-current': app.graph && app.graph.name === name ? 'true' : 'false',
        title: irPathFor(name),
        onClick: () => NC.app.setGraph(name),
        onContextmenu: (e) => { e.preventDefault(); fileMenu(e.clientX, e.clientY, name); }
      }, icon('i-node'),
        h('span', {}, dir ? h('span', { class: 'muted', text: dir }) : null, h('span', { text: baseName(name) })),
        h('span', { class: 'file-meta', text: i === 0 ? 'main' : '' }));
      dom.files.appendChild(row);
    });
  }

  function fileMenu(x, y, name) {
    const isOnly = NC.app.project.graphs.length <= 1;
    menu({
      x, y,
      items: [
        { label: 'Rename graph…', onClick: () => renameGraphModal(name) },
        { label: 'Duplicate graph', onClick: () => NC.app.duplicateGraph(name) },
        { label: 'Edit node definitions…', onClick: () => NC.app.setView('maker') },
        { label: 'Delete graph', danger: true, disabled: isOnly, onClick: () => NC.app.deleteGraph(name) }
      ]
    });
  }

  /* ---------- languages + collections ---------- */
  function selectedIds(collId) {
    const app = NC.app;
    const col = app.lib && app.lib.collections[collId];
    if (!col) return [];
    const sel = app.project && app.project.selected ? app.project.selected[collId] : undefined;
    if (!Array.isArray(sel)) return col.nodes.map(n => n.id);
    return sel;
  }

  function isEnabled(collId, nodeId) {
    return selectedIds(collId).includes(nodeId);
  }

  function renderLanguages() {
    const app = NC.app;
    if (!dom.languages) return;
    dom.languages.innerHTML = '';
    const cols = app.lib ? app.lib.order.map(id => app.lib.collections[id]).filter(Boolean) : [];
    dom.languageCount.textContent = String(cols.length);
    if (!cols.length) {
      dom.languages.appendChild(h('div', { class: 'coll-empty', text: 'No language packs yet. Import a collection.' }));
      return;
    }
    const targets = app.project && Array.isArray(app.project.targets) ? app.project.targets : [];
    for (const col of cols) {
      const at = targets.indexOf(col.id);
      const row = h('button', {
        class: 'lang-row' + (at >= 0 ? ' on' : ''),
        dataset: { collection: col.id },
        title: col.description || (col.name + ' → .' + col.extension),
        onClick: () => {
          if (!NC.app.project) { U.toast('Create or open a project first.', 'warn'); return; }
          NC.app.toggleTarget(col.id);
        }
      },
        h('span', { class: 'lang-badge', style: { background: col.color }, text: String(col.languageLabel || col.language).slice(0, 2).toUpperCase() }),
        h('span', { class: 'lang-name' },
          h('b', { text: col.languageLabel || col.language }),
          h('span', { text: col.name + ' · .' + col.extension })
        ),
        at >= 0
          ? h('span', { class: 'lang-order', text: at === 0 ? 'primary' : 'second' })
          : h('span', { class: 'lang-empty', text: !NC.app.project ? '—' : targets.length >= 2 ? 'full' : 'add' })
      );
      dom.languages.appendChild(row);
    }
    const note = document.getElementById('language-note');
    if (note) {
      note.hidden = false;
      note.textContent = targets.length
        ? 'Emit: ' + targets.map(id => {
          const c = app.lib.collections[id];
          return c ? 'src/<graph>.' + c.extension : '';
        }).filter(Boolean).join(' + ')
        : 'Pick up to two language packs. The first one is primary; every graph then emits one file per target.';
    }
  }

  function ensureDefaults(cols) {
    const app = NC.app;
    const pid = app.project ? app.project.id : null;
    if (state.lastProject !== pid) {
      state.lastProject = pid;
      state.defaultsDone = false;
      state.openCollections.clear();
      state.targetSig = '';
    }
    const targets = app.project && Array.isArray(app.project.targets) ? app.project.targets : [];
    const sig = targets.join(',');
    if (state.targetSig !== sig) {
      state.targetSig = sig;
      targets.forEach(id => state.openCollections.add(id));
    }
    if (state.defaultsDone) return;
    state.defaultsDone = true;
    if (targets.length) {
      targets.forEach(id => state.openCollections.add(id));
      return;
    }
    const used = new Set();
    const graph = app.graph;
    if (graph) {
      for (const node of graph.nodes) {
        const hit = M.resolveRef(app.lib, node.snippet);
        if (hit) used.add(hit.collection.id);
      }
    }
    if (used.size) used.forEach(id => state.openCollections.add(id));
    else if (cols.length) state.openCollections.add(cols[0].id);
  }

  function renderLibrary() {
    const app = NC.app;
    dom.library.innerHTML = '';
    if (dom.functionList) dom.functionList.innerHTML = '';
    const q = state.paletteQuery.trim().toLowerCase();
    const cols = app.lib ? app.lib.order.map(id => app.lib.collections[id]).filter(Boolean) : [];
    dom.libraryCount.textContent = String(cols.length);
    if (!cols.length) {
      dom.library.appendChild(h('div', { class: 'coll-empty', text: 'No collections yet. Import a JSON collection or ask the AI for one.' }));
      return;
    }

    const fns = app.functionEntries ? app.functionEntries() : [];
    app._fnSig = fns.map(fn => fn.node.id + ':' + fn.name).join('|');
    if (fns.length && dom.functionList) {
      dom.functionList.appendChild(h('div', { class: 'fn-title', text: 'Functions in this graph' }));
      fns.forEach(fn => {
        dom.functionList.appendChild(h('button', {
          class: 'palette-item fn-call',
          title: 'Add a call to ' + fn.name + '()',
          onClick: () => NC.app.addCallNode(fn.node.id)
        },
          h('span', { class: 'np', style: { background: M.categoryColor(fn.collection, fn.def.category) } }),
          h('span', { text: 'Call ' + fn.name + '()' }),
          h('span', { class: 'meta', text: 'callable' })
        ));
      });
    }

    ensureDefaults(cols);

    let shown = 0;
    for (const col of cols) {
      const enabled = selectedIds(col.id);
      const defs = col.nodes.filter(def => !q || M.searchText(def, col).includes(q));
      if (q && !defs.length) continue;
      shown++;
      const isTarget = app.isTarget ? app.isTarget(col.id) : false;
      const open = !!q || state.openCollections.has(col.id);
      const wrap = h('div', { class: 'coll', dataset: { open: String(open) } });
      const head = h('button', {
        class: 'coll-head',
        title: 'Show or hide the nodes in ' + col.name,
        onClick: () => {
          if (q) return;
          if (open) state.openCollections.delete(col.id);
          else state.openCollections.add(col.id);
          renderLibrary();
        }
      },
        h('span', { class: 'swatch', style: { background: col.color } }),
        h('span', { text: col.name }),
        isTarget ? h('span', { class: 'target-dot', title: 'Target output .' + col.extension }) : null,
        h('span', { class: 'lang-tag', text: col.languageLabel || col.language }),
        h('span', { class: 'count', text: enabled.length + '/' + col.nodes.length }),
        icon('i-chevron', 'chev')
      );
      const body = h('div', { class: 'coll-body' });
      if (open) {
        defs.forEach(def => {
          const on = enabled.includes(def.id);
          const color = M.categoryColor(col, def.category);
          const alias = def.aliases && def.aliases.length ? def.aliases[0] : '';
          const addBtn = h('button', {
            class: 'palette-item' + (on ? '' : ' off'),
            dataset: { ref: col.id + '/' + def.id },
            title: (on ? 'Add ' : 'Enable ') + def.label + (alias ? ' (alias ' + alias + ')' : '') + ' · ' + col.id + '/' + def.id,
            onClick: () => {
              if (!NC.app.project) { U.toast('Create or open a project first.', 'warn'); return; }
              if (!on) { NC.app.toggleSnippet(col.id, def.id); return; }
              NC.app.addNodeAtPointer(col.id + '/' + def.id);
            }
          },
            h('span', { class: 'np', style: { background: color } }),
            h('span', { text: def.label }),
            alias ? h('span', { class: 'alias-chip', text: alias }) : null,
            h('span', { class: 'meta', text: def.kind === 'expression' ? 'value' : def.category })
          );
          const check = h('button', {
            class: 'row-check',
            role: 'checkbox',
            'aria-checked': on ? 'true' : 'false',
            title: on ? 'Disable in quick-add' : 'Enable in quick-add',
            onClick: (e) => { e.stopPropagation(); NC.app.toggleSnippet(col.id, def.id); }
          }, h('span', { class: 'box', text: '✓' }));
          body.appendChild(h('div', { class: 'node-row' }, addBtn, check));
        });
      }
      wrap.append(head, body);
      dom.library.appendChild(wrap);
    }
    if (q && !shown) {
      dom.library.appendChild(h('div', { class: 'palette-empty', text: 'No node matches "' + state.paletteQuery + '".' }));
    }
  }

  function renderPalette() {
    renderLibrary();
  }

  /* ---------- quick add menus ---------- */
  function openQuickAddAtCenter() {
    const r = document.getElementById('viewport').getBoundingClientRect();
    quickAdd({ x: r.left + r.width * 0.5, y: r.top + 90 });
  }

  function openQuickAddForBody(nodeId, slot) {
    const r = document.getElementById('viewport').getBoundingClientRect();
    const node = NC.app.graph && M.nodeById(NC.app.graph, nodeId);
    quickAdd({
      x: r.left + r.width * 0.5, y: r.top + 110,
      graphX: node ? node.x + 60 : undefined,
      graphY: node ? node.y + 120 : undefined,
      connectFrom: { node: nodeId, pin: 'body:' + slot, dir: 'out', kind: 'exec', type: 'exec' }
    });
  }

  function quickAdd(opts) {
    const cands = NC.app.quickAddCandidates(opts.connectFrom || null);
    if (!cands.length) {
      U.toast(opts.connectFrom ? 'No node in your library can attach there.' : 'Your library has no enabled nodes.', 'warn');
      return;
    }
    const items = [];
    cands.forEach(c => {
      const color = M.categoryColor(c.collection, c.def.category);
      const alias = c.def.aliases && c.def.aliases.length ? c.def.aliases.join(' ') : '';
      items.push({
        group: c.collection.name,
        label: c.def.label + (alias ? '  · ' + c.def.aliases[0] : ''),
        hint: c.def.kind === 'expression' ? 'value' : 'flow',
        color,
        keywords: M.searchText(c.def, c.collection) + ' ' + alias,
        onClick: () => {
          NC.app.addNodeInteractive(c.ref, opts.connectFrom || null, opts.graphX, opts.graphY);
        }
      });
    });
    menu({
      x: opts.x, y: opts.y, items, search: true, width: 320,
      searchPlaceholder: opts.connectFrom ? 'Add & connect…' : 'Add node or alias…',
      initialQuery: opts.initialQuery || '',
      emptyText: 'Nothing matches.'
    });
  }

  function canvasMenu(x, y) {
    menu({
      x, y,
      items: [
        { label: 'Add node…', hint: 'Double-click canvas', onClick: () => quickAdd({ x, y }) },
        { label: 'Paste', hint: 'Ctrl+V', onClick: () => NC.app.pasteClipboard() },
        { type: 'sep' },
        { label: 'Node Maker', onClick: () => NC.app.setView('maker') },
        { label: 'Frame graph', hint: 'F', onClick: () => NC.canvas.fit() },
        { label: 'Reset zoom', onClick: () => NC.canvas.zoomCenter(1 / (NC.app.graph.view.zoom || 1)) },
        { type: 'sep' },
        { label: 'Save now', onClick: () => NC.app.saveNow() },
        { label: 'Close menus', hint: 'Esc', onClick: () => closeMenus() }
      ]
    });
  }

  /* ---------- menu ---------- */
  function closeMenus() {
    if (!dom.layer) return;
    dom.layer.hidden = true;
    dom.layer.innerHTML = '';
    state.menu = null;
  }

  function clampMenu() {
    const m = dom.layer && dom.layer.querySelector('.menu');
    if (!m) return;
    const r = m.getBoundingClientRect();
    const pad = 8;
    let left = parseFloat(m.style.left) || 0;
    let top = parseFloat(m.style.top) || 0;
    if (r.right > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - r.width - pad);
    if (r.bottom > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - r.height - pad);
    m.style.left = left + 'px';
    m.style.top = top + 'px';
  }

  function menu(opts) {
    closeMenus();
    const layer = dom.layer;
    const m = h('div', { class: 'menu', style: { left: opts.x + 'px', top: opts.y + 'px', width: (opts.width || 230) + 'px' } });
    let items = (opts.items || []).slice();
    const searchable = !!opts.search;

    const list = h('div', { class: 'menu-list' });
    let input = null;
    if (searchable) {
      input = h('input', { type: 'search', placeholder: opts.searchPlaceholder || 'Search…', spellcheck: 'false' });
      m.appendChild(h('div', { class: 'menu-search' }, input));
    }
    m.appendChild(list);

    function build(query) {
      list.innerHTML = '';
      const q = String(query || '').trim().toLowerCase();
      let lastGroup = null;
      let visible = 0;
      for (const it of items) {
        if (it.type === 'sep') {
          if (!q) list.appendChild(h('div', { class: 'menu-sep' }));
          continue;
        }
        const hay = (it.label + ' ' + (it.hint || '') + ' ' + (it.keywords || '')).toLowerCase();
        if (q && !hay.includes(q)) continue;
        if (it.group && it.group !== lastGroup) {
          lastGroup = it.group;
          list.appendChild(h('div', { class: 'menu-label', text: it.group }));
        }
        const btn = h('button', {
          class: 'menu-item' + (it.danger ? ' danger' : ''),
          disabled: it.disabled ? 'true' : null,
          title: it.title || '',
          onClick: () => {
            closeMenus();
            it.onClick && it.onClick();
          }
        },
          it.color ? h('span', { class: 'np', style: { background: it.color } }) : null,
          h('span', { text: it.label }),
          it.hint ? h('span', { class: 'shortcut', text: it.hint }) : null
        );
        if (it.disabled) btn.style.opacity = '.4';
        list.appendChild(btn);
        visible++;
      }
      if (!visible) list.appendChild(h('div', { class: 'menu-empty', text: opts.emptyText || 'No matches.' }));
    }

    build(opts.initialQuery || '');
    layer.hidden = false;
    layer.innerHTML = '';
    layer.appendChild(m);
    state.menu = m;
    clampMenu();

    layer.onpointerdown = (e) => { if (e.target === layer) closeMenus(); };

    if (searchable) {
      if (opts.initialQuery) input.value = opts.initialQuery;
      input.addEventListener('input', () => build(input.value));
      setTimeout(() => {
        input.focus();
        if (opts.initialQuery) {
          try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* ignore */ }
        }
      }, 0);
    }

    m.addEventListener('keydown', (e) => {
      const focusables = [...m.querySelectorAll('.menu-item')].filter(b => !b.disabled);
      const idx = focusables.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        (focusables[idx + 1] || focusables[0])?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        (focusables[idx - 1] || focusables[focusables.length - 1])?.focus();
      } else if (e.key === 'Enter' && !document.activeElement.classList.contains('menu-item')) {
        e.preventDefault();
        focusables[0]?.click();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeMenus();
      }
    });
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          m.querySelector('.menu-item')?.focus();
        }
      });
    }
  }

  /* ---------- modal ---------- */
  function modal(opts) {
    closeModal();
    const root = dom.modalRoot;
    const box = h('div', { class: 'modal' + (opts.wide ? ' wide' : '') });
    const head = h('div', { class: 'modal-head' }, h('h2', { text: opts.title || '' }),
      h('button', { class: 'icon-btn sm', 'aria-label': 'Close', onClick: () => closeModal() }, icon('i-x')));
    const body = h('div', { class: 'modal-body' });
    if (typeof opts.body === 'string') body.textContent = opts.body;
    else if (opts.body) body.appendChild(opts.body);
    const foot = h('div', { class: 'modal-foot' });
    for (const action of (opts.actions || [])) {
      foot.appendChild(h('button', {
        class: 'btn ' + (action.kind === 'primary' ? 'btn-primary' : action.kind === 'danger' ? 'btn-danger' : 'btn-ghost'),
        onClick: () => {
          const keep = action.onClick ? action.onClick() : null;
          if (keep !== false) closeModal();
        }
      }, action.label));
    }
    box.append(head, body);
    if (foot.children.length) box.appendChild(foot);

    root.innerHTML = '';
    root.hidden = false;
    root.appendChild(h('div', { class: 'modal-backdrop', onClick: () => closeModal() }));
    root.appendChild(box);
    state.modalClose = () => { root.hidden = true; root.innerHTML = ''; state.modalClose = null; };
    if (opts.onMount) opts.onMount(box);
    setTimeout(() => {
      const f = box.querySelector('input, select, textarea, button');
      if (f && (f.tagName === 'INPUT' || f.tagName === 'TEXTAREA')) f.focus();
    }, 30);
    return state.modalClose;
  }

  function closeModal() {
    if (state.modalClose) state.modalClose();
    dom.modalRoot.hidden = true;
    dom.modalRoot.innerHTML = '';
  }

  function confirmModal(opts) {
    return new Promise(resolve => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; resolve(v); };
      modal({
        title: opts.title || 'Confirm',
        body: h('p', { class: 'modal-note', text: opts.message || '' }),
        actions: [
          { label: 'Cancel', onClick: () => finish(false) },
          { label: opts.confirmLabel || 'Confirm', kind: opts.danger ? 'danger' : 'primary', onClick: () => finish(true) }
        ]
      });
      const origClose = state.modalClose;
      state.modalClose = () => { origClose && origClose(); finish(false); };
    });
  }

  function promptModal(opts) {
    return new Promise(resolve => {
      const input = h('input', { type: 'text', value: opts.value || '', placeholder: opts.placeholder || '' });
      const wrap = h('div', { class: 'field' }, h('label', { text: opts.label || 'Value' }), input,
        opts.hint ? h('div', { class: 'hint', text: opts.hint }) : null);
      let done = false;
      const finish = (v) => { if (done) return; done = true; resolve(v); };
      modal({
        title: opts.title || 'Rename',
        body: wrap,
        actions: [
          { label: 'Cancel', onClick: () => finish(null) },
          { label: opts.confirmLabel || 'OK', kind: 'primary', onClick: () => finish(input.value) }
        ],
        onMount: () => {
          input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); finish(input.value); closeModal(); }
          });
        }
      });
      const origClose = state.modalClose;
      state.modalClose = () => { origClose && origClose(); finish(null); };
      setTimeout(() => { input.focus(); input.select(); }, 40);
    });
  }

  /* ---------- project screens ---------- */
  function renderStart(projects) {
    dom.start.innerHTML = '';
    const inner = h('div', { class: 'start-inner' });
    inner.appendChild(h('div', { class: 'start-hero' },
      h('div', { class: 'start-kicker', text: 'NodeCode Studio · v0.6' }),
      h('h1', { text: 'Graphs that compile to your code.' }),
      h('p', { text: 'Build logic from snippet collections, mark any piece of code to turn it into a custom node, and keep every graph JSON mirroring the source tree 1:1. Nodes carry names and aliases — "print" finds std::cout.' })
    ));

    const actions = h('div', { class: 'start-actions' });
    actions.appendChild(h('button', { class: 'btn btn-primary', onClick: () => newProjectModal() },
      icon('i-plus'), 'New project'));
    actions.appendChild(h('button', { class: 'btn btn-ghost', onClick: () => NC.app.setView('maker') },
      icon('i-node'), 'Node Maker'));
    actions.appendChild(h('button', { class: 'btn btn-ghost', onClick: () => NC.ai.openDialog() },
      icon('i-wand'), 'Make collection with AI'));
    actions.appendChild(h('button', { class: 'btn btn-ghost', onClick: () => { dom.fileInput.click(); } },
      icon('i-import'), 'Import collection'));
    inner.appendChild(actions);

    if (!projects.length) {
      inner.appendChild(h('div', { class: 'start-empty' },
        'No projects yet. A project lives in your browser storage with the same layout as a repo: ',
        h('code', { text: 'nodecode_ir/' }), ' mirrors ', h('code', { text: 'src/' }), '. ',
        'Create one, or start in the Node Maker and send a node to a collection first.'));
    } else {
      const grid = h('div', { class: 'start-grid' });
      for (const p of projects) {
        const card = h('div', { class: 'proj-card' });
        card.appendChild(h('button', {
          class: 'pname',
          style: { background: 'none', border: '0', color: 'inherit', textAlign: 'left', padding: '0', cursor: 'pointer' },
          onClick: () => NC.app.openProject(p.id)
        }, p.name));
        card.appendChild(h('div', { class: 'pmeta', text: (p.languageLabel || p.language || 'any') + ' · ' + (p.graphs || []).length + ' file' + ((p.graphs || []).length === 1 ? '' : 's') + ' · ' + U.fmtTime(p.updatedAt) }));
        const foot = h('div', { class: 'pfoot' },
          h('button', { class: 'btn btn-ghost', onClick: () => NC.app.openProject(p.id) }, 'Open'),
          h('button', { class: 'btn btn-ghost', onClick: () => NC.app.exportProject(p.id) }, 'Export'),
          h('button', { class: 'btn btn-ghost', onClick: () => deleteProjectFlow(p) }, 'Delete')
        );
        card.appendChild(foot);
        grid.appendChild(card);
      }
      inner.appendChild(grid);
    }

    const mode = NC.fs.mode;
    const modeText = mode === 'opfs'
      ? 'Saving to the Origin Private File System (OPFS). Export a zip to keep a real copy.'
      : mode === 'idb'
        ? 'Saving with IndexedDB (OPFS is unavailable on file://). Export a zip to keep a real copy.'
        : 'Storage is disabled in this browser — work will not persist. Export before closing.';
    inner.appendChild(h('div', { class: 'start-note' },
      h('div', { text: modeText }),
      h('div', { html: 'Serve this folder over HTTP for full OPFS support, e.g. <code>python3 -m http.server 8000</code>.' })
    ));
    dom.start.appendChild(inner);
  }

  function newProjectModal() {
    const nameInput = h('input', { type: 'text', value: 'Untitled Project', spellcheck: 'false' });
    const graphInput = h('input', { type: 'text', value: 'src/main', spellcheck: 'false' });

    const body = h('div', {},
      h('div', { class: 'field' }, h('label', { text: 'Project name' }), nameInput,
        h('div', { class: 'hint', text: 'Creates projects/<slug>/ with nodecode_ir/ and src/. Pick one or two language packs in the sidebar to decide the output files.' })),
      h('div', { class: 'field' }, h('label', { text: 'First graph path' }), graphInput,
        h('div', { class: 'hint', text: 'Repository-relative path without extension. src/main emits src/main.<ext> and stores nodecode_ir/src/main.json — the same tree, 1:1.' }))
    );

    modal({
      title: 'New project',
      body,
      actions: [
        { label: 'Cancel' },
        {
          label: 'Create project', kind: 'primary', onClick: () => {
            NC.app.createProject({
              name: nameInput.value.trim() || 'Untitled Project',
              graph: graphInput.value.trim() || 'src/main'
            }).catch(err => U.toast('Could not create project: ' + err.message, 'err', 4000));
          }
        }
      ]
    });
  }

  function projectsModal() {
    const projects = NC.app.projects || [];
    const list = h('div', { class: 'proj-list' });
    if (!projects.length) list.appendChild(h('div', { class: 'empty-note', text: 'No projects yet.' }));
    projects.forEach(p => {
      const row = h('div', { class: 'proj-row' },
        h('button', { class: 'pi', onClick: () => NC.app.openProject(p.id) },
          h('b', { text: p.name }),
          h('span', { text: (p.languageLabel || p.language || 'any') + ' · ' + U.fmtTime(p.updatedAt) })
        ),
        h('button', { class: 'icon-btn sm', title: 'Export', onClick: () => NC.app.exportProject(p.id) }, icon('i-export')),
        h('button', { class: 'icon-btn sm', title: 'Delete', onClick: () => deleteProjectFlow(p) }, icon('i-trash'))
      );
      list.appendChild(row);
    });
    modal({
      title: 'Projects',
      wide: true,
      body: list,
      actions: [{ label: 'New project', kind: 'primary', onClick: () => { newProjectModal(); return false; } }]
    });
  }

  async function deleteProjectFlow(p) {
    const ok = await confirmModal({
      title: 'Delete project',
      message: 'Delete "' + p.name + '" and its nodecode_ir/ + src/ files from this browser? Export first if you need a copy.',
      confirmLabel: 'Delete',
      danger: true
    });
    if (ok) await NC.app.deleteProject(p.id);
  }

  function newFileModal() {
    const input = h('input', { type: 'text', value: '', placeholder: 'src/ui/panel' });
    const body = h('div', {},
      h('div', { class: 'field' }, h('label', { text: 'Graph path' }), input,
        h('div', { class: 'hint', text: 'Writes nodecode_ir/<path>.json and one <path>.<ext> file per target. Folders are kept, so the JSON mirrors the repo.' }))
    );
    modal({
      title: 'New graph file',
      body,
      actions: [
        { label: 'Cancel' },
        { label: 'Create', kind: 'primary', onClick: () => { if (input.value.trim()) NC.app.createGraph(input.value); } }
      ]
    });
  }

  function renameGraphModal(name) {
    const input = h('input', { type: 'text', value: name });
    modal({
      title: 'Rename graph',
      body: h('div', { class: 'field' }, h('label', { text: 'Graph path' }), input,
        h('div', { class: 'hint', text: 'The IR and code files are moved too.' })),
      actions: [
        { label: 'Cancel' },
        { label: 'Rename', kind: 'primary', onClick: () => { if (input.value.trim()) NC.app.renameGraph(name, input.value); } }
      ]
    });
  }

  /* ---------- code dock ---------- */
  function updateEditorStats() {
    if (!dom.codeEditor) return;
    const text = dom.codeEditor.value || '';
    const lines = text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    dom.codeStats.textContent = lines.length + ' line' + (lines.length === 1 ? '' : 's') + ' · ' + text.length + ' chars';
  }

  function setEditMode(on) {
    if (!dom.codeEditor) return;
    dom.codeEditor.hidden = !on;
    dom.codePre.hidden = !!on;
    dom.editBtn.classList.toggle('on', !!on);
    dom.editBtn.title = on ? 'Apply code edits to the graph (Ctrl+Enter)' : 'Edit code (parameters sync back to nodes)';
    if (on) {
      dom.codeEditor.value = NC.app.codeDraft != null ? NC.app.codeDraft : NC.app.currentCodeText();
      updateEditorStats();
      setTimeout(() => dom.codeEditor.focus(), 20);
    }
  }

  function refreshCode() {
    const info = NC.app.codeInfo;
    if (!info) { if (dom.codeLang) dom.codeLang.hidden = true; return; }
    dom.codeDock.hidden = !state.codeOpen;
    if (!state.codeOpen) return;

    const list = info.outputs && info.outputs.length ? info.outputs : [info];
    if (dom.codeLang) {
      if (list.length > 1) {
        dom.codeLang.hidden = false;
        dom.codeLang.innerHTML = '';
        list.forEach(o => dom.codeLang.appendChild(h('option', {
          value: o.collectionId || o.language,
          text: (o.languageLabel || o.language) + ' · .' + o.extension
        })));
        const want = NC.app.dockLanguage && list.some(o => (o.collectionId || o.language) === NC.app.dockLanguage)
          ? NC.app.dockLanguage
          : (list[0].collectionId || list[0].language);
        dom.codeLang.value = want;
        NC.app.dockLanguage = want;
      } else {
        dom.codeLang.hidden = true;
      }
    }
    const view = NC.app.activeOutput() || list[0];

    dom.codePath.textContent = view.path || '—';
    if (view.errors && view.errors.length) {
      dom.codeErrors.hidden = false;
      dom.codeErrors.textContent = view.errors.map(e => '• ' + e).join('\n');
    } else {
      dom.codeErrors.hidden = true;
      dom.codeErrors.textContent = '';
    }

    dom.codeHash.className = 'dock-badge';
    let badge = '';
    if (view.override) {
      badge = 'code override';
      dom.codeHash.classList.add('warn');
    } else if (view.stale) {
      badge = 'edited on disk';
      dom.codeHash.classList.add('warn');
    } else if (view.hash) {
      badge = 'hash ' + String(view.hash).replace('fnv1a64:', '').slice(0, 8);
      dom.codeHash.classList.add('ok');
    } else {
      badge = 'not written';
      dom.codeHash.classList.add('warn');
    }
    dom.codeHash.textContent = badge;

    dom.codeBanner.hidden = true;
    dom.codeBanner.innerHTML = '';
    const sync = NC.app.syncState;
    if (NC.app.codeEditMode) {
      dom.codeBanner.hidden = false;
      const kind = sync ? sync.kind : 'same';
      const msg = kind === 'params'
        ? '<strong>' + sync.count + ' parameter change' + (sync.count === 1 ? '' : 's') + ' applied to nodes.</strong> The graph was updated; apply to regenerate the file.'
        : kind === 'structural'
          ? '<strong>Structure changed.</strong> Only parameter edits sync back to nodes. Keep this as an override or discard it.'
          : '<strong>Editing code.</strong> Change a value inside a line and the matching node field updates. Ctrl+Enter applies.';
      dom.codeBanner.append(
        h('span', { html: msg }),
        h('span', { class: 'banner-actions' },
          h('button', { class: 'btn btn-ghost', onClick: () => NC.app.endCodeEdit(false) }, 'Discard'),
          h('button', { class: 'btn btn-primary', onClick: () => NC.app.endCodeEdit(true) }, 'Apply')
        )
      );
    } else if (view.stale) {
      dom.codeBanner.hidden = false;
      dom.codeBanner.append(
        h('span', { html: '<strong>Code file changed outside the editor.</strong> The graph and src output disagree.' }),
        h('span', { class: 'banner-actions' },
          h('button', { class: 'btn btn-primary', onClick: () => NC.app.rebuildCode() }, 'Rebuild from graph'),
          h('button', { class: 'btn', onClick: () => NC.app.adoptCode() }, 'Keep edited code'),
          h('button', { class: 'btn btn-ghost', onClick: () => NC.app.showDiff() }, 'Diff')
        )
      );
    } else if (view.override) {
      dom.codeBanner.hidden = false;
      dom.codeBanner.append(
        h('span', { html: '<strong>Code override active.</strong> Graph edits no longer overwrite this file.' }),
        h('span', { class: 'banner-actions' },
          h('button', { class: 'btn btn-primary', onClick: () => NC.app.rebuildCode() }, 'Regenerate from graph')
        )
      );
    } else if (info.allErrors && info.allErrors.length) {
      dom.codeBanner.hidden = false;
      dom.codeBanner.append(
        h('span', { html: '<strong>Some languages were not written.</strong> ' + info.allErrors.length + ' problem(s) reported on the canvas.' }),
        h('span', { class: 'banner-actions' },
          h('button', { class: 'btn', onClick: () => {
            if (NC.app.dockLanguage) { NC.app.dockLanguage = null; refreshCode(); }
          } }, 'Show primary')
        )
      );
    }

    if (NC.app.codeEditMode) {
      dom.codeFootNote.textContent = 'editing · params sync to nodes';
      if (dom.codeEditor.value !== (NC.app.codeDraft || '') && NC.app.codeDraft != null) {
        dom.codeEditor.value = NC.app.codeDraft;
        updateEditorStats();
      }
      return;
    }

    dom.codeFootNote.textContent = 'dual source · hash checked';
    const shown = view.displayText != null ? view.displayText : view.expected || '';
    dom.codeText.innerHTML = '';
    const lines = String(shown).split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    lines.forEach((line, i) => {
      const ln = h('span', { class: 'ln', text: String(i + 1) });
      dom.codeText.appendChild(ln);
      dom.codeText.appendChild(document.createTextNode(line));
      if (i < lines.length - 1) dom.codeText.appendChild(document.createTextNode('\n'));
    });
    dom.codeStats.textContent = lines.length + ' line' + (lines.length === 1 ? '' : 's') + ' · ' + shown.length + ' chars';
  }

  function setCodeOpen(v) {
    state.codeOpen = !!v;
    dom.codeDock.hidden = !state.codeOpen;
    dom.viewWorkspace.classList.toggle('code-open', state.codeOpen);
    if (state.codeOpen) refreshCode();
  }

  function copyCode() {
    const text = NC.app.codeEditMode ? (NC.app.codeDraft || '') : NC.app.currentCodeText();
    if (!text) { U.toast('Nothing to copy.', 'warn'); return; }
    U.copyText(text).then(ok => U.toast(ok ? 'Code copied' : 'Copy failed', ok ? 'ok' : 'err'));
  }

  async function downloadCode() {
    const view = NC.app.activeOutput ? (NC.app.activeOutput() || NC.app.codeInfo) : NC.app.codeInfo;
    if (!view || !view.path) { U.toast('No generated file yet.', 'warn'); return; }
    const blob = new Blob([NC.app.codeEditMode ? (NC.app.codeDraft || '') : NC.app.currentCodeText()], { type: 'text/plain' });
    await U.shareOrDownload(view.path.split('/').pop(), blob);
  }

  /* ---------- diff ---------- */
  function showDiff(expected, actual, path) {
    const ops = U.lineDiff(actual, expected);
    const box = h('div', { class: 'diff' });
    if (!ops.length) box.appendChild(h('div', { class: 'diff-line' }, h('span', { class: 'sign' }), h('span', { class: 'txt', text: 'Files are identical.' })));
    const adds = ops.filter(o => o.type === 'add').length;
    const dels = ops.filter(o => o.type === 'del').length;
    ops.forEach(op => {
      if (op.type === 'hunk') {
        box.appendChild(h('div', { class: 'diff-line hunk' }, h('span', { class: 'sign' }), h('span', { class: 'txt', text: op.text })));
        return;
      }
      box.appendChild(h('div', { class: 'diff-line ' + (op.type === 'ctx' ? '' : op.type) },
        h('span', { class: 'sign', text: op.type === 'add' ? '+' : op.type === 'del' ? '−' : '' }),
        h('span', { class: 'num', text: op.type === 'del' ? String(op.a || '') : String(op.b || '') }),
        h('span', { class: 'txt', text: op.text === '' ? ' ' : op.text })
      ));
    });
    modal({
      title: 'Source changed outside the editor',
      wide: true,
      body: h('div', {},
        h('p', { class: 'modal-note', text: path + ' no longer matches the hash stored in the IR. Adopting keeps your hand edits in src/ and stops automatic overwrites; rebuilding replaces them with the graph output.' }),
        h('div', { class: 'diff-legend' },
          h('span', { class: 'del', text: '− ' + dels + ' line' + (dels === 1 ? '' : 's') + ' only in the file' }),
          h('span', { class: 'add', text: '+ ' + adds + ' line' + (adds === 1 ? '' : 's') + ' only in the graph' })
        ),
        box
      ),
      actions: [
        { label: 'Close' },
        { label: 'Keep edited code', onClick: () => NC.app.adoptCode() },
        { label: 'Rebuild from graph', kind: 'primary', onClick: () => NC.app.rebuildCode() }
      ]
    });
  }

  NC.ui = {
    init, refresh, refreshCode, setCodeOpen, setEditMode, renderView,
    renderPalette, renderLibrary, renderLanguages, renderTabs, renderFiles, renderStart,
    menu, closeMenus, quickAdd, canvasMenu, openQuickAddForBody,
    modal, closeModal, confirm: confirmModal, prompt: promptModal,
    newProjectModal, projectsModal, newFileModal, renameGraphModal,
    showDiff, copyCode, downloadCode, updateEditorStats,
    h, icon
  };
})();
