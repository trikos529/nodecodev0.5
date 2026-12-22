/* NodeCode Studio — canvas engine (no libraries).
   Nodes are DOM, wires are SVG in graph-space, everything transforms with #world. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const U = NC.util;
  const M = NC.model;

  const TYPE_COLORS = {
    any: '#a8a8a8', number: '#8ccf6a', string: '#d9c56a',
    boolean: '#d97a6a', list: '#6a9bd9', object: '#b07ad9'
  };
  const SNAP = 8;

  const dom = {};
  const pinPos = new Map();
  let linking = null;
  let drag = null;
  let pan = null;
  let marquee = null;
  let spaceDown = false;
  let tempPath = null;
  let hoverPinEl = null;
  let rafWires = 0;
  let lastPointer = null;
  const activePointers = new Map();
  let pinch = null;

  const graph = () => NC.app && NC.app.graph;
  const library = () => NC.app && NC.app.lib;

  function init() {
    dom.viewport = document.getElementById('viewport');
    dom.world = document.getElementById('world');
    dom.nodes = document.getElementById('nodes');
    dom.wires = document.getElementById('wires');
    dom.zoomLabel = document.getElementById('zoom-label');
    dom.statNodes = document.getElementById('stat-nodes');
    dom.statEdges = document.getElementById('stat-edges');
    dom.statZoom = document.getElementById('stat-zoom');
    dom.hint = document.getElementById('canvas-hint');
    bind();
    applyView();
  }

  /* ---------- view ---------- */
  function applyView() {
    const g = graph();
    if (!g) return;
    const v = g.view;
    dom.world.style.transform = 'translate(' + v.x + 'px,' + v.y + 'px) scale(' + v.zoom + ')';
    dom.viewport.style.backgroundSize = (24 * v.zoom).toFixed(2) + 'px ' + (24 * v.zoom).toFixed(2) + 'px';
    dom.viewport.style.backgroundPosition = v.x.toFixed(1) + 'px ' + v.y.toFixed(1) + 'px';
    const pct = Math.round(v.zoom * 100) + '%';
    if (dom.zoomLabel) dom.zoomLabel.textContent = pct;
    if (dom.statZoom) dom.statZoom.textContent = pct;
  }

  function setView(next) {
    const g = graph(); if (!g) return;
    g.view.x = next.x; g.view.y = next.y; g.view.zoom = U.clamp(next.zoom, 0.22, 2.6);
    applyView();
    NC.app.scheduleSave(true);
  }

  function zoomAt(clientX, clientY, factor) {
    const g = graph(); if (!g) return;
    const r = dom.viewport.getBoundingClientRect();
    const sx = clientX - r.left, sy = clientY - r.top;
    const v = g.view;
    const gx = (sx - v.x) / v.zoom, gy = (sy - v.y) / v.zoom;
    const z = U.clamp(v.zoom * factor, 0.22, 2.6);
    v.zoom = z;
    v.x = sx - gx * z;
    v.y = sy - gy * z;
    applyView();
    NC.app.scheduleSave(true);
  }

  function zoomCenter(factor) {
    const r = dom.viewport.getBoundingClientRect();
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor);
  }

  function fit() {
    const g = graph();
    if (!g) return;
    const r = dom.viewport.getBoundingClientRect();
    if (!g.nodes.length) {
      setView({ x: 80, y: 80, zoom: 1 });
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of g.nodes) {
      const el = dom.nodes.querySelector('.node[data-id="' + cssEsc(n.id) + '"]');
      if (!el) continue;
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + el.offsetWidth);
      maxY = Math.max(maxY, n.y + el.offsetHeight);
    }
    if (!isFinite(minX)) return;
    const pad = 70;
    const w = maxX - minX, h = maxY - minY;
    const zoom = U.clamp(Math.min((r.width - pad * 2) / Math.max(w, 120), (r.height - pad * 2) / Math.max(h, 120)), 0.3, 1.25);
    setView({
      zoom,
      x: (r.width - w * zoom) / 2 - minX * zoom,
      y: (r.height - h * zoom) / 2 - minY * zoom
    });
  }

  function focusNode(nodeId, margin) {
    const g = graph(); if (!g) return;
    const n = M.nodeById(g, nodeId); if (!n) return;
    const el = dom.nodes.querySelector('.node[data-id="' + cssEsc(n.id) + '"]');
    const r = dom.viewport.getBoundingClientRect();
    const vw = el ? el.offsetWidth : 220, vh = el ? el.offsetHeight : 120;
    const targetZoom = Math.max(g.view.zoom, 0.8);
    setView({
      zoom: targetZoom,
      x: r.width / 2 - (n.x + vw / 2) * targetZoom,
      y: r.height / 2 - (n.y + vh / 2) * targetZoom
    });
  }

  function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }

  /* ---------- rendering ---------- */
  function render() {
    const g = graph();
    if (!g) return;
    renderNodes();
    applyView();
    measurePins();
    drawWires();
    updateStats();
  }

  function mixHex(hex, base, amount) {
    const parse = (h) => {
      h = String(h || '').replace('#', '');
      if (h.length === 3) h = h.split('').map(c => c + c).join('');
      const n = parseInt(h, 16);
      return isNaN(n) ? [80, 80, 80] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const a = parse(hex), b = parse(base);
    const c = a.map((v, i) => Math.round(v + (b[i] - v) * (1 - amount)));
    return 'rgb(' + c.join(',') + ')';
  }

  function renderNodes() {
    const g = graph();
    if (!g) return;
    dom.nodes.innerHTML = '';
    pinPos.clear();
    for (const node of g.nodes) {
      dom.nodes.appendChild(buildNode(node));
    }
    updateHint();
  }

  function buildNode(node) {
    const hit = M.resolveRef(library(), node.snippet);
    const def = hit ? hit.def : null;
    const nEl = document.createElement('div');
    nEl.className = 'node';
    nEl.dataset.id = node.id;
    nEl.style.left = node.x + 'px';
    nEl.style.top = node.y + 'px';
    if (NC.app.selection.has(node.id)) nEl.classList.add('selected');

    const head = document.createElement('div');
    head.className = 'node-head';
    const catColor = def ? M.categoryColor(hit.collection, def.category) : '#8a6a6a';
    head.style.setProperty('--cat', catColor);
    head.style.setProperty('--head', mixHex(catColor, '#2a2a2a', 0.62));
    const dot = document.createElement('span'); dot.className = 'cat-dot';
    const title = document.createElement('span'); title.className = 'title';
    title.textContent = node.label || (def ? def.label : 'Missing node');
    const tag = document.createElement('span'); tag.className = 'kind-tag';
    tag.textContent = def ? (def.kind === 'expression' ? 'value' : 'flow') : '?';
    head.append(dot, title);
    if (def && def.aliases && def.aliases.length) {
      const alias = document.createElement('span');
      alias.className = 'alias-chip';
      alias.textContent = def.aliases[0];
      alias.title = 'Aliases: ' + def.aliases.join(', ');
      head.appendChild(alias);
    }
    if (def && def.scope === 'function') head.appendChild(makeScopeTag());
    head.appendChild(tag);
    nEl.appendChild(head);

    if (!def) {
      const err = document.createElement('div');
      err.className = 'node-error';
      err.textContent = 'Snippet "' + node.snippet + '" is not loaded. Import the collection again.';
      nEl.appendChild(err);
      return nEl;
    }

    const code = document.createElement('div');
    code.className = 'node-code';
    const seenFields = new Set();

    def.parsed.lines.forEach(segs => {
      const bodySeg = segs.length === 1 && segs[0].type === 'body' ? segs[0] : null;
      if (bodySeg) {
        code.appendChild(buildBodySlot(node, def, bodySeg.name));
        return;
      }
      const line = document.createElement('div');
      line.className = 'code-line';
      segs.forEach(seg => {
        if (seg.type === 'text') {
          const t = document.createElement('span');
          t.className = 'txt';
          t.textContent = seg.text;
          line.appendChild(t);
        } else if (seg.type === 'value') {
          line.appendChild(buildSlot(node, def, seg.name, seg.optional, seenFields));
        }
      });
      if (!line.childNodes.length) {
        const t = document.createElement('span'); t.className = 'txt'; t.textContent = ' ';
        line.appendChild(t);
      }
      code.appendChild(line);
    });
    nEl.appendChild(code);

    const langIssues = NC.app && NC.app.counterpartIssues ? NC.app.counterpartIssues(node.id) : [];
    if (langIssues.length) {
      const warn = document.createElement('div');
      warn.className = 'node-lang-warn';
      warn.textContent = 'Missing translation · ' + langIssues.join(' · ');
      warn.title = 'This node is skipped in the affected language output until a matching node exists.';
      nEl.appendChild(warn);
    }

    if (def.kind === 'statement') {
      if (!def.noExecIn) {
        nEl.appendChild(makePin(node, { pin: 'exec', dir: 'in', kind: 'exec', type: 'exec' }, { left: '-7px', top: '6px' }, 'exec in'));
      }
      if (!def.noExecOut) {
        nEl.appendChild(makePin(node, { pin: 'exec', dir: 'out', kind: 'exec', type: 'exec' }, { right: '-7px', top: '6px' }, 'exec out'));
      }
    } else {
      nEl.appendChild(makePin(node, { pin: 'out', dir: 'out', kind: 'value', type: def.outputType || 'any' },
        { right: '-6px', top: '34px' }, def.label + ' → value'));
    }
    return nEl;
  }

  function makeScopeTag() {
    const s = document.createElement('span');
    s.className = 'node-scope-tag';
    s.textContent = 'scope';
    s.title = 'This block owns its own indent scope; the body is compiled inside the braces.';
    return s;
  }

  function makePin(node, info, pos, title) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pin ' + (info.dir === 'in' ? 'in' : 'out') + ' ' + (info.kind === 'exec' ? 'exec' : info.kind === 'body' ? 'body-pin' : 'value');
    b.dataset.node = node.id;
    b.dataset.pin = info.pin;
    b.dataset.dir = info.dir;
    b.dataset.kind = info.kind;
    if (info.type) b.dataset.type = info.type;
    b.title = title || (info.pin + ' (' + (info.type || 'exec') + ')');
    Object.assign(b.style, pos || {});
    if (info.kind === 'value') b.style.setProperty('--pin', TYPE_COLORS[info.type] || TYPE_COLORS.any);
    b.addEventListener('pointerdown', onPinDown);
    return b;
  }

  function buildSlot(node, def, name, optional, seenFields) {
    const meta = M.fieldMeta(def, name);
    const wrap = document.createElement('span');
    wrap.className = 'slot';

    const g = graph();
    const connected = g ? M.incoming(g, node.id, 'value:' + name).length > 0 : false;

    if (!seenFields.has(name)) {
      seenFields.add(name);
      const info = { pin: 'value:' + name, dir: 'in', kind: 'value', type: meta.type };
      const pin = makePin(node, info, {}, (meta.label || name) + ' · ' + (meta.type || 'any'));
      pin.classList.add('field-pin');
      if (connected) pin.classList.add('connected');
      wrap.appendChild(pin);
    }

    const value = M.fieldValue(node, def, name);
    let input;
    if (meta.ui === 'select' && meta.options.length) {
      input = document.createElement('select');
      const opts = meta.options.slice();
      if (value && !opts.includes(value)) opts.unshift(value);
      opts.forEach(o => {
        const opt = document.createElement('option');
        opt.value = o; opt.textContent = o;
        input.appendChild(opt);
      });
      input.value = value || meta.default;
      input.style.width = (Math.max(2, String(input.value).length) + 2) + 'ch';
    } else if (meta.ui === 'checkbox') {
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = String(value).toLowerCase() === 'true';
      input.className = 'val';
    } else {
      input = document.createElement('input');
      input.type = 'text';
      if (meta.ui === 'number') input.inputMode = 'decimal';
      input.value = value;
      input.size = Math.max(2, Math.min(34, String(value).length + 1));
      input.placeholder = optional ? 'optional' : (meta.default || name);
    }
    input.className = (input.className ? input.className + ' ' : '') + 'val' + (value === '' ? ' empty' : '');
    input.dataset.node = node.id;
    input.dataset.field = name;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', (meta.label || name) + ' on ' + (node.label || def.label));

    input.addEventListener('focus', () => NC.app.beginFieldEdit(node.id, name));
    input.addEventListener('input', () => {
      const v = input.type === 'checkbox' ? (input.checked ? 'true' : 'false') : input.value;
      input.classList.toggle('empty', v === '');
      if (input.type !== 'checkbox') {
        input.size = Math.max(2, Math.min(34, v.length + 1));
        if (input.tagName === 'SELECT') input.style.width = (Math.max(2, v.length) + 2) + 'ch';
      }
      NC.app.setFieldValue(node.id, name, v);
      measurePinsSoon();
    });
    input.addEventListener('change', () => {
      const v = input.type === 'checkbox' ? (input.checked ? 'true' : 'false') : input.value;
      NC.app.setFieldValue(node.id, name, v, { commit: true });
      measurePinsSoon();
    });
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    input.addEventListener('dblclick', (e) => e.stopPropagation());
    wrap.appendChild(input);
    return wrap;
  }

  function buildBodySlot(node, def, name) {
    const g = graph();
    const target = g ? M.outgoing(g, node.id, 'body:' + name)[0] : null;
    const el = document.createElement('div');
    el.className = 'body-slot' + (target ? ' has-chain' : '');
    el.dataset.node = node.id;
    el.dataset.slot = name;
    el.title = target ? 'Jump to the first node in this body' : 'Add a statement into this body';

    const info = { pin: 'body:' + name, dir: 'out', kind: 'body', type: 'exec' };
    const pin = makePin(node, info, { right: '-7px', top: '50%' }, 'body · ' + name);
    pin.style.translate = '0 -50%';
    pin.style.position = 'absolute';
    if (target) pin.classList.add('connected');
    el.appendChild(pin);

    const label = document.createElement('span');
    label.className = 'slot-label';
    label.textContent = name === 'body' ? 'body' : name;
    el.appendChild(label);

    const count = document.createElement('span');
    count.className = 'slot-count';
    count.textContent = target ? chainLength(target.to.node) + ' stmt' : 'empty';
    el.appendChild(count);

    el.addEventListener('click', (e) => {
      if (e.target.closest('.pin')) return;
      if (target) NC.canvas.focusNode(target.to.node);
      else NC.app.openQuickAddAtNode(node.id, name, e);
    });
    return el;
  }

  function chainLength(startId) {
    const g = graph(); if (!g) return 0;
    const seen = new Set();
    let cur = startId, n = 0;
    while (cur && !seen.has(cur) && n < 500) {
      seen.add(cur); n++;
      const out = M.outgoing(g, cur, 'exec')[0];
      cur = out ? out.to.node : null;
    }
    return n;
  }

  /* ---------- measurement + wires ---------- */
  function measurePins() {
    const g = graph(); if (!g) return;
    pinPos.clear();
    const zoom = g.view.zoom;
    const nodeEls = dom.nodes.querySelectorAll('.node');
    for (const nodeEl of nodeEls) {
      const id = nodeEl.dataset.id;
      const nr = nodeEl.getBoundingClientRect();
      const map = new Map();
      const pins = nodeEl.querySelectorAll('.pin');
      for (const p of pins) {
        const pr = p.getBoundingClientRect();
        const key = p.dataset.dir + ':' + p.dataset.pin;
        map.set(key, {
          x: (pr.left + pr.width / 2 - nr.left) / zoom,
          y: (pr.top + pr.height / 2 - nr.top) / zoom
        });
      }
      pinPos.set(id, map);
    }
  }

  function measurePinsSoon() {
    if (rafWires) return;
    rafWires = requestAnimationFrame(() => {
      rafWires = 0;
      measurePins();
      drawWires();
    });
  }

  function pinAt(nodeId, pin, dir) {
    const map = pinPos.get(nodeId);
    return map ? map.get(dir + ':' + pin) || null : null;
  }

  function endpoint(node, pin, dir) {
    const off = pinAt(node.id, pin, dir);
    if (!off) return null;
    return { x: node.x + off.x, y: node.y + off.y };
  }

  function wirePath(a, b) {
    const dx = Math.max(34, Math.min(170, Math.abs(b.x - a.x) * 0.5 + 20));
    return 'M' + a.x.toFixed(1) + ',' + a.y.toFixed(1) +
      ' C' + (a.x + dx).toFixed(1) + ',' + a.y.toFixed(1) +
      ' ' + (b.x - dx).toFixed(1) + ',' + b.y.toFixed(1) +
      ' ' + b.x.toFixed(1) + ',' + b.y.toFixed(1);
  }

  function drawWires() {
    const g = graph();
    if (!g) return;
    dom.wires.innerHTML = '';
    const frag = document.createDocumentFragment();

    for (const edge of g.edges) {
      const fromNode = M.nodeById(g, edge.from.node);
      const toNode = M.nodeById(g, edge.to.node);
      if (!fromNode || !toNode) continue;
      const a = endpoint(fromNode, edge.from.pin, 'out');
      const b = endpoint(toNode, edge.to.pin, 'in');
      if (!a || !b) continue;

      const ref = M.resolveRef(library(), fromNode.snippet);
      const kind = ref ? M.pinKind(ref.def, edge.from.pin) : 'exec';
      const type = ref ? M.pinType(ref.def, edge.from.pin) : 'any';
      const d = wirePath(a, b);

      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      hit.setAttribute('d', d);
      hit.setAttribute('class', 'hit');
      hit.dataset.edge = edge.id;
      hit.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        NC.app.selectEdge(edge.id);
      });
      hit.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        NC.ui.menu({
          x: e.clientX, y: e.clientY,
          items: [{ label: 'Delete link', hint: 'Del', danger: true, onClick: () => NC.app.deleteEdge(edge.id) }]
        });
      });

      const wire = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      wire.setAttribute('d', d);
      wire.setAttribute('class', 'wire ' + (kind === 'value' ? 'value' : 'exec') +
        (NC.app.selectedEdge === edge.id ? ' selected' : ''));
      if (kind === 'value') wire.style.setProperty('--wc', TYPE_COLORS[type] || TYPE_COLORS.any);
      hit.addEventListener('pointerenter', () => wire.classList.add('hover'));
      hit.addEventListener('pointerleave', () => wire.classList.remove('hover'));

      frag.appendChild(wire);
      frag.appendChild(hit);
    }
    dom.wires.appendChild(frag);
    if (linking && linking.tempPoint) drawTemp();
  }

  function drawTemp() {
    if (!linking) return;
    if (tempPath && tempPath.parentNode) tempPath.remove();
    const fromNode = M.nodeById(graph(), linking.from.node);
    if (!fromNode) return;
    const a = endpoint(fromNode, linking.from.pin, linking.from.dir);
    if (!a) return;
    const b = linking.point || linking.tempPoint;
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', wirePath(linking.from.dir === 'out' ? a : b, linking.from.dir === 'out' ? b : a));
    p.setAttribute('class', 'temp' + (linking.invalid ? ' incompat' : ''));
    dom.wires.appendChild(p);
    tempPath = p;
  }

  function updateStats() {
    const g = graph(); if (!g) return;
    if (dom.statNodes) dom.statNodes.textContent = g.nodes.length + ' node' + (g.nodes.length === 1 ? '' : 's');
    if (dom.statEdges) dom.statEdges.textContent = g.edges.length + ' link' + (g.edges.length === 1 ? '' : 's');
  }

  function updateHint() {
    if (!dom.hint) return;
    const g = graph();
    dom.hint.style.display = g && g.nodes.length ? 'none' : 'block';
  }

  /* ---------- linking ---------- */
  function onPinDown(e) {
    if (!graph()) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    const info = {
      node: el.dataset.node,
      pin: el.dataset.pin,
      dir: el.dataset.dir,
      kind: el.dataset.kind === 'body' ? 'exec' : el.dataset.kind,
      type: el.dataset.type || 'any'
    };
    const p = screenToGraph(e.clientX, e.clientY);
    linking = { from: info, point: p, tempPoint: p, invalid: false, hover: null, anchorClient: { x: e.clientX, y: e.clientY } };
    lastPointer = p;
    dom.viewport.classList.add('linking');
    document.body.classList.add('linking');
    markCompat();
    drawTemp();
  }

  function endpointFromElement(el) {
    return {
      node: el.dataset.node,
      pin: el.dataset.pin,
      dir: el.dataset.dir,
      kind: el.dataset.kind === 'body' ? 'exec' : el.dataset.kind,
      type: el.dataset.type || 'any'
    };
  }

  function orient(a, b) {
    return a.dir === 'out' ? { from: a, to: b } : { from: b, to: a };
  }

  function compatible(a, b) {
    if (!a || !b) return false;
    if (a.node === b.node) return false;
    if (a.dir === b.dir) return false;
    if (a.kind !== b.kind) return false;
    const o = orient(a, b);
    const res = M.canConnect(graph(), library(), o.from, o.to);
    return res.ok;
  }

  function markCompat() {
    if (!linking) return;
    const pins = dom.nodes.querySelectorAll('.pin');
    pins.forEach(el => {
      const info = endpointFromElement(el);
      if (compatible(linking.from, info)) el.classList.add('compat');
      else el.classList.remove('compat');
    });
  }

  function updateLinking(e) {
    if (!linking) return;
    const p = screenToGraph(e.clientX, e.clientY);
    linking.point = p;
    linking.anchorClient = { x: e.clientX, y: e.clientY };
    linking.invalid = false;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const pinEl = el && el.closest ? el.closest('.pin') : null;
    if (pinEl) {
      const info = endpointFromElement(pinEl);
      if (compatible(linking.from, info)) {
        const off = pinAt(info.node, info.pin, info.dir);
        const node = M.nodeById(graph(), info.node);
        if (off && node) linking.point = { x: node.x + off.x, y: node.y + off.y };
        if (hoverPinEl && hoverPinEl !== pinEl) hoverPinEl.classList.remove('hover-target');
        hoverPinEl = pinEl;
        pinEl.classList.add('hover-target');
      } else {
        linking.invalid = true;
      }
    } else {
      linking.invalid = true;
      if (hoverPinEl) { hoverPinEl.classList.remove('hover-target'); hoverPinEl = null; }
    }
    drawTemp();
  }

  function finishLinking(e) {
    if (!linking) return;
    const start = linking.from;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const pinEl = el && el.closest ? el.closest('.pin') : null;
    let target = null;
    if (pinEl) {
      const info = endpointFromElement(pinEl);
      if (compatible(start, info)) target = info;
    }
    const point = screenToGraph(e.clientX, e.clientY);
    cancelLinking();
    if (target) {
      const o = orient(start, target);
      NC.app.connect(o.from, o.to);
      return;
    }
    NC.ui.quickAdd({
      x: e.clientX, y: e.clientY,
      graphX: point.x, graphY: point.y,
      connectFrom: start
    });
  }

  function cancelLinking() {
    linking = null;
    if (tempPath && tempPath.parentNode) tempPath.remove();
    tempPath = null;
    if (hoverPinEl) { hoverPinEl.classList.remove('hover-target'); hoverPinEl = null; }
    dom.viewport.classList.remove('linking');
    document.body.classList.remove('linking');
    dom.nodes.querySelectorAll('.pin.compat, .pin.hover-target').forEach(el => {
      el.classList.remove('compat', 'hover-target');
    });
  }

  /* ---------- pointer interactions ---------- */
  function screenToGraph(clientX, clientY) {
    const g = graph();
    const r = dom.viewport.getBoundingClientRect();
    const v = g ? g.view : { x: 0, y: 0, zoom: 1 };
    return { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom };
  }

  function backgroundTarget(target) {
    return target === dom.viewport || target === dom.world || target === dom.nodes || target.classList.contains('wires');
  }

  function bind() {
    const vp = dom.viewport;
    vp.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    vp.addEventListener('wheel', onWheel, { passive: false });
    vp.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') { spaceDown = false; vp.classList.remove('space'); }
    });
    window.addEventListener('blur', () => { spaceDown = false; vp.classList.remove('space'); });

    vp.addEventListener('dblclick', (e) => {
      if (!backgroundTarget(e.target)) return;
      const p = screenToGraph(e.clientX, e.clientY);
      NC.ui.quickAdd({ x: e.clientX, y: e.clientY, graphX: p.x, graphY: p.y });
    });

    vp.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const edgeEl = e.target.closest && e.target.closest('.hit');
      if (edgeEl) return;
      const nodeEl = e.target.closest && e.target.closest('.node');
      if (nodeEl) return;
      NC.ui.canvasMenu(e.clientX, e.clientY);
    });

    dom.nodes.addEventListener('pointerdown', onNodePointerDown);
    dom.nodes.addEventListener('dblclick', (e) => {
      const head = e.target.closest && e.target.closest('.node-head');
      if (head) {
        const nodeEl = head.closest('.node');
        if (nodeEl) NC.app.renameNode(nodeEl.dataset.id);
      }
    });
    dom.nodes.addEventListener('contextmenu', (e) => {
      const nodeEl = e.target.closest && e.target.closest('.node');
      if (!nodeEl) return;
      e.preventDefault();
      const id = nodeEl.dataset.id;
      if (!NC.app.selection.has(id)) selectOnly(id);
      const node = M.nodeById(graph(), id);
      const hit = node && M.resolveRef(library(), node.snippet);
      const items = [
        { label: 'Rename…', onClick: () => NC.app.renameNode(id) },
        { label: 'Duplicate', hint: 'Ctrl+D', onClick: () => NC.app.duplicateSelection() }
      ];
      if (hit && hit.def.kind === 'statement') {
        items.push({ label: 'Add statement after', onClick: () => NC.app.addAfter(id) });
      }
      if (hit) {
        items.push({ label: 'Edit node definition…', onClick: () => NC.app.editDefinition(hit.ref) });
      }
      items.push({ label: 'Disconnect', danger: false, onClick: () => NC.app.disconnectNode(id) });
      items.push({ label: 'Delete', hint: 'Del', danger: true, onClick: () => NC.app.deleteSelection() });
      NC.ui.menu({ x: e.clientX, y: e.clientY, items });
    });

    document.getElementById('btn-zoom-in').addEventListener('click', () => zoomCenter(1.18));
    document.getElementById('btn-zoom-out').addEventListener('click', () => zoomCenter(1 / 1.18));
  }

  function onWheel(e) {
    if (!graph()) return;
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0018);
    zoomAt(e.clientX, e.clientY, factor);
  }

  function onPointerDown(e) {
    if (!graph()) return;
    lastPointer = screenToGraph(e.clientX, e.clientY);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, bg: backgroundTarget(e.target) });

    if (e.pointerType === 'touch' && activePointers.size === 2) {
      const pts = [...activePointers.values()];
      if (pts[0].bg && pts[1].bg) {
        cancelDrags();
        beginPinch();
        return;
      }
    }
    if (linking) return;

    if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceDown)) {
      beginPan(e);
      return;
    }
    if (backgroundTarget(e.target)) {
      if (e.pointerType === 'touch') { beginPan(e); return; }
      beginMarquee(e);
    }
  }

  function beginPan(e) {
    pan = { sx: e.clientX, sy: e.clientY, vx: graph().view.x, vy: graph().view.y };
    dom.viewport.classList.add('panning');
  }

  function beginMarquee(e) {
    const r = dom.viewport.getBoundingClientRect();
    marquee = {
      sx: e.clientX, sy: e.clientY,
      r,
      el: document.createElement('div'),
      additive: e.shiftKey
    };
    marquee.el.className = 'marquee';
    dom.viewport.appendChild(marquee.el);
    if (!e.shiftKey) NC.app.clearSelection();
    pan = null;
  }

  function onNodePointerDown(e) {
    if (linking) return;
    if (e.target.closest('.pin')) return;
    if (e.target.closest('input, select, textarea, .body-slot')) return;
    if (e.button !== 0) return;
    const nodeEl = e.target.closest('.node');
    if (!nodeEl) return;
    const id = nodeEl.dataset.id;
    if (NC.app.selectedEdge) {
      NC.app.selectedEdge = null;
      dom.wires.querySelectorAll('.wire.selected').forEach(el => el.classList.remove('selected'));
    }
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      if (NC.app.selection.has(id)) {
        NC.app.selection.delete(id);
        nodeEl.classList.remove('selected');
      } else {
        NC.app.selection.add(id);
        nodeEl.classList.add('selected');
      }
    } else if (!NC.app.selection.has(id)) {
      selectOnly(id);
    }
    const g = graph();
    const node = M.nodeById(g, id);
    if (!node) return;
    const idx = g.nodes.indexOf(node);
    if (idx >= 0) { g.nodes.splice(idx, 1); g.nodes.push(node); }
    nodeEl.parentNode.appendChild(nodeEl);

    drag = {
      mode: 'node',
      id,
      sx: e.clientX, sy: e.clientY,
      zoom: g.view.zoom,
      moved: false,
      starts: [...NC.app.selection].map(nid => {
        const n = M.nodeById(g, nid);
        return n ? { node: n, x: n.x, y: n.y } : null;
      }).filter(Boolean)
    };
    nodeEl.classList.add('dragging');
    e.preventDefault();
  }

  function selectOnly(id) {
    NC.app.selection.clear();
    NC.app.selection.add(id);
    dom.nodes.querySelectorAll('.node.selected').forEach(el => el.classList.remove('selected'));
    const el = dom.nodes.querySelector('.node[data-id="' + cssEsc(id) + '"]');
    if (el) el.classList.add('selected');
    NC.app.selectedEdge = null;
  }

  function onPointerMove(e) {
    const ptr = activePointers.get(e.pointerId);
    if (ptr) { ptr.x = e.clientX; ptr.y = e.clientY; }
    if (graph() && dom.viewport) {
      const vr = dom.viewport.getBoundingClientRect();
      if (e.clientX >= vr.left && e.clientX <= vr.right && e.clientY >= vr.top && e.clientY <= vr.bottom) {
        lastPointer = screenToGraph(e.clientX, e.clientY);
      }
    }

    if (pinch) { updatePinch(e); return; }

    if (drag && drag.mode === 'node') {
      const dx = (e.clientX - drag.sx) / drag.zoom;
      const dy = (e.clientY - drag.sy) / drag.zoom;
      if (!drag.moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      drag.moved = true;
      for (const s of drag.starts) {
        let nx = s.x + dx, ny = s.y + dy;
        if (!e.altKey) { nx = Math.round(nx / SNAP) * SNAP; ny = Math.round(ny / SNAP) * SNAP; }
        s.node.x = nx; s.node.y = ny;
        const el = dom.nodes.querySelector('.node[data-id="' + cssEsc(s.node.id) + '"]');
        if (el) { el.style.left = nx + 'px'; el.style.top = ny + 'px'; }
      }
      drawWires();
      return;
    }

    if (marquee) {
      const x = Math.min(marquee.sx, e.clientX), y = Math.min(marquee.sy, e.clientY);
      const w = Math.abs(e.clientX - marquee.sx), h = Math.abs(e.clientY - marquee.sy);
      Object.assign(marquee.el.style, {
        left: (x - marquee.r.left) + 'px', top: (y - marquee.r.top) + 'px',
        width: w + 'px', height: h + 'px'
      });
      const g = graph();
      const r = dom.viewport.getBoundingClientRect();
      NC.app.selection.clear();
      dom.nodes.querySelectorAll('.node').forEach(nodeEl => {
        const nr = nodeEl.getBoundingClientRect();
        const hit = !(nr.right < x || nr.left > x + w || nr.bottom < y || nr.top > y + h);
        if (hit) NC.app.selection.add(nodeEl.dataset.id);
        nodeEl.classList.toggle('selected', hit);
      });
      return;
    }

    if (pan) {
      graph().view.x = pan.vx + (e.clientX - pan.sx);
      graph().view.y = pan.vy + (e.clientY - pan.sy);
      applyView();
      return;
    }

    if (linking) {
      updateLinking(e);
    }
  }

  function onPointerUp(e) {
    activePointers.delete(e.pointerId);
    if (pinch) {
      if (activePointers.size < 2) pinch = null;
      return;
    }
    if (linking) { finishLinking(e); return; }
    if (drag && drag.mode === 'node') {
      const el = dom.nodes.querySelector('.node[data-id="' + cssEsc(drag.id) + '"]');
      if (el) el.classList.remove('dragging');
      const moved = drag.moved;
      drag = null;
      if (moved) {
        measurePins();
        drawWires();
        NC.app.markChanged({ code: true });
      }
      return;
    }
    if (marquee) {
      const m = marquee;
      marquee = null;
      m.el.remove();
      if (NC.app.selection.size) NC.app.selectionChanged();
      else NC.app.clearSelection();
      return;
    }
    if (pan) {
      pan = null;
      dom.viewport.classList.remove('panning');
      NC.app.scheduleSave();
    }
  }

  function beginPinch() {
    const pts = [...activePointers.values()].slice(0, 2);
    const g = graph();
    if (!g || pts.length < 2) return;
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    pinch = {
      dist: Math.max(1, dist),
      zoom: g.view.zoom,
      cx: (pts[0].x + pts[1].x) / 2,
      cy: (pts[0].y + pts[1].y) / 2,
      vx: g.view.x,
      vy: g.view.y
    };
  }

  function updatePinch(e) {
    const pts = [...activePointers.values()].slice(0, 2);
    if (pts.length < 2) return;
    const g = graph();
    const dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
    const cx = (pts[0].x + pts[1].x) / 2, cy = (pts[0].y + pts[1].y) / 2;
    const r = dom.viewport.getBoundingClientRect();
    const z = U.clamp(pinch.zoom * (dist / pinch.dist), 0.22, 2.6);
    const gx = (pinch.cx - r.left - pinch.vx) / pinch.zoom;
    const gy = (pinch.cy - r.top - pinch.vy) / pinch.zoom;
    g.view.zoom = z;
    g.view.x = (cx - r.left) - gx * z;
    g.view.y = (cy - r.top) - gy * z;
    applyView();
  }

  function cancelDrags() {
    cancelLinking();
    drag = null;
    if (marquee) { marquee.el.remove(); marquee = null; }
    pan = null;
    dom.viewport.classList.remove('panning');
  }

  function onKeyDown(e) {
    if (U.isTypingTarget(e.target)) return;
    if (NC.app && NC.app.view && NC.app.view !== 'workspace') return;
    if (!graph()) return;
    const mod = e.ctrlKey || e.metaKey;

    if (linking && !mod && !e.altKey && !e.repeat && e.key.length === 1 && e.key !== ' ') {
      e.preventDefault();
      const start = linking.from;
      const anchor = linking.anchorClient || { x: 0, y: 0 };
      const at = linking.point || anchor;
      cancelLinking();
      NC.ui.quickAdd({
        x: anchor.x, y: anchor.y,
        graphX: at.x, graphY: at.y,
        connectFrom: start,
        initialQuery: e.key
      });
      return;
    }

    if (e.code === 'Space' && !e.repeat) {
      spaceDown = true;
      dom.viewport.classList.add('space');
      e.preventDefault();
      return;
    }
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) NC.app.redo(); else NC.app.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); NC.app.redo(); return; }
    if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); NC.app.copySelection(); return; }
    if (mod && e.key.toLowerCase() === 'v') { e.preventDefault(); NC.app.pasteClipboard(); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); NC.app.duplicateSelection(); return; }
    if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      NC.app.selection = new Set(graph().nodes.map(n => n.id));
      NC.app.selectionChanged();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      NC.app.deleteSelection();
      return;
    }
    if (e.key === 'Escape') { cancelLinking(); NC.ui.closeMenus(); return; }
    if (e.key.toLowerCase() === 'f' && !mod) { fit(); return; }
  }

  function selectionChanged() {
    const g = graph(); if (!g) return;
    dom.nodes.querySelectorAll('.node').forEach(el => {
      el.classList.toggle('selected', NC.app.selection.has(el.dataset.id));
    });
    drawWires();
    NC.app.notifySelection();
  }

  function pinGraphPos(nodeId, pin, dir) {
    const g = graph(); if (!g) return null;
    const node = M.nodeById(g, nodeId);
    if (!node) return null;
    const off = pinAt(nodeId, pin, dir);
    if (!off) return null;
    return { x: node.x + off.x, y: node.y + off.y };
  }

  function clear() {
    if (dom.nodes) dom.nodes.innerHTML = '';
    if (dom.wires) dom.wires.innerHTML = '';
    pinPos.clear();
    cancelLinking();
    if (dom.hint) dom.hint.style.display = 'block';
    updateStats();
  }

  NC.canvas = {
    init, render, applyView, setView, zoomAt, zoomCenter, fit, focusNode,
    measurePins, measurePinsSoon, drawWires, updateStats, selectionChanged,
    screenToGraph, chainLength, cancelLinking, pinGraphPos, clear,
    lastPointerGraph: () => (lastPointer ? { x: lastPointer.x, y: lastPointer.y } : null)
  };
})();
