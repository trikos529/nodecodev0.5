/* NodeCode Studio — graph + collection model.
   Template grammar:
     ${name}   value tab stop  -> data input pin with an inline editor
     ${name?}  optional value  -> tab stop that vanishes when empty
     @{name}   statement stop  -> exec output drawn in the indented body
     \${ \@    literal escapes
   Body slots must sit alone on their line; nesting is expressed by the template,
   the compiler adds indentation.

   v0.6 adds node aliases (searchable names such as "print" for std::cout) and
   repository-relative graph paths so every graph JSON mirrors a source file. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const U = NC.util;

  const ACCEPTED_KINDS = new Set(['statement', 'expression']);
  const PIN_TYPES = new Set(['any', 'number', 'string', 'boolean', 'list', 'object']);

  /* Language packs are plain collections that also describe how to emit files
     for their language. A few presets keep imports friction-free. */
  const LANGUAGE_PRESETS = {
    javascript: { label: 'JavaScript', extension: 'js', comment: '//', indent: '2', emptyBody: '' },
    typescript: { label: 'TypeScript', extension: 'ts', comment: '//', indent: '2', emptyBody: '' },
    kotlin: { label: 'Kotlin', extension: 'kt', comment: '//', indent: '4', emptyBody: '' },
    swift: { label: 'Swift', extension: 'swift', comment: '//', indent: '4', emptyBody: '' },
    python: { label: 'Python', extension: 'py', comment: '#', indent: '4', emptyBody: 'pass' },
    csharp: { label: 'C#', extension: 'cs', comment: '//', indent: '4', emptyBody: '' },
    cpp: { label: 'C++', extension: 'cpp', comment: '//', indent: '4', emptyBody: '' },
    c: { label: 'C', extension: 'c', comment: '//', indent: '4', emptyBody: '' },
    rust: { label: 'Rust', extension: 'rs', comment: '//', indent: '4', emptyBody: '' },
    go: { label: 'Go', extension: 'go', comment: '//', indent: 'tab', emptyBody: '' },
    java: { label: 'Java', extension: 'java', comment: '//', indent: '4', emptyBody: '' },
    gdscript: { label: 'GDScript', extension: 'gd', comment: '#', indent: '4', emptyBody: 'pass' },
    lua: { label: 'Lua', extension: 'lua', comment: '--', indent: '2', emptyBody: '' },
    sql: { label: 'SQL', extension: 'sql', comment: '--', indent: '2', emptyBody: '' }
  };

  function languagePreset(language) {
    return LANGUAGE_PRESETS[String(language || '').toLowerCase()] || null;
  }

  function languageLabel(language) {
    const p = languagePreset(language);
    if (p) return p.label;
    if (!language || language === 'any') return 'Custom';
    const s = String(language);
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function graphBase(name) {
    const n = String(name || '').replace(/^\/+/, '');
    return n.includes('/') ? n : 'src/' + n;
  }

  function parseTemplate(tpl) {
    const rawLines = String(tpl == null ? '' : tpl).replace(/\r\n?/g, '\n').split('\n');
    const lines = [];
    const valueNames = [];
    const bodyNames = [];
    const errors = [];

    rawLines.forEach((raw, lineIndex) => {
      const line = raw.replace(/^\s+/, '');
      const segments = [];
      let buf = '';
      let i = 0;
      while (i < line.length) {
        const ch = line[i];
        if (ch === '\\' && (line[i + 1] === '$' || line[i + 1] === '@') && line[i + 2] === '{') {
          buf += line[i + 1] + '{';
          i += 3;
          continue;
        }
        if ((ch === '$' || ch === '@') && line[i + 1] === '{') {
          const end = line.indexOf('}', i + 2);
          if (end < 0) {
            errors.push('Line ' + (lineIndex + 1) + ': unterminated tab stop');
            buf += line[i]; i++;
            continue;
          }
          let name = line.slice(i + 2, end).trim();
          let optional = false;
          if (name.endsWith('?')) { optional = true; name = name.slice(0, -1).trim(); }
          if (!name) {
            errors.push('Line ' + (lineIndex + 1) + ': empty tab stop');
            i = end + 1; continue;
          }
          if (buf) { segments.push({ type: 'text', text: buf }); buf = ''; }
          if (ch === '$') {
            segments.push({ type: 'value', name, optional });
            if (!valueNames.includes(name)) valueNames.push(name);
          } else {
            segments.push({ type: 'body', name });
            if (!bodyNames.includes(name)) bodyNames.push(name);
          }
          i = end + 1;
          continue;
        }
        buf += ch; i++;
      }
      if (buf) segments.push({ type: 'text', text: buf });

      const bodySegs = segments.filter(s => s.type === 'body');
      if (bodySegs.length) {
        const stray = segments.filter(s => s.type !== 'body' && !(s.type === 'text' && !s.text.trim()));
        if (stray.length || bodySegs.length > 1) {
          errors.push('Line ' + (lineIndex + 1) + ': a body slot must be alone on its line');
        }
      }
      lines.push(segments);
    });

    return { lines, valueNames, bodyNames, errors, source: String(tpl == null ? '' : tpl) };
  }

  function normalizeField(raw, name) {
    const f = raw && typeof raw === 'object' ? raw : {};
    const type = PIN_TYPES.has(f.type) ? f.type : 'any';
    const ui = ['text', 'number', 'select', 'checkbox', 'textarea'].includes(f.ui) ? f.ui : 'text';
    return {
      name,
      label: f.label || name,
      ui,
      type,
      default: f.default == null ? '' : String(f.default),
      options: Array.isArray(f.options) ? f.options.map(String) : []
    };
  }

  function normalizeAliases(raw) {
    const list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? raw.split(',') : []);
    const out = [];
    for (const a of list) {
      const s = String(a == null ? '' : a).trim();
      if (s && !out.includes(s)) out.push(s);
      if (out.length >= 12) break;
    }
    return out;
  }

  function normalizeNode(raw, coll) {
    const errors = [];
    const node = {
      id: String(raw && raw.id || '').trim(),
      label: String(raw && raw.label || raw && raw.id || 'Node').trim(),
      category: String(raw && raw.category || 'General').trim(),
      kind: ACCEPTED_KINDS.has(raw && raw.kind) ? raw.kind : 'statement',
      template: String(raw && raw.template != null ? raw.template : ''),
      fields: {},
      notes: String(raw && raw.notes || ''),
      aliases: normalizeAliases(raw && raw.aliases),
      noExecIn: !!(raw && raw.noExecIn),
      noExecOut: !!(raw && raw.noExecOut),
      scope: raw && raw.scope ? String(raw.scope) : null,
      color: raw && raw.color ? String(raw.color) : null
    };
    node.callable = node.scope === 'function';
    if (raw && raw.source && typeof raw.source === 'object') {
      node.source = {
        file: String(raw.source.file || ''),
        startLine: Number(raw.source.startLine) || 0,
        endLine: Number(raw.source.endLine) || 0
      };
    }
    if (!node.id) errors.push('Node is missing an id');
    if (!node.template.trim()) errors.push('Node "' + node.id + '" has an empty template');
    if (raw && raw.terminal) node.noExecOut = true;

    const parsed = parseTemplate(node.template);
    parsed.errors.forEach(e => errors.push('Node "' + node.id + '": ' + e));

    // merge declared fields, then synthesize missing value slots as text fields
    const declared = raw && raw.fields && typeof raw.fields === 'object' ? raw.fields : {};
    Object.keys(declared).forEach(name => {
      node.fields[name] = normalizeField(declared[name], name);
    });
    parsed.valueNames.forEach(name => {
      if (!node.fields[name]) node.fields[name] = normalizeField(null, name);
    });
    parsed.bodyNames.forEach(name => {
      if (!node.fields[name]) node.fields[name] = normalizeField({ ui: 'text', label: name, type: 'any' }, name);
    });

    node.parsed = parsed;
    node.valueSlots = parsed.valueNames.slice();
    node.bodySlots = parsed.bodyNames.slice();
    node.outputType = PIN_TYPES.has(raw && raw.outputType) ? raw.outputType : 'any';
    node._errors = errors;
    return node;
  }

  function normalizeCollection(raw) {
    const errors = [];
    const language = String(raw && raw.language || 'any').trim();
    const preset = languagePreset(language) || {};
    const col = {
      format: 'nodecode-collection/1',
      id: String(raw && raw.id || '').trim(),
      name: String(raw && raw.name || raw && raw.id || 'Collection').trim(),
      language,
      languageLabel: String(raw && raw.languageLabel || languageLabel(language)).trim(),
      extension: String(raw && raw.extension || preset.extension || 'txt').replace(/^\./, '').trim().toLowerCase() || 'txt',
      indent: String(raw && raw.indent != null ? raw.indent : (preset.indent || '2')),
      comment: typeof (raw && raw.comment) === 'string' ? raw.comment : (preset.comment == null ? '//' : preset.comment),
      emptyBody: typeof (raw && raw.emptyBody) === 'string' ? raw.emptyBody : (preset.emptyBody || ''),
      color: String(raw && raw.color || '#7d8fa8').trim(),
      description: String(raw && raw.description || ''),
      categories: raw && typeof raw.categories === 'object' ? raw.categories : {},
      nodes: [],
      byId: {}
    };
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(col.id)) errors.push('Collection id must be slug-like');
    if (!raw || !Array.isArray(raw.nodes)) {
      return { collection: null, errors: errors.concat('Collection "' + col.id + '" has no nodes array') };
    }
    raw.nodes.forEach(rawNode => {
      const node = normalizeNode(rawNode, col);
      if (col.byId[node.id]) errors.push('Duplicate node id "' + node.id + '"');
      node.errors = node._errors || [];
      col.byId[node.id] = node;
      col.nodes.push(node);
      node.errors.forEach(e => errors.push(e));
    });
    return { collection: col, errors };
  }

  /* ---------- snippets / libraries ---------- */
  function buildLibrary(collections) {
    const lib = { collections: {}, byRef: {}, order: [] };
    collections.forEach(col => {
      if (!col) return;
      lib.collections[col.id] = col;
      lib.order.push(col.id);
      col.nodes.forEach(def => {
        lib.byRef[col.id + '/' + def.id] = { collection: col, def, ref: col.id + '/' + def.id };
      });
    });
    return lib;
  }

  function resolveRef(lib, ref) {
    return lib && lib.byRef ? lib.byRef[ref] || null : null;
  }

  function categoryColor(col, category) {
    if (col && col.categories && col.categories[category]) return col.categories[category];
    return col && col.color ? col.color : '#7d8fa8';
  }

  function fieldsInOrder(def) {
    return def.valueSlots.concat(def.bodySlots.filter(n => !def.valueSlots.includes(n)));
  }

  function defaultsFor(def) {
    const values = {};
    fieldsInOrder(def).forEach(name => {
      const f = def.fields[name];
      if (f && f.default !== '') values[name] = f.default;
    });
    return values;
  }

  function fieldMeta(def, name) {
    return def.fields[name] || { name, label: name, ui: 'text', type: 'any', default: '', options: [] };
  }

  /* Everything searchable for a node: id, label, aliases, category, notes and
     the collection language. "print" finds std::cout because of its aliases. */
  function searchText(def, col) {
    return [
      def.id, def.label, def.category, def.notes,
      (def.aliases || []).join(' '),
      col ? (col.name + ' ' + col.language + ' ' + (col.languageLabel || '')) : ''
    ].join(' ').toLowerCase();
  }

  function displayAlias(def) {
    return def && def.aliases && def.aliases.length ? def.aliases[0] : '';
  }

  /* Pin/slot fingerprint used to verify that a node has a faithful counterpart
     in another language pack before emitting code for it. */
  function defShape(def) {
    return {
      kind: def.kind,
      values: def.valueSlots.slice().sort(),
      bodies: def.bodySlots.slice().sort()
    };
  }

  function sameShape(a, b) {
    const sa = defShape(a), sb = defShape(b);
    return sa.kind === sb.kind &&
      JSON.stringify(sa.values) === JSON.stringify(sb.values) &&
      JSON.stringify(sa.bodies) === JSON.stringify(sb.bodies);
  }

  function fieldValue(node, def, name) {
    if (node.values && Object.prototype.hasOwnProperty.call(node.values, name)) return String(node.values[name]);
    const meta = fieldMeta(def, name);
    return meta.default;
  }

  function setFieldValue(node, name, value) {
    if (!node.values) node.values = {};
    if (value === '') delete node.values[name];
    else node.values[name] = String(value);
  }

  /* ---------- pins ---------- */
  function pinsFor(def) {
    const pins = [];
    if (def.kind === 'statement') {
      if (!def.noExecIn) pins.push({ key: 'exec', dir: 'in', kind: 'exec', label: 'exec' });
      if (!def.noExecOut) pins.push({ key: 'exec', dir: 'out', kind: 'exec', label: 'then' });
    } else {
      pins.push({ key: 'out', dir: 'out', kind: 'value', type: def.outputType || 'any', label: 'value' });
    }
    def.valueSlots.forEach(name => {
      const meta = fieldMeta(def, name);
      pins.push({ key: 'value:' + name, dir: 'in', kind: 'value', type: meta.type, label: meta.label || name, optional: false });
    });
    def.bodySlots.forEach(name => {
      pins.push({ key: 'body:' + name, dir: 'out', kind: 'exec', label: name, body: true });
    });
    return pins;
  }

  function pinInfo(def, key, dir) {
    const pins = pinsFor(def);
    return pins.find(p => p.key === key && (!dir || p.dir === dir)) || null;
  }

  function pinKind(def, key) {
    if (key === 'exec') return 'exec';
    if (key === 'out') return 'value';
    if (key.startsWith('body:')) return 'exec';
    if (key.startsWith('value:')) return 'value';
    return null;
  }

  function pinType(def, key) {
    if (key === 'out') return def.outputType || 'any';
    if (key.startsWith('value:')) return fieldMeta(def, key.slice(6)).type;
    if (key === 'exec') return 'exec';
    return 'any';
  }

  function pinLabel(def, key) {
    if (key === 'out') return 'value';
    if (key === 'exec') return 'exec';
    if (key.startsWith('body:')) return key.slice(5);
    if (key.startsWith('value:')) return fieldMeta(def, key.slice(6)).label;
    return key;
  }

  /* ---------- graph ---------- */
  function newGraph(name) {
    return {
      name,
      path: graphBase(name),
      nodes: [],
      edges: [],
      view: { x: 90, y: 70, zoom: 1 },
      output: null,
      codeOverride: false
    };
  }

  function nodeById(graph, id) { return graph.nodes.find(n => n.id === id) || null; }
  function edgeById(graph, id) { return graph.edges.find(e => e.id === id) || null; }

  function addNode(graph, lib, ref, x, y, values) {
    const hit = resolveRef(lib, ref);
    if (!hit) throw new Error('Unknown snippet: ' + ref);
    const node = {
      id: U.uid('n'),
      snippet: ref,
      x: Math.round(x || 0),
      y: Math.round(y || 0),
      values: values || defaultsFor(hit.def),
      label: ''
    };
    graph.nodes.push(node);
    return node;
  }

  function removeNodes(graph, ids) {
    const set = new Set(ids);
    graph.nodes = graph.nodes.filter(n => !set.has(n.id));
    graph.edges = graph.edges.filter(e => !set.has(e.from.node) && !set.has(e.to.node));
  }

  function incoming(graph, nodeId, key) {
    return graph.edges.filter(e => e.to.node === nodeId && (key == null || e.to.pin === key));
  }
  function outgoing(graph, nodeId, key) {
    return graph.edges.filter(e => e.from.node === nodeId && (key == null || e.from.pin === key));
  }
  function edgeBetween(graph, from, to) {
    return graph.edges.find(e =>
      e.from.node === from.node && e.from.pin === from.pin &&
      e.to.node === to.node && e.to.pin === to.pin) || null;
  }

  function valueExpressionAt(graph, node, key) {
    const inEdges = incoming(graph, node.id, key);
    return inEdges.length ? inEdges[0] : null;
  }

  function wouldDataCycle(graph, fromNodeId, toNodeId) {
    const seen = new Set();
    const stack = [fromNodeId];
    while (stack.length) {
      const cur = stack.pop();
      if (cur === toNodeId) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const e of graph.edges) {
        if (e.to.node === cur && e.to.pin.startsWith('value:')) stack.push(e.from.node);
      }
    }
    return false;
  }

  function wouldExecCycle(graph, fromNodeId, toNodeId) {
    const seen = new Set();
    const stack = [toNodeId];
    while (stack.length) {
      const cur = stack.pop();
      if (cur === fromNodeId) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const e of graph.edges) {
        if (e.from.node === cur && (e.from.pin === 'exec' || e.from.pin.startsWith('body:'))) {
          stack.push(e.to.node);
        }
      }
    }
    return false;
  }

  function canConnect(graph, lib, from, to) {
    if (!from || !to) return { ok: false, reason: 'Missing endpoint' };
    if (from.node === to.node) return { ok: false, reason: 'Cannot link a node to itself' };
    if (from.dir !== 'out') return { ok: false, reason: 'Links start at an output' };
    if (to.dir !== 'in') return { ok: false, reason: 'Links end at an input' };
    if (from.kind !== to.kind) return { ok: false, reason: 'Exec and value pins cannot mix' };

    const fromNode = nodeById(graph, from.node);
    const toNode = nodeById(graph, to.node);
    if (!fromNode || !toNode) return { ok: false, reason: 'Node not found' };
    const fromRef = resolveRef(lib, fromNode.snippet);
    const toRef = resolveRef(lib, toNode.snippet);
    if (!fromRef || !toRef) return { ok: false, reason: 'Snippet missing from library' };

    const fp = pinInfo(fromRef.def, from.pin, 'out');
    const tp = pinInfo(toRef.def, to.pin, 'in');
    if (!fp) return { ok: false, reason: 'No such output pin' };
    if (!tp) return { ok: false, reason: 'No such input pin' };

    if (from.kind === 'value') {
      const ft = fp.type || 'any';
      const tt = tp.type || 'any';
      if (ft !== 'any' && tt !== 'any' && ft !== tt) {
        return { ok: false, reason: 'Type mismatch: ' + ft + ' → ' + tt };
      }
      if (wouldDataCycle(graph, from.node, to.node)) {
        return { ok: false, reason: 'That would create a value loop' };
      }
      const existing = incoming(graph, to.node, to.pin);
      return { ok: true, edge: { from, to }, replace: existing.length ? existing[0] : null };
    }

    if (from.pin === 'exec' || from.pin.startsWith('body:') || fp.kind === 'exec') {
      if (wouldExecCycle(graph, from.node, to.node)) {
        return { ok: false, reason: 'That would create an execution loop' };
      }
      if (edgeBetween(graph, from, to)) return { ok: false, reason: 'Already linked' };
      const outEdges = outgoing(graph, from.node, from.pin);
      return { ok: true, edge: { from, to }, replace: outEdges.length ? outEdges[0] : null };
    }
    return { ok: false, reason: 'Unsupported connection' };
  }

  function connect(graph, from, to, replace) {
    if (replace) graph.edges = graph.edges.filter(e => e !== replace);
    if (to.pin.startsWith('value:')) {
      graph.edges = graph.edges.filter(e => !(e.to.node === to.node && e.to.pin === to.pin));
    }
    if (from.pin === 'exec' || from.pin.startsWith('body:')) {
      graph.edges = graph.edges.filter(e => !(e.from.node === from.node && e.from.pin === from.pin));
    }
    const edge = { id: U.uid('e'), from: { node: from.node, pin: from.pin }, to: { node: to.node, pin: to.pin } };
    graph.edges.push(edge);
    return edge;
  }

  function removeEdge(graph, id) {
    graph.edges = graph.edges.filter(e => e.id !== id);
  }

  function statementEntries(graph, lib) {
    const statementIds = new Set();
    graph.nodes.forEach(n => {
      const hit = resolveRef(lib, n.snippet);
      if (hit && hit.def.kind === 'statement') statementIds.add(n.id);
    });
    const hasIncomingExec = new Set();
    graph.edges.forEach(e => {
      if (statementIds.has(e.to.node) && e.to.pin === 'exec') hasIncomingExec.add(e.to.node);
    });
    return graph.nodes.filter(n => statementIds.has(n.id) && !hasIncomingExec.has(n.id));
  }

  /* ---------- IR ---------- */
  function serializeGraph(graph, project) {
    const refs = new Set(graph.nodes.map(n => n.snippet));
    const collections = [...new Set([...refs].map(r => r.split('/')[0]))];
    const targets = Array.isArray(project.targets) ? project.targets.slice(0, 2) : [];
    return {
      format: 'nodecode-ir/2',
      graph: graph.name,
      path: graphBase(graph.name),
      language: project.language || 'any',
      targets,
      collections,
      nodes: graph.nodes.map(n => {
        const out = {
          id: n.id,
          snippet: n.snippet,
          x: Math.round(n.x),
          y: Math.round(n.y),
          values: n.values || {}
        };
        if (n.label) out.label = n.label;
        return out;
      }),
      edges: graph.edges.map(e => ({ id: e.id, from: { ...e.from }, to: { ...e.to } })),
      view: {
        x: Math.round(graph.view.x * 100) / 100,
        y: Math.round(graph.view.y * 100) / 100,
        zoom: Math.round(graph.view.zoom * 1000) / 1000
      },
      output: graph.output || null,
      codeOverride: !!graph.codeOverride
    };
  }

  function hydrateGraph(ir, name) {
    const graph = newGraph(name);
    graph.path = graphBase(name);
    graph.nodes = Array.isArray(ir && ir.nodes) ? ir.nodes.filter(n => n && n.id && n.snippet).map(n => ({
      id: String(n.id),
      snippet: String(n.snippet),
      x: Number(n.x) || 0,
      y: Number(n.y) || 0,
      values: n.values && typeof n.values === 'object' ? { ...n.values } : {},
      label: n.label ? String(n.label) : ''
    })) : [];
    graph.edges = Array.isArray(ir && ir.edges) ? ir.edges
      .filter(e => e && e.from && e.to && e.from.node && e.to.node)
      .map(e => ({
        id: e.id || U.uid('e'),
        from: { node: String(e.from.node), pin: String(e.from.pin || 'exec') },
        to: { node: String(e.to.node), pin: String(e.to.pin || 'exec') }
      })) : [];
    if (ir && ir.view) {
      graph.view = {
        x: Number(ir.view.x) || 0,
        y: Number(ir.view.y) || 0,
        zoom: U.clamp(Number(ir.view.zoom) || 1, 0.2, 2.6)
      };
    }
    graph.output = ir && ir.output ? { ...ir.output } : null;
    graph.codeOverride = !!(ir && ir.codeOverride);
    return graph;
  }

  /* Graph names may be nested paths ("src/ui/panel"). Keeps them unique. */
  function uniqueGraphName(project, base) {
    const slug = U.slugifyPath(base, 'src/graph');
    const graphs = project && Array.isArray(project.graphs) ? project.graphs : [];
    if (!graphs.includes(slug)) return slug;
    let i = 2;
    while (graphs.includes(slug + '-' + i)) i++;
    return slug + '-' + i;
  }

  function defaultsFromProject(opts) {
    const presets = {
      javascript: { extension: 'js', comment: '//' },
      typescript: { extension: 'ts', comment: '//' },
      kotlin: { extension: 'kt', comment: '//' },
      swift: { extension: 'swift', comment: '//' },
      python: { extension: 'py', comment: '#' },
      csharp: { extension: 'cs', comment: '//' },
      cpp: { extension: 'cpp', comment: '//' },
      rust: { extension: 'rs', comment: '//' },
      go: { extension: 'go', comment: '//' },
      gdscript: { extension: 'gd', comment: '#' },
      lua: { extension: 'lua', comment: '--' },
      custom: { extension: 'txt', comment: '//' }
    };
    const p = presets[opts.language] || presets.custom;
    return {
      extension: opts.extension || p.extension,
      comment: opts.comment == null ? p.comment : opts.comment
    };
  }

  NC.model = {
    parseTemplate, normalizeCollection, normalizeAliases, buildLibrary, resolveRef,
    categoryColor, fieldsInOrder, defaultsFor, fieldMeta, fieldValue, setFieldValue,
    defShape, sameShape, languagePreset, languageLabel, graphBase,
    searchText, displayAlias,
    pinsFor, pinInfo, pinKind, pinType, pinLabel,
    newGraph, nodeById, edgeById, addNode, removeNodes,
    incoming, outgoing, edgeBetween, valueExpressionAt,
    canConnect, connect, removeEdge, wouldDataCycle, wouldExecCycle,
    statementEntries, serializeGraph, hydrateGraph, uniqueGraphName, defaultsFromProject
  };
})();
