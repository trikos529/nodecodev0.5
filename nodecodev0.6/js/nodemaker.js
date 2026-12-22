/* NodeCode Studio v0.6 — Node Maker.

   Author a node by marking up real code with comments:

     // @node print | Print to console
     // @alias print log echo
     // @category Output
     // @kind statement
     // @field text | text | string | "Hello"
     std::cout << ${text} << std::endl;
     // @end

   `@node … @end` selects the template, `@alias` adds search names, `@field`
   describes a slot, a line with `@{body}` is a statement connector. The live
   preview renders the actual node and the JSON that will be stored. Saving
   appends the node to an existing collection or creates a new one, scoped to
   the open project when it has room for another emit target. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const U = NC.util;
  const M = NC.model;

  const MARKERS = new Set([
    'node', 'end', 'alias', 'field', 'category', 'kind', 'output', 'notes',
    'scope', 'body', 'noexecin', 'noexecout', 'color', 'lang', 'template', 'label'
  ]);

  const SAMPLES = {
    cpp: [
      '// @node print | Print to console',
      '// @alias print log echo cout',
      '// @category Output',
      '// @field text | text | string | "Hello, world"',
      'std::cout << ${text} << std::endl;',
      '// @end'
    ].join('\n'),
    python: [
      '# @node print | Print a value',
      '# @alias print log echo',
      '# @category Output',
      '# @field text | text | string | "Hello, world"',
      'print(${text})',
      '# @end'
    ].join('\n'),
    kotlin: [
      '// @node print | Print a line',
      '// @alias print log echo',
      '// @category Output',
      '// @field text | text | string | "Hello, world"',
      'println(${text})',
      '// @end'
    ].join('\n'),
    swift: [
      '// @node print | Print a line',
      '// @alias print log echo',
      '// @category Output',
      '// @field text | text | string | "Hello, world"',
      'print(${text})',
      '// @end'
    ].join('\n'),
    javascript: [
      '// @node print | Log to the console',
      '// @alias print log echo',
      '// @category Output',
      '// @field text | text | string | "Hello, world"',
      'console.log(${text});',
      '// @end'
    ].join('\n'),
    csharp: [
      '// @node print | Print a line',
      '// @alias print log echo',
      '// @category Output',
      '// @field text | text | string | "Hello, world"',
      'Console.WriteLine(${text});',
      '// @end'
    ].join('\n'),
    gdscript: [
      '# @node print | Print a line',
      '# @alias print log echo',
      '# @category Output',
      '# @field text | text | string | "Hello, world"',
      'print(${text})',
      '# @end'
    ].join('\n'),
    lua: [
      '-- @node print | Print a line',
      '-- @alias print log echo',
      '-- @category Output',
      '-- @field text | text | string | "Hello, world"',
      'print(${text})',
      '-- @end'
    ].join('\n')
  };

  const dom = {};
  const state = {
    language: 'cpp',
    comment: '//',
    fields: {},
    aliases: [],
    parsed: null,
    raw: null,
    errors: [],
    ref: null,
    collectionId: null,
    nodeId: null,
    sampleLoaded: false,
    parseTimer: 0
  };

  /* ---------- init ---------- */
  function init() {
    dom.code = document.getElementById('maker-code');
    dom.gutter = document.getElementById('maker-gutter');
    dom.preview = document.getElementById('maker-preview');
    dom.meta = document.getElementById('maker-meta');
    dom.json = document.getElementById('maker-json');
    dom.fields = document.getElementById('maker-fields');
    dom.status = document.getElementById('maker-status');
    dom.lang = document.getElementById('maker-language');
    dom.target = document.getElementById('maker-target');
    dom.newName = document.getElementById('maker-new-collection');
    dom.file = document.getElementById('maker-file');
    dom.pos = document.getElementById('maker-pos');
    if (!dom.code) return;

    fillLanguages();
    bind();
    loadSample();
  }

  function fillLanguages() {
    if (!dom.lang) return;
    const seen = new Map();
    const lib = NC.app && NC.app.lib;
    if (lib) {
      for (const id of lib.order) {
        const col = lib.collections[id];
        if (!col) continue;
        if (!seen.has(col.language)) seen.set(col.language, col.languageLabel || col.language);
      }
    }
    for (const lang of ['cpp', 'python', 'kotlin', 'swift', 'javascript', 'csharp', 'typescript', 'rust', 'go', 'java', 'gdscript', 'lua']) {
      if (!seen.has(lang)) {
        const p = M.languagePreset(lang);
        if (p) seen.set(lang, p.label);
      }
    }
    dom.lang.innerHTML = '';
    for (const [value, label] of seen.entries()) {
      dom.lang.appendChild(NC.ui.h('option', { value, text: label }));
    }
    if (!seen.has(state.language)) state.language = [...seen.keys()][0] || 'cpp';
    dom.lang.value = state.language;
    state.comment = (M.languagePreset(state.language) || {}).comment || '//';
  }

  function bind() {
    dom.code.addEventListener('input', () => {
      state.sampleLoaded = false;
      updateGutter();
      updatePosition();
      clearTimeout(state.parseTimer);
      state.parseTimer = setTimeout(parseAndRender, 130);
    });
    dom.code.addEventListener('scroll', () => {
      dom.gutter.scrollTop = dom.code.scrollTop;
    });
    dom.code.addEventListener('keyup', updatePosition);
    dom.code.addEventListener('click', updatePosition);

    dom.code.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        insertText('  ');
      }
    });

    dom.lang.addEventListener('change', () => {
      state.language = dom.lang.value;
      state.comment = (M.languagePreset(state.language) || {}).comment || '//';
      if (dom.file) dom.file.textContent = 'node.' + ((M.languagePreset(state.language) || {}).extension || 'txt');
      parseAndRender();
    });

    document.getElementById('maker-sample').addEventListener('click', loadSample);
    document.getElementById('maker-open').addEventListener('click', openLoadMenu);
    document.getElementById('maker-mark-node').addEventListener('click', markNode);
    document.getElementById('maker-mark-field').addEventListener('click', markField);
    document.getElementById('maker-mark-body').addEventListener('click', markBody);
    document.getElementById('maker-clear').addEventListener('click', () => {
      dom.code.value = '';
      state.ref = null;
      parseAndRender();
      dom.code.focus();
    });
    document.getElementById('maker-save-existing').addEventListener('click', saveExisting);
    document.getElementById('maker-save-new').addEventListener('click', saveNew);
    document.getElementById('maker-ai').addEventListener('click', () => {
      NC.ai.openDialog({ language: state.language });
    });
    if (dom.newName) {
      dom.newName.addEventListener('input', () => {
        const has = !!dom.newName.value.trim();
        document.getElementById('maker-save-new').disabled = !has;
        document.getElementById('maker-save-existing').disabled = has;
      });
    }
  }

  function loadSample() {
    state.language = (dom.lang && dom.lang.value) || state.language;
    state.comment = (M.languagePreset(state.language) || {}).comment || '//';
    dom.code.value = SAMPLES[state.language] || SAMPLES.cpp;
    state.sampleLoaded = true;
    if (dom.file) dom.file.textContent = 'node.' + ((M.languagePreset(state.language) || {}).extension || 'txt');
    updateGutter();
    parseAndRender();
  }

  function onShow() {
    fillLanguages();
    refreshTargets();
    if (!dom.code.value.trim()) { loadSample(); return; }
    updateGutter();
    updatePosition();
    renderPreview();
    renderFields();
    renderJson();
    renderStatus();
  }

  /* ---------- small editor helpers ---------- */
  function updateGutter() {
    if (!dom.gutter || !dom.code) return;
    const lines = dom.code.value.split('\n').length;
    const nums = [];
    for (let i = 1; i <= lines; i++) nums.push(i);
    dom.gutter.textContent = nums.join('\n');
  }

  function updatePosition() {
    if (!dom.pos || !dom.code) return;
    const upto = dom.code.value.slice(0, dom.code.selectionStart);
    const lines = upto.split('\n');
    dom.pos.textContent = 'Ln ' + lines.length + ', Col ' + (lines[lines.length - 1].length + 1);
  }

  function insertText(text) {
    const ta = dom.code;
    const s = ta.selectionStart, e = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
    ta.selectionStart = ta.selectionEnd = s + text.length;
    updateGutter();
    updatePosition();
    parseAndRender();
  }

  function selectedText() {
    const ta = dom.code;
    return ta.value.slice(ta.selectionStart, ta.selectionEnd);
  }

  function commentPrefix() {
    return state.comment || '//';
  }

  /* ---------- marker parsing ---------- */
  function markerOf(line, comment) {
    let body = String(line || '').trim();
    if (!body) return null;
    if (comment && body.startsWith(comment)) {
      body = body.slice(comment.length).trim();
    } else {
      const m = body.match(/^(\/\/|#|--|;|\/\*|<!--|\*)\s*/);
      if (m) body = body.slice(m[0].length).trim();
    }
    if (body.endsWith('-->')) body = body.slice(0, -3).trim();
    const mm = body.match(/^@([a-zA-Z][\w-]*)\b\s*(.*)$/);
    if (!mm) return null;
    const name = mm[1].toLowerCase();
    if (!MARKERS.has(name)) return null;
    return { name, rest: mm[2].trim() };
  }

  function dedent(lines) {
    const indents = lines
      .filter(l => l.trim())
      .map(l => (l.match(/^[ \t]*/) || [''])[0].length);
    const min = indents.length ? Math.min(...indents) : 0;
    return lines.map(l => l.slice(Math.min(min, (l.match(/^[ \t]*/) || [''])[0].length)));
  }

  function splitList(text) {
    return String(text || '')
      .split(/[,;]+|\s+/)
      .map(s => s.trim())
      .filter(Boolean);
  }

  function splitPipes(text) {
    const parts = [];
    let buf = '';
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '|') {
        if (s[i + 1] === '|') { buf += '||'; i++; continue; }
        parts.push(buf); buf = '';
        continue;
      }
      buf += s[i];
    }
    parts.push(buf);
    return parts.map(p => p.trim());
  }

  function parseFieldDecl(rest, errors, lineNo) {
    const parts = splitPipes(rest);
    const name = (parts[0] || '').replace(/[^\w-]/g, '');
    if (!name) {
      errors.push('Line ' + lineNo + ': @field needs a name');
      return null;
    }
    const label = parts[1] || name;
    const type = ['any', 'number', 'string', 'boolean', 'list', 'object'].includes(parts[2])
      ? parts[2] : 'any';
    const def = parts[3] == null ? '' : parts[3];
    const ui = ['text', 'number', 'select', 'checkbox', 'textarea'].includes(parts[4])
      ? parts[4] : (type === 'number' ? 'number' : 'text');
    const options = parts[5] ? parts[5].split(',').map(s => s.trim()).filter(Boolean) : [];
    return { name, label, type, default: def, ui, options };
  }

  function finalizeBlock(block, out, errors) {
    const header = String(block.header || '').trim();
    if (!header) {
      errors.push('Line ' + (block.line + 1) + ': @node needs an id');
      return;
    }
    const meta = block.meta || {};
    const bar = header.indexOf('|');
    const id = (bar >= 0 ? header.slice(0, bar) : header).trim().replace(/[^\w-]/g, '');
    const label = (bar >= 0 ? header.slice(bar + 1).trim() : '') || (meta.label || '').trim() || id;
    if (!id) {
      errors.push('Line ' + (block.line + 1) + ': @node id is empty after sanitizing');
      return;
    }

    const template = dedent(block.templateLines).join('\n').replace(/^\n+|\n+$/g, '');
    const parsed = M.parseTemplate(template);
    parsed.errors.forEach(e => errors.push('@' + id + ': ' + e));

    const fields = {};
    for (const name of parsed.valueNames) {
      const declared = meta.fields && meta.fields[name];
      fields[name] = declared || {
        name, label: name, type: 'any', default: '',
        ui: 'text', options: []
      };
    }
    /* fields declared but not present as a slot are dropped with a warning */
    Object.keys(meta.fields || {}).forEach(name => {
      if (!fields[name]) errors.push('@' + id + ': field "' + name + '" is declared but never used as ${' + name + '}');
    });

    const raw = {
      id,
      label,
      category: meta.category || 'Custom',
      kind: meta.kind === 'expression' ? 'expression' : 'statement',
      template,
      aliases: meta.aliases || [],
      fields,
      notes: meta.notes || '',
      scope: meta.scope === 'function' ? 'function' : null,
      outputType: ['any', 'number', 'string', 'boolean', 'list', 'object'].includes(meta.outputType)
        ? meta.outputType : 'any',
      noExecIn: !!meta.noExecIn,
      noExecOut: !!meta.noExecOut,
      color: meta.color || null,
      parsed,
      valueSlots: parsed.valueNames,
      bodySlots: parsed.bodyNames,
      line: block.line
    };
    out.push(raw);
  }

  function parse(text) {
    const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    const comment = commentPrefix();
    const nodes = [];
    const errors = [];
    let block = null;

    lines.forEach((line, idx) => {
      const mk = markerOf(line, comment);

      if (mk && mk.name === 'node') {
        if (block) {
          finalizeBlock(block, nodes, errors);
          errors.push('Line ' + (block.line + 1) + ': @node block is missing @end before line ' + (idx + 1));
        }
        block = { header: mk.rest, meta: { fields: {} }, templateLines: [], line: idx };
        return;
      }
      if (mk && mk.name === 'end') {
        if (block) {
          finalizeBlock(block, nodes, errors);
          block = null;
        } else {
          errors.push('Line ' + (idx + 1) + ': @end without @node');
        }
        return;
      }
      if (!block) {
        if (mk) errors.push('Line ' + (idx + 1) + ': @' + mk.name + ' outside a @node block');
        return;
      }

      if (!mk) { block.templateLines.push(line); return; }

      switch (mk.name) {
        case 'alias':
          block.meta.aliases = M.normalizeAliases(splitList(mk.rest));
          break;
        case 'field': {
          const f = parseFieldDecl(mk.rest, errors, idx + 1);
          if (f) block.meta.fields[f.name] = f;
          break;
        }
        case 'category':
          block.meta.category = mk.rest;
          break;
        case 'kind':
          block.meta.kind = mk.rest.toLowerCase() === 'expression' ? 'expression' : 'statement';
          break;
        case 'output':
          block.meta.outputType = mk.rest.toLowerCase();
          break;
        case 'scope':
          block.meta.scope = mk.rest.toLowerCase();
          break;
        case 'notes':
          block.meta.notes = mk.rest;
          break;
        case 'color':
          block.meta.color = mk.rest;
          break;
        case 'noexecin':
          block.meta.noExecIn = true;
          break;
        case 'noexecout':
          block.meta.noExecOut = true;
          break;
        case 'body':
          block.templateLines.push(mk.rest ? '@{' + mk.rest.replace(/[{}]/g, '') + '}' : '@{body}');
          break;
        case 'label':
          block.meta.label = mk.rest;
          break;
        case 'lang':
        case 'template':
          /* accepted for round-tripping generated files */
          break;
        default:
          block.templateLines.push(line);
      }
    });

    if (block) {
      finalizeBlock(block, nodes, errors);
      errors.push('Line ' + (block.line + 1) + ': @node block is missing @end');
    }
    return { nodes, errors };
  }

  /* ---------- render ---------- */
  function parseAndRender() {
    const res = parse(dom.code.value);
    state.errors = res.errors.slice();
    state.raw = res.nodes[0] || null;
    state.parsed = state.raw ? state.raw.parsed : null;
    state.fields = state.raw ? U.deepClone(state.raw.fields) : {};
    if (state.raw) {
      state.raw.parsed.valueNames.forEach(name => {
        if (!state.fields[name]) {
          state.fields[name] = { name, label: name, type: 'any', default: '', ui: 'text', options: [] };
        }
      });
    }
    state.aliases = state.raw ? state.raw.aliases.slice() : [];

    if (res.nodes.length > 1) {
      state.errors.push(res.nodes.length + ' nodes found — the preview shows the first one; saving writes it.');
    }

    renderPreview();
    renderFields();
    renderJson();
    renderStatus();
    refreshTargets();
  }

  function fieldMetaFor(name) {
    const f = state.fields[name];
    return f || { name, label: name, ui: 'text', type: 'any', default: '', options: [] };
  }

  function mixHex(hex, base, amount) {
    const parseHex = (h) => {
      h = String(h || '').replace('#', '');
      if (h.length === 3) h = h.split('').map(c => c + c).join('');
      const n = parseInt(h, 16);
      return isNaN(n) ? [125, 143, 168] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const a = parseHex(hex), b = parseHex(base);
    const c = a.map((v, i) => Math.round(v + (b[i] - v) * (1 - amount)));
    return 'rgb(' + c.join(',') + ')';
  }

  function renderPreview() {
    dom.preview.innerHTML = '';
    const raw = state.raw;
    if (!raw) {
      dom.preview.appendChild(NC.ui.h('div', { class: 'palette-empty', text: 'No @node block yet — mark some code to begin.' }));
      dom.meta.innerHTML = '';
      return;
    }

    const targetColId = state.collectionId || (dom.target && dom.target.value) || null;
    const col = targetColId && NC.app.lib ? NC.app.lib.collections[targetColId] : null;
    const color = raw.color || (col ? M.categoryColor(col, raw.category) : '#7d8fa8');

    const el = NC.ui.h('div', { class: 'node' });
    el.style.setProperty('--cat', color);
    el.style.setProperty('--head', mixHex(color, '#2a2a2a', 0.62));

    const head = NC.ui.h('div', { class: 'node-head' },
      NC.ui.h('span', { class: 'cat-dot' }),
      NC.ui.h('span', { class: 'title', text: raw.label || raw.id || 'Node' })
    );
    if (raw.aliases && raw.aliases.length) {
      head.appendChild(NC.ui.h('span', { class: 'alias-chip', text: raw.aliases[0], title: 'Aliases: ' + raw.aliases.join(', ') }));
    }
    head.appendChild(NC.ui.h('span', { class: 'kind-tag', text: raw.kind === 'expression' ? 'value' : 'flow' }));
    el.appendChild(head);

    const code = NC.ui.h('div', { class: 'node-code' });
    const seen = new Set();
    raw.parsed.lines.forEach(segs => {
      const bodySeg = segs.length === 1 && segs[0].type === 'body' ? segs[0] : null;
      if (bodySeg) {
        code.appendChild(NC.ui.h('div', { class: 'body-slot' },
          NC.ui.h('span', { class: 'slot-label', text: bodySeg.name }),
          NC.ui.h('span', { class: 'slot-count', text: 'empty' })
        ));
        return;
      }
      const line = NC.ui.h('div', { class: 'code-line' });
      segs.forEach(seg => {
        if (seg.type === 'text') {
          line.appendChild(NC.ui.h('span', { class: 'txt', text: seg.text }));
          return;
        }
        if (seg.type !== 'value') return;
        const meta = fieldMetaFor(seg.name);
        const value = meta.default == null ? '' : String(meta.default);
        const wrap = NC.ui.h('span', { class: 'slot' });
        if (!seen.has(seg.name)) {
          seen.add(seg.name);
          const pin = NC.ui.h('span', { class: 'pin in field-pin value' });
          pin.style.setProperty('--pin', '#6a9bd9');
          wrap.appendChild(pin);
        }
        if (meta.ui === 'checkbox') {
          wrap.appendChild(NC.ui.h('input', {
            class: 'val', type: 'checkbox', checked: String(value).toLowerCase() === 'true' ? 'checked' : null,
            disabled: 'true'
          }));
        } else if (meta.ui === 'select' && meta.options && meta.options.length) {
          const sel = NC.ui.h('select', { class: 'val', disabled: 'true' });
          meta.options.forEach(o => sel.appendChild(NC.ui.h('option', { value: o, text: o })));
          if (!meta.options.includes(value) && value) sel.appendChild(NC.ui.h('option', { value, text: value }));
          sel.value = value || meta.options[0];
          wrap.appendChild(sel);
        } else {
          const inp = NC.ui.h('input', {
            class: 'val' + (value === '' ? ' empty' : ''), type: 'text', value,
            placeholder: seg.optional ? 'optional' : seg.name, readonly: 'true'
          });
          inp.size = Math.max(2, Math.min(30, (value || seg.name).length + 1));
          wrap.appendChild(inp);
        }
        line.appendChild(wrap);
      });
      if (!line.childNodes.length) line.appendChild(NC.ui.h('span', { class: 'txt', text: ' ' }));
      code.appendChild(line);
    });
    el.appendChild(code);

    if (raw.kind === 'statement') {
      if (!raw.noExecIn) el.appendChild(NC.ui.h('span', { class: 'pin in exec', title: 'exec in' }));
      if (!raw.noExecOut) el.appendChild(NC.ui.h('span', { class: 'pin out exec', title: 'exec out' }));
    } else {
      const pin = NC.ui.h('span', { class: 'pin out value', title: 'value out' });
      pin.style.top = '34px';
      el.appendChild(pin);
    }
    raw.parsed.bodyNames.forEach(name => {
      const pin = NC.ui.h('span', { class: 'pin out body-pin', title: 'body · ' + name });
      pin.style.top = '62%';
      el.appendChild(pin);
    });

    dom.preview.appendChild(el);

    const tags = [];
    tags.push({ text: raw.id || 'no id', ok: !!raw.id });
    tags.push({ text: raw.kind === 'expression' ? 'value node' : 'statement' });
    tags.push({ text: raw.parsed.valueNames.length + ' field' + (raw.parsed.valueNames.length === 1 ? '' : 's') });
    if (raw.parsed.bodyNames.length) tags.push({ text: raw.parsed.bodyNames.length + ' body' });
    if (raw.aliases.length) tags.push({ text: 'alias: ' + raw.aliases.join(' / ') });
    if (raw.scope === 'function') tags.push({ text: 'scope' });
    if (state.errors.length) tags.push({ text: state.errors.length + ' issue' + (state.errors.length === 1 ? '' : 's'), err: true });

    dom.meta.innerHTML = '';
    tags.forEach(t => {
      dom.meta.appendChild(NC.ui.h('span', {
        class: 'tag' + (t.ok === false ? ' err' : t.err ? ' err' : t.ok ? ' ok' : ''),
        text: t.text
      }));
    });
  }

  function renderFields() {
    dom.fields.innerHTML = '';
    const raw = state.raw;
    const head = NC.ui.h('div', { class: 'fields-head' },
      NC.ui.h('b', { text: 'Fields' }),
      NC.ui.h('span', { class: 'hint', text: raw ? 'Defaults are shown in the preview; type, ui and default are stored in the JSON.' : '' })
    );
    dom.fields.appendChild(head);
    if (!raw || !raw.parsed.valueNames.length) {
      dom.fields.appendChild(NC.ui.h('div', { class: 'hint', text: 'Add ${value} slots in the editor — each one becomes a field and an input pin.' }));
      return;
    }

    const table = NC.ui.h('table', { class: 'field-table' });
    const thead = NC.ui.h('thead', {}, NC.ui.h('tr', {},
      NC.ui.h('th', { text: 'Slot' }),
      NC.ui.h('th', { text: 'Label' }),
      NC.ui.h('th', { text: 'Type' }),
      NC.ui.h('th', { text: 'Default' }),
      NC.ui.h('th', { text: 'UI' })
    ));
    table.appendChild(thead);
    const tbody = NC.ui.h('tbody');

    raw.parsed.valueNames.forEach(name => {
      const f = fieldMetaFor(name);
      const label = NC.ui.h('input', { type: 'text', value: f.label });
      label.addEventListener('input', () => {
        f.label = label.value;
        renderPreview();
        renderJson();
      });
      const type = NC.ui.h('select', {});
      ['any', 'number', 'string', 'boolean', 'list', 'object'].forEach(t =>
        type.appendChild(NC.ui.h('option', { value: t, text: t })));
      type.value = f.type;
      type.addEventListener('change', () => { f.type = type.value; renderPreview(); renderJson(); });

      const def = NC.ui.h('input', { type: 'text', value: f.default });
      def.addEventListener('input', () => { f.default = def.value; renderPreview(); renderJson(); });

      const ui = NC.ui.h('select', {});
      ['text', 'number', 'select', 'checkbox', 'textarea'].forEach(u =>
        ui.appendChild(NC.ui.h('option', { value: u, text: u })));
      ui.value = f.ui;
      ui.addEventListener('change', () => { f.ui = ui.value; renderPreview(); renderJson(); });

      tbody.appendChild(NC.ui.h('tr', {},
        NC.ui.h('td', {}, NC.ui.h('span', { class: 'mono', text: '${' + name + '}' })),
        NC.ui.h('td', {}, label),
        NC.ui.h('td', {}, type),
        NC.ui.h('td', {}, def),
        NC.ui.h('td', {}, ui)
      ));
    });

    raw.parsed.bodyNames.forEach(name => {
      tbody.appendChild(NC.ui.h('tr', {},
        NC.ui.h('td', {}, NC.ui.h('span', { class: 'mono', text: '@{' + name + '}' })),
        NC.ui.h('td', {}, NC.ui.h('span', { class: 'hint', text: 'statement body' })),
        NC.ui.h('td', {}, NC.ui.h('span', { class: 'hint', text: 'exec' })),
        NC.ui.h('td', {}, NC.ui.h('span', { class: 'hint', text: '—' })),
        NC.ui.h('td', {})
      ));
    });

    table.appendChild(tbody);
    dom.fields.appendChild(table);
  }

  function buildRawNode() {
    const raw = state.raw;
    if (!raw) return null;
    const fields = {};
    for (const name of Object.keys(state.fields)) {
      const f = state.fields[name];
      const out = { label: f.label || name, ui: f.ui || 'text', type: f.type || 'any', default: f.default == null ? '' : String(f.default) };
      if (f.options && f.options.length) out.options = f.options.slice();
      fields[name] = out;
    }
    const node = {
      id: raw.id,
      label: raw.label || raw.id,
      category: raw.category || 'Custom',
      kind: raw.kind === 'expression' ? 'expression' : 'statement',
      template: raw.template,
      fields,
      aliases: (raw.aliases || []).slice()
    };
    if (raw.notes) node.notes = raw.notes;
    if (raw.scope) node.scope = raw.scope;
    if (raw.kind === 'expression') node.outputType = raw.outputType || 'any';
    if (raw.noExecIn) node.noExecIn = true;
    if (raw.noExecOut) node.noExecOut = true;
    if (raw.color) node.color = raw.color;
    return node;
  }

  function renderJson() {
    const node = buildRawNode();
    dom.json.textContent = node ? JSON.stringify(node, null, 2) : '{\n  "hint": "Mark code with @node … @end to see the node JSON."\n}';
  }

  function renderStatus() {
    if (!dom.status) return;
    const errs = state.errors.length;
    const slots = state.raw ? state.raw.parsed.valueNames.length : 0;
    dom.status.textContent = errs ? errs + ' issue' + (errs === 1 ? '' : 's') : slots + ' field' + (slots === 1 ? '' : 's');
    dom.status.style.color = errs ? 'var(--err)' : 'var(--dim)';
  }

  function refreshTargets() {
    if (!dom.target) return;
    const lib = NC.app && NC.app.lib;
    const cols = lib ? lib.order.map(id => lib.collections[id]).filter(Boolean) : [];
    const keep = dom.target.value || state.collectionId || '';
    dom.target.innerHTML = '';
    if (!cols.length) {
      dom.target.appendChild(NC.ui.h('option', { value: '', text: 'No collections yet' }));
    } else {
      cols.forEach(col => {
        const suffix = col.language === state.language ? '' : ' · ' + (col.languageLabel || col.language);
        dom.target.appendChild(NC.ui.h('option', { value: col.id, text: col.name + suffix }));
      });
      const hit = cols.find(c => c.id === keep);
      dom.target.value = hit ? hit.id : cols[0].id;
    }
    if (dom.newName && dom.newName.value.trim()) {
      document.getElementById('maker-save-new').disabled = false;
      document.getElementById('maker-save-existing').disabled = true;
    } else {
      document.getElementById('maker-save-new').disabled = true;
      document.getElementById('maker-save-existing').disabled = false;
    }
  }

  /* ---------- marker buttons ---------- */
  function markNode() {
    const ta = dom.code;
    const text = ta.value;
    const s = ta.selectionStart, e = ta.selectionEnd;
    const hasSel = e > s;
    if (!hasSel && state.raw && text.trim()) {
      U.toast('Select the code to wrap — the editor already contains a @node block.', 'warn');
      return;
    }
    const sel = hasSel ? text.slice(s, e) : text;
    if (!sel.trim()) { U.toast('Select some code (or write some) first.', 'warn'); return; }

    const comment = commentPrefix();
    const slug = U.slugify((sel.match(/[A-Za-z_][\w]*/g) || ['node']).slice(-1)[0], 'node').replace(/-/g, '_');
    const id = state.raw ? state.raw.id : slug;
    const label = state.raw ? state.raw.label : id.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const header = comment + ' @node ' + id + ' | ' + label;
    const footer = comment + ' @end';

    const body = sel.replace(/^\n+|\n+$/g, '');
    const wrapped = header + '\n' + body + '\n' + footer;
    const next = hasSel ? text.slice(0, s) + wrapped + text.slice(e) : wrapped;
    ta.value = next;
    ta.selectionStart = hasSel ? s : 0;
    ta.selectionEnd = hasSel ? s + wrapped.length : wrapped.length;
    updateGutter();
    parseAndRender();
    U.toast('Wrapped in @node — rename it in the first line.', 'ok', 2600);
  }

  function markField() {
    const ta = dom.code;
    const s = ta.selectionStart, e = ta.selectionEnd;
    if (e <= s) { U.toast('Select the text that should become a field.', 'warn'); return; }
    const sel = ta.value.slice(s, e);
    let name = U.slugify(sel.trim(), 'value').replace(/-/g, '_').slice(0, 24) || 'value';
    const used = new Set(state.raw ? state.raw.parsed.valueNames : []);
    if (used.has(name)) {
      let n = 2;
      while (used.has(name + '_' + n)) n++;
      name = name + '_' + n;
    }
    const token = '${' + name + '}';
    ta.value = ta.value.slice(0, s) + token + ta.value.slice(e);
    ta.selectionStart = s + token.length;
    ta.selectionEnd = s + token.length;
    updateGutter();
    parseAndRender();
    dom.code.focus();
  }

  function markBody() {
    const ta = dom.code;
    const pos = ta.selectionStart;
    const text = ta.value;
    const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
    const indent = (text.slice(lineStart).match(/^[ \t]*/) || [''])[0];
    const insert = (pos > 0 && text[pos - 1] !== '\n' ? '\n' : '') + indent + '@{body}\n';
    ta.value = text.slice(0, pos) + insert + text.slice(pos);
    ta.selectionStart = ta.selectionEnd = pos + insert.length;
    updateGutter();
    parseAndRender();
    dom.code.focus();
  }

  /* ---------- load existing ---------- */
  function openLoadMenu() {
    const lib = NC.app && NC.app.lib;
    if (!lib) return;
    const items = [];
    for (const id of lib.order) {
      const col = lib.collections[id];
      if (!col) continue;
      col.nodes.forEach(def => {
        items.push({
          group: col.name,
          label: def.label,
          hint: def.id,
          color: M.categoryColor(col, def.category),
          keywords: M.searchText(def, col),
          onClick: () => loadRef(id + '/' + def.id)
        });
      });
    }
    if (!items.length) { U.toast('No nodes in the library yet.', 'warn'); return; }
    NC.ui.menu({
      x: window.innerWidth * 0.3,
      y: 96,
      width: 340,
      items,
      search: true,
      searchPlaceholder: 'Find a node to edit…'
    });
  }

  function markersFromDef(def, comment) {
    const c = comment || '//';
    const lines = [c + ' @node ' + def.id + ' | ' + def.label];
    if (def.aliases && def.aliases.length) lines.push(c + ' @alias ' + def.aliases.join(' '));
    if (def.category) lines.push(c + ' @category ' + def.category);
    if (def.kind === 'expression') {
      lines.push(c + ' @kind expression');
      lines.push(c + ' @output ' + (def.outputType || 'any'));
    }
    if (def.scope === 'function') lines.push(c + ' @scope function');
    if (def.noExecIn) lines.push(c + ' @noexecin');
    if (def.noExecOut) lines.push(c + ' @noexecout');
    if (def.notes) lines.push(c + ' @notes ' + def.notes);
    if (def.color) lines.push(c + ' @color ' + def.color);
    Object.keys(def.fields || {}).forEach(name => {
      const f = def.fields[name];
      if (def.bodySlots && def.bodySlots.includes(name)) return;
      const parts = [name, f.label || name, f.type || 'any', f.default == null ? '' : String(f.default), f.ui || 'text'];
      if (f.options && f.options.length) parts.push(f.options.join(','));
      lines.push(c + ' @field ' + parts.join(' | '));
    });
    lines.push(def.template);
    lines.push(c + ' @end');
    return lines.join('\n');
  }

  function loadRef(ref) {
    const lib = NC.app && NC.app.lib;
    const hit = lib && lib.byRef[ref];
    if (!hit) { U.toast('That node is no longer in the library.', 'warn'); return; }
    const col = hit.collection;
    state.language = col.language;
    state.comment = col.comment;
    if (dom.lang) dom.lang.value = col.language;
    state.ref = ref;
    state.collectionId = col.id;
    state.nodeId = hit.def.id;
    dom.code.value = markersFromDef(hit.def, col.comment);
    if (dom.file) dom.file.textContent = 'node.' + (col.extension || 'txt');
    if (dom.target) dom.target.value = col.id;
    if (dom.newName) dom.newName.value = '';
    updateGutter();
    parseAndRender();
    dom.code.focus();
    U.toast('Loaded ' + col.name + ' / ' + hit.def.label, 'ok', 2200);
  }

  /* ---------- save ---------- */
  function validate() {
    const node = buildRawNode();
    if (!node) { U.toast('Add a @node block first.', 'warn'); return null; }
    if (!node.id) { U.toast('The node needs an id.', 'warn'); return null; }
    if (!node.template.trim()) { U.toast('The template is empty.', 'warn'); return null; }
    if (state.errors.length) {
      const fatal = state.errors.filter(e => !/never used|nodes found/.test(e));
      if (fatal.length) {
        U.toast(fatal[0], 'err', 4200);
        return null;
      }
    }
    return node;
  }

  async function saveExisting() {
    const node = validate();
    if (!node) return;
    const colId = dom.target.value;
    const col = NC.app.lib && NC.app.lib.collections[colId];
    if (!col) { U.toast('Pick a collection (or create one).', 'warn'); return; }

    if (col.language !== state.language) {
      const ok = await NC.ui.confirm({
        title: 'Language mismatch',
        message: 'This collection is ' + (col.languageLabel || col.language) + ' but the markers are for ' + M.languageLabel(state.language) + '. Templates will not compile unless they use the collection language. Add anyway?',
        confirmLabel: 'Add anyway'
      });
      if (!ok) return;
    }

    const raw = NC.app.rawCollection(col);
    if (node.category && !raw.categories[node.category]) raw.categories[node.category] = col.color;
    const idx = raw.nodes.findIndex(n => n.id === node.id);
    const replacing = idx >= 0;
    if (replacing) raw.nodes[idx] = node;
    else raw.nodes.push(node);

    try {
      const saved = await NC.app.saveCollectionRaw(raw);
      state.ref = saved.id + '/' + node.id;
      state.collectionId = saved.id;
      state.nodeId = node.id;
      refreshTargets();
      if (dom.target) dom.target.value = saved.id;
      const scoped = await NC.app.useCollectionInProject(saved.id);
      U.toast((replacing ? 'Updated ' : 'Added ') + node.label + ' in ' + saved.name + (scoped ? ' · now emitting in this project' : ''), 'ok', 3600);
    } catch (err) {
      U.toast('Save failed: ' + err.message, 'err', 4600);
    }
  }

  async function saveNew() {
    const node = validate();
    if (!node) return;
    const preset = M.languagePreset(state.language) || {
      label: M.languageLabel(state.language), extension: 'txt', comment: '//', indent: '2', emptyBody: ''
    };
    const name = (dom.newName.value || '').trim() || (preset.label + ' Pack');
    const base = U.slugify(name, 'pack');
    let id = base;
    let n = 2;
    while (NC.app.lib && NC.app.lib.collections[id]) { id = base + '-' + n; n++; }

    const raw = {
      format: 'nodecode-collection/1',
      id,
      name,
      language: state.language,
      languageLabel: preset.label,
      extension: preset.extension,
      indent: preset.indent,
      comment: preset.comment,
      emptyBody: preset.emptyBody || '',
      color: '#6a9bd9',
      description: 'Created in Node Maker',
      categories: node.category ? { [node.category]: '#6a9bd9' } : {},
      nodes: [node]
    };

    try {
      const saved = await NC.app.saveCollectionRaw(raw);
      state.ref = saved.id + '/' + node.id;
      state.collectionId = saved.id;
      state.nodeId = node.id;
      if (dom.newName) dom.newName.value = '';
      refreshTargets();
      if (dom.target) dom.target.value = saved.id;
      const scoped = await NC.app.useCollectionInProject(saved.id);
      U.toast('Created ' + saved.name + ' with ' + node.label + (scoped ? ' · emitting in this project' : ''), 'ok', 4000);
    } catch (err) {
      U.toast('Could not create the collection: ' + err.message, 'err', 4600);
    }
  }

  NC.maker = {
    init, onShow, loadRef, markersFromDef, parse, loadSample,
    state,
    /* exposed for tests/debugging */
    buildRawNode
  };
})();
