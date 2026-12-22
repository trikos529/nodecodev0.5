/* NodeCode Studio v0.6 — AI collection builder.

   Two modes:
   · Offline starter — curates a collection from the packs already installed,
     filtered by the words in your description. Works with no network or key.
   · OpenAI-compatible endpoint — sends a strict JSON-schema prompt and imports
     the reply. The prompt can also be copied into any chat by hand.

   Nothing leaves the device unless you configure an endpoint and press Generate. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const U = NC.util;
  const M = NC.model;

  const CONFIG_KEY = 'nodecode.ai.config';

  const EXAMPLES = [
    'C++ console helpers: print with std::cout, read input, format numbers',
    'Python data wrangling: loops, filters, print tables',
    'Kotlin game logic: state machine, spawn, update loop'
  ];

  function loadConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      const cfg = raw ? JSON.parse(raw) : {};
      return {
        endpoint: String(cfg.endpoint || ''),
        model: String(cfg.model || ''),
        key: String(cfg.key || '')
      };
    } catch (e) {
      return { endpoint: '', model: '', key: '' };
    }
  }

  function saveConfig(cfg) {
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg)); } catch (e) { /* ignore */ }
  }

  /* ---------- prompt ---------- */
  function schemaExample(language) {
    const preset = M.languagePreset(language) || { label: 'Custom', extension: 'txt', comment: '//', indent: '2' };
    return {
      format: 'nodecode-collection/1',
      id: 'my-pack',
      name: 'My Pack',
      language: language || 'custom',
      languageLabel: preset.label,
      extension: preset.extension,
      indent: preset.indent,
      comment: preset.comment,
      emptyBody: '',
      color: '#6a9bd9',
      description: 'What this pack is for.',
      categories: { Flow: '#6a9bd9', Output: '#c07a3f', Values: '#7d8fa8' },
      nodes: [
        {
          id: 'print',
          label: 'Print',
          aliases: ['log', 'echo'],
          category: 'Output',
          kind: 'statement',
          template: 'std::cout << ${text} << std::endl;',
          fields: { text: { label: 'text', ui: 'text', type: 'string', default: '"Hello"' } },
          notes: 'Aliases make this node findable by other names.'
        },
        {
          id: 'if',
          label: 'If',
          aliases: ['when'],
          category: 'Flow',
          kind: 'statement',
          template: 'if (${condition}) {\n@{body}\n}',
          fields: { condition: { label: 'condition', ui: 'text', type: 'boolean', default: 'true' } }
        }
      ]
    };
  }

  function buildPrompt(opts) {
    const o = opts || {};
    const description = String(o.description || '').trim();
    const language = String(o.language || 'cpp');
    const count = Math.max(4, Math.min(40, Number(o.count) || 12));
    const example = schemaExample(language);
    const lines = [
      'You design snippet collections for NodeCode Studio, a language-agnostic node editor.',
      'Return ONLY one JSON object, no markdown fence, no commentary.',
      '',
      'Schema: format "nodecode-collection/1", id (slug), name, language, languageLabel, extension, indent ("2"|"4"|"tab"), comment (line comment prefix), emptyBody (text for an empty body, e.g. "pass" or ""), color, description, categories (name → hex), nodes[].',
      'Every node needs: id (slug, stable across languages), label, aliases (1-3 lowercase search names), category, kind ("statement" or "expression"), template.',
      'Template grammar: ${name} is a value slot, ${name?} an optional value slot, @{body} a statement connector that MUST sit alone on its own line, \\${ escapes a literal. Expression nodes render on one line and need outputType ("any"|"number"|"string"|"boolean"|"list"|"object").',
      'Fields map value names to { label, ui: "text"|"number"|"select"|"checkbox"|"textarea", type, default, options? }.',
      'Use "scope": "function" on blocks whose body should be callable. Use noExecIn / noExecOut only when a node starts or ends a chain.',
      '',
      'Language: ' + language + ' (extension .' + (M.languagePreset(language) ? M.languagePreset(language).extension : 'txt') + ').',
      'Target: ' + count + ' useful, non-duplicate nodes for: ' + (description || 'a general purpose starter pack') + '.',
      'Templates must be idiomatic ' + language + ', use the language comment prefix for comments, and prefer aliases that a beginner would type (print, log, loop, def).',
      '',
      'Example of the exact shape:',
      JSON.stringify(example, null, 2)
    ];
    return lines.join('\n');
  }

  /* ---------- JSON extraction ---------- */
  function parseJsonReply(text) {
    const raw = String(text || '').trim();
    if (!raw) throw new Error('The AI reply was empty.');
    let body = raw;
    const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) body = fence[1].trim();
    try {
      return JSON.parse(body);
    } catch (e) {
      const start = body.indexOf('{');
      const end = body.lastIndexOf('}');
      if (start >= 0 && end > start) {
        return JSON.parse(body.slice(start, end + 1));
      }
      throw new Error('The AI reply was not JSON.');
    }
  }

  /* ---------- offline starter ---------- */
  function tokens(text) {
    return String(text || '').toLowerCase().split(/[^a-z0-9+#]+/).filter(t => t.length > 2);
  }

  function defToRaw(def) {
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
    if (def.outputType) raw.outputType = def.outputType;
    if (def.noExecIn) raw.noExecIn = true;
    if (def.noExecOut) raw.noExecOut = true;
    return raw;
  }

  function localCollection(opts) {
    const language = String(opts.language || 'cpp');
    const words = tokens(opts.description);
    const preset = M.languagePreset(language) || { label: M.languageLabel(language), extension: 'txt', comment: '//', indent: '2', emptyBody: '' };
    const wanted = Math.max(4, Math.min(40, Number(opts.count) || 12));
    const lib = NC.app && NC.app.lib;

    const pool = [];
    if (lib) {
      const sameCols = [];
      const otherCols = [];
      for (const id of lib.order) {
        const col = lib.collections[id];
        if (!col) continue;
        (col.language === language ? sameCols : otherCols).push(col);
      }
      /* Keep a generated pack coherent: prefer packs in the requested language. */
      const cols = sameCols.length ? sameCols : otherCols;
      for (const col of cols) {
        const sameLang = col.language === language;
        for (const def of col.nodes) {
          let score = sameLang ? 4 : 0;
          const hay = M.searchText(def, col);
          for (const w of words) if (hay.includes(w)) score += 3;
          if (def.kind === 'statement') score += 1;
          if (score > 0) pool.push({ def, score, col });
        }
      }
    }
    pool.sort((a, b) => b.score - a.score || a.def.id.localeCompare(b.def.id));

    const seen = new Set();
    const picked = [];
    for (const item of pool) {
      if (seen.has(item.def.id)) continue;
      seen.add(item.def.id);
      picked.push(item);
      if (picked.length >= wanted) break;
    }

    /* Guarantee the pack is usable even when the library has nothing matching. */
    if (picked.length < 4) {
      const fallback = [
        { id: 'action', label: 'Action', category: 'Flow', kind: 'statement', template: '${call}', fields: { call: { label: 'call', ui: 'text', type: 'any', default: 'doSomething()' } }, aliases: ['do', 'call'] },
        { id: 'if', label: 'If', category: 'Flow', kind: 'statement', template: 'if (${condition}) {\n@{body}\n}', fields: { condition: { label: 'condition', ui: 'text', type: 'boolean', default: 'true' } }, aliases: ['when'] },
        { id: 'value', label: 'Value', category: 'Values', kind: 'expression', template: '${value}', fields: { value: { label: 'value', ui: 'text', type: 'any', default: '0' } }, outputType: 'any', aliases: ['const'] },
        { id: 'print', label: 'Print', category: 'Output', kind: 'statement', template: 'print(${text})', fields: { text: { label: 'text', ui: 'text', type: 'string', default: '"Hello"' } }, aliases: ['log', 'echo'] }
      ];
      for (const f of fallback) {
        if (picked.length >= wanted) break;
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        picked.push({ def: f, score: 0, col: null });
      }
    }

    const name = String(opts.name || '').trim() || (preset.label + ' Starter');
    const id = U.slugify(String(opts.id || '') || name, 'ai-pack');
    const categories = {};
    const nodes = [];
    for (const item of picked) {
      const raw = defToRaw(item.def);
      const color = item.col ? M.categoryColor(item.col, raw.category) : (preset.color || '#6a9bd9');
      if (!categories[raw.category]) categories[raw.category] = color;
      nodes.push(raw);
    }
    return {
      format: 'nodecode-collection/1',
      id,
      name,
      language,
      languageLabel: preset.label,
      extension: preset.extension,
      indent: preset.indent,
      comment: preset.comment,
      emptyBody: preset.emptyBody || '',
      color: preset.color || '#6a9bd9',
      description: String(opts.description || '').trim() || ('Starter pack for ' + preset.label),
      categories,
      nodes
    };
  }

  /* ---------- remote ---------- */
  async function requestRemote(cfg, prompt) {
    const base = String(cfg.endpoint || '').trim().replace(/\/+$/, '');
    if (!base) throw new Error('Set an endpoint URL first.');
    const url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + String(cfg.key || '')
      },
      body: JSON.stringify({
        model: cfg.model || 'gpt-4o-mini',
        temperature: 0.35,
        messages: [
          { role: 'system', content: 'You are a precise code-generation API. Reply with one JSON object only.' },
          { role: 'user', content: prompt }
        ]
      })
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error('AI endpoint returned HTTP ' + res.status + (detail ? ' — ' + detail.slice(0, 160) : ''));
    }
    const data = await res.json();
    const content = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : '';
    return parseJsonReply(content);
  }

  /* ---------- dialog ---------- */
  function languageChoices() {
    const seen = new Map();
    const lib = NC.app && NC.app.lib;
    if (lib) {
      for (const id of lib.order) {
        const col = lib.collections[id];
        if (!col || !col.language) continue;
        if (!seen.has(col.language)) seen.set(col.language, col.languageLabel || col.language);
      }
    }
    for (const lang of ['cpp', 'python', 'kotlin', 'swift', 'javascript', 'csharp', 'rust', 'gdscript', 'lua']) {
      if (!seen.has(lang)) {
        const p = M.languagePreset(lang);
        if (p) seen.set(lang, p.label);
      }
    }
    return [...seen.entries()].map(([value, label]) => ({ value, label }));
  }

  function openDialog(preset) {
    const cfg = loadConfig();
    const state = { output: '', lastPrompt: '' };

    const desc = NC.ui.h('textarea', {
      placeholder: 'Describe the collection. Example: "C++ console helpers with std::cout printing, loops and a main function"',
      value: (preset && preset.description) || ''
    });
    const nameInput = NC.ui.h('input', { type: 'text', value: (preset && preset.name) || '', placeholder: 'Auto from language' });
    const langSel = NC.ui.h('select', {});
    for (const choice of languageChoices()) {
      langSel.appendChild(NC.ui.h('option', { value: choice.value, text: choice.label }));
    }
    langSel.value = (preset && preset.language) || 'cpp';
    const countInput = NC.ui.h('input', { type: 'number', value: '12', min: '4', max: '40' });

    const endpoint = NC.ui.h('input', { type: 'text', value: cfg.endpoint, placeholder: 'https://api.openai.com/v1' });
    const model = NC.ui.h('input', { type: 'text', value: cfg.model, placeholder: 'gpt-4o-mini' });
    const key = NC.ui.h('input', { type: 'password', value: cfg.key, placeholder: 'sk-…' });
    const remoteRow = NC.ui.h('div', { class: 'row-2' },
      NC.ui.h('div', { class: 'field' }, NC.ui.h('label', { text: 'Endpoint (OpenAI compatible)' }), endpoint),
      NC.ui.h('div', { class: 'field' }, NC.ui.h('label', { text: 'Model' }), model)
    );
    const keyField = NC.ui.h('div', { class: 'field' }, NC.ui.h('label', { text: 'API key (kept in this browser only)' }), key);
    const remoteBox = NC.ui.h('details', {}, NC.ui.h('summary', { class: 'hint', text: 'AI endpoint settings' }), remoteRow, keyField);

    const chips = NC.ui.h('div', { class: 'ai-chips' });
    EXAMPLES.forEach(ex => {
      chips.appendChild(NC.ui.h('button', {
        class: 'ai-chip',
        onClick: () => { desc.value = ex; }
      }, ex));
    });

    const output = NC.ui.h('textarea', { class: 'ai-output', placeholder: 'Generated collection JSON appears here — you can edit it before saving.' });
    const note = NC.ui.h('p', { class: 'ai-note', text: 'Offline mode curates nodes from your installed packs. Configure an endpoint to generate new templates with a model; CORS must allow this page.' });

    const body = NC.ui.h('div', {},
      NC.ui.h('div', { class: 'field' }, NC.ui.h('label', { text: 'What should the collection do?' }), desc),
      chips,
      NC.ui.h('div', { class: 'row-2' },
        NC.ui.h('div', { class: 'field' }, NC.ui.h('label', { text: 'Language' }), langSel),
        NC.ui.h('div', { class: 'field' }, NC.ui.h('label', { text: 'Node count' }), countInput)
      ),
      NC.ui.h('div', { class: 'field' }, NC.ui.h('label', { text: 'Collection name' }), nameInput),
      remoteBox,
      NC.ui.h('div', { class: 'field' }, NC.ui.h('label', { text: 'Result' }), output),
      note
    );

    function currentConfig() {
      return { endpoint: endpoint.value.trim(), model: model.value.trim(), key: key.value.trim() };
    }

    function opts() {
      return {
        description: desc.value.trim(),
        language: langSel.value,
        count: Number(countInput.value) || 12,
        name: nameInput.value.trim()
      };
    }

    async function generate() {
      const o = opts();
      const prompt = buildPrompt(o);
      state.lastPrompt = prompt;
      saveConfig(currentConfig());
      note.textContent = 'Working…';
      try {
        let raw;
        if (currentConfig().endpoint) {
          raw = await requestRemote(currentConfig(), prompt);
        } else {
          raw = localCollection(o);
        }
        raw.id = raw.id || U.slugify(o.name || raw.name || 'ai-pack', 'ai-pack');
        output.value = JSON.stringify(raw, null, 2);
        state.output = output.value;
        note.textContent = currentConfig().endpoint
          ? 'Generated with ' + (currentConfig().model || 'the endpoint') + '. Review the JSON, then save.'
          : 'Built offline from your installed packs. Add an endpoint for brand-new templates.';
      } catch (err) {
        note.textContent = 'Generation failed: ' + err.message;
        U.toast(err.message, 'err', 5000);
      }
    }

    async function save() {
      const text = output.value.trim();
      if (!text) { U.toast('Generate or paste a collection first.', 'warn'); return false; }
      let raw;
      try { raw = JSON.parse(text); } catch (e) { U.toast('That is not valid JSON: ' + e.message, 'err', 4200); return false; }
      try {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('The result must be one collection JSON object.');
        if (!raw.id) raw.id = U.slugify(raw.name || 'ai-pack', 'ai-pack');
        const saved = await NC.app.saveCollectionRaw(raw, { source: 'ai', unique: true });
        if (saved) {
          output.value = '';
          note.textContent = 'Saved library/' + saved.id + '.json — ' + saved.nodes.length + ' nodes.';
          NC.ui.closeModal();
        }
      } catch (err) {
        U.toast(err.message, 'err', 4600);
      }
      return false;
    }

    NC.ui.modal({
      title: 'Make a collection with AI',
      wide: true,
      body,
      actions: [
        { label: 'Close' },
        {
          label: 'Copy prompt', onClick: () => {
            const prompt = buildPrompt(opts());
            state.lastPrompt = prompt;
            U.copyText(prompt).then(ok => U.toast(ok ? 'Prompt copied' : 'Copy failed', ok ? 'ok' : 'err'));
            return false;
          }
        },
        { label: 'Generate', onClick: () => { generate(); return false; } },
        { label: 'Save collection', kind: 'primary', onClick: () => { save(); return false; } }
      ]
    });
  }

  NC.ai = {
    openDialog, buildPrompt, parseJsonReply, localCollection, requestRemote,
    loadConfig, saveConfig, schemaExample, EXAMPLES
  };
})();
