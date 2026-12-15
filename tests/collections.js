#!/usr/bin/env node
/* Validate every shipped collection and compile a Python reference graph,
   proving the template engine is language-agnostic.
   Run: node tests/collections.js */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

global.window = {};
require(path.join(ROOT, 'js/core.js'));
require(path.join(ROOT, 'js/model.js'));
require(path.join(ROOT, 'js/compile.js'));
const NC = global.window.NC;

let failures = 0;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (ok || detail === undefined ? '' : '\n      ' + JSON.stringify(detail)));
}

function loadCollection(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { raw, norm: NC.model.normalizeCollection(raw) };
}

const files = [];
for (const dir of ['library', 'examples']) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) continue;
  fs.readdirSync(full).filter(f => f.endsWith('.json')).sort()
    .forEach(f => files.push(path.join(full, f)));
}

const collections = [];
for (const file of files) {
  const rel = path.relative(ROOT, file);
  let loaded;
  try {
    loaded = loadCollection(file);
  } catch (err) {
    check(rel + ' parses as JSON', false, err.message);
    continue;
  }
  check(rel + ' parses as JSON', true);
  check(rel + ' validates (' + (loaded.norm.collection ? loaded.norm.collection.nodes.length : 0) + ' nodes)',
    loaded.norm.collection != null && loaded.norm.errors.length === 0,
    loaded.norm.errors);
  if (loaded.norm.collection) collections.push(loaded.norm.collection);
}

/* ids must stay unique across everything that gets loaded together */
const seen = new Map();
for (const c of collections) {
  check('collection id "' + c.id + '" is unique', !seen.has(c.id), seen.get(c.id));
  seen.set(c.id, true);
}

/* a deliberately broken collection must be rejected, not crash */
const broken = NC.model.normalizeCollection({
  id: 'broken', name: 'Broken',
  nodes: [
    { id: 'ok', template: 'do(${value});' },
    { id: 'no-template' },
    { id: 'stray-body', template: 'x = ${a} @{body}' },
    { id: 'unterminated', template: 'y = ${value' }
  ]
});
check('broken collection reports problems', broken.errors.length >= 3, broken.errors);
check('broken collection still normalizes usable nodes', broken.collection && broken.collection.nodes.length === 4, broken.collection && broken.collection.nodes.length);

/* ---------- Python reference graph ---------- */
const py = collections.find(c => c.id === 'python-core');
if (!py) {
  check('python-core example collection is present', false);
} else {
  const lib = NC.model.buildLibrary([py]);
  const graph = NC.model.hydrateGraph({
    graph: 'main',
    nodes: [
      { id: 'p_assign', snippet: 'python-core/assignment', x: 40, y: 40, values: { target: 'total', value: '0' } },
      { id: 'p_for', snippet: 'python-core/forRange', x: 320, y: 40, values: { name: 'i', count: '3' } },
      { id: 'p_print_item', snippet: 'python-core/print', x: 600, y: 160, values: { value: '"item", i' } },
      { id: 'p_if', snippet: 'python-core/if', x: 600, y: 40, values: { condition: 'total > 2' } },
      { id: 'p_print_big', snippet: 'python-core/print', x: 880, y: 160, values: { value: '"big"' } }
    ],
    edges: [
      { id: 'pe1', from: { node: 'p_assign', pin: 'exec' }, to: { node: 'p_for', pin: 'exec' } },
      { id: 'pe2', from: { node: 'p_for', pin: 'body:body' }, to: { node: 'p_print_item', pin: 'exec' } },
      { id: 'pe3', from: { node: 'p_for', pin: 'exec' }, to: { node: 'p_if', pin: 'exec' } },
      { id: 'pe4', from: { node: 'p_if', pin: 'body:body' }, to: { node: 'p_print_big', pin: 'exec' } }
    ]
  }, 'main');

  const project = {
    language: 'python', extension: 'py', indent: '4', comment: '#', emptyBody: 'pass'
  };
  const out = NC.compiler.compile(graph, lib, project);
  check('python graph compiles without errors', out.errors.length === 0, out.errors);
  const expected = [
    '# main — generated from nodecode_ir/main.json by NodeCode Studio',
    '',
    'total = 0',
    'for i in range(3):',
    '    print("item", i)',
    'if total > 2:',
    '    print("big")',
    ''
  ].join('\n');
  check('python output uses four spaces and colons', out.code === expected, {
    got: out.code, want: expected
  });

  /* optional field elision: def with no params / bare return */
  const g2 = NC.model.hydrateGraph({
    graph: 'main',
    nodes: [
      { id: 'd1', snippet: 'python-core/def', x: 40, y: 40, values: { name: 'main', params: '' } },
      { id: 'd2', snippet: 'python-core/return', x: 320, y: 160, values: { value: '' } }
    ],
    edges: [
      { id: 'de1', from: { node: 'd1', pin: 'body:body' }, to: { node: 'd2', pin: 'exec' } }
    ]
  }, 'main');
  const out2 = NC.compiler.compile(g2, lib, project);
  check('empty optional fields elide cleanly',
    out2.code.includes('def main():\n    return\n') && !/[ \t]+\n/.test(out2.code) && !out2.code.includes('return \n'),
    out2.code);
}

/* ---------- empty body placeholder ---------- */
if (py) {
  const lib = NC.model.buildLibrary([py]);
  const g = NC.model.hydrateGraph({
    graph: 'main',
    nodes: [{ id: 'e1', snippet: 'python-core/if', x: 40, y: 40, values: { condition: 'ready' } }],
    edges: []
  }, 'main');
  const out = NC.compiler.compile(g, lib, { language: 'python', indent: '4', comment: '#', emptyBody: 'pass' });
  check('empty body emits the project placeholder', out.code.includes('if ready:\n    pass\n'), out.code);
}

/* ---------- language packs ---------- */
const kotlin = collections.find(c => c.id === 'kotlin-core');
const swift = collections.find(c => c.id === 'swift-core');
check('kotlin + swift packs are present', !!kotlin && !!swift);
if (kotlin && swift) {
  check('packs carry file metadata', kotlin.extension === 'kt' && swift.extension === 'swift' &&
    kotlin.indent === '4' && swift.indent === '4' && kotlin.comment === '//' && swift.comment === '//',
    [kotlin.extension, swift.extension, kotlin.indent, swift.indent]);
  check('function nodes declare their own scope',
    kotlin.byId['function'] && kotlin.byId['function'].scope === 'function' &&
    swift.byId['function'] && swift.byId['function'].scope === 'function');

  let shared = 0, mismatch = 0;
  for (const def of kotlin.nodes) {
    const other = swift.byId[def.id];
    if (!other) continue;
    shared++;
    if (!NC.model.sameShape(def, other)) mismatch++;
  }
  check('kotlin and swift counterparts share pin shapes', shared >= 20 && mismatch === 0, { shared, mismatch });

  const lib = NC.model.buildLibrary(collections.filter(c => c.id === 'kotlin-core' || c.id === 'swift-core'));
  const dual = NC.model.hydrateGraph({
    graph: 'main',
    nodes: [
      { id: 'k1', snippet: 'kotlin-core/let', x: 40, y: 40, values: { name: 'total', value: '1' } },
      { id: 'k2', snippet: 'kotlin-core/if', x: 320, y: 40, values: { condition: 'total > 0' } },
      { id: 'k3', snippet: 'kotlin-core/log', x: 600, y: 160, values: { value: 'total' } },
      { id: 'k4', snippet: 'kotlin-core/function', x: 40, y: 220, values: { name: 'greet', params: 'name', returnType: '' } },
      { id: 'k5', snippet: 'kotlin-core/log', x: 320, y: 340, values: { value: '"hi"' } }
    ],
    edges: [
      { id: 'ke1', from: { node: 'k1', pin: 'exec' }, to: { node: 'k2', pin: 'exec' } },
      { id: 'ke2', from: { node: 'k2', pin: 'body:body' }, to: { node: 'k3', pin: 'exec' } },
      { id: 'ke3', from: { node: 'k4', pin: 'body:body' }, to: { node: 'k5', pin: 'exec' } }
    ]
  }, 'main');
  const dualOut = NC.compiler.compile(dual, lib, { targets: ['kotlin-core', 'swift-core'] });
  check('one graph emits two language outputs', dualOut.outputs.length === 2 &&
    dualOut.outputs[0].extension === 'kt' && dualOut.outputs[1].extension === 'swift',
    dualOut.outputs.map(o => o.extension));
  check('both outputs compile cleanly', dualOut.ok && dualOut.outputs.every(o => o.errors.length === 0),
    dualOut.outputs.map(o => o.errors));
  const kt = dualOut.outputs[0].code, sw = dualOut.outputs[1].code;
  check('kotlin output uses kotlin syntax', kt.includes('var total = 1') && kt.includes('println(total)') &&
    kt.includes('fun greet(name) {'), kt);
  check('swift output uses swift syntax', sw.includes('var total = 1') && sw.includes('print(total)') &&
    sw.includes('func greet(name) {'), sw);
  check('function bodies compile in their own scope', kt.includes('fun greet(name) {\n    println("hi")\n}') &&
    sw.includes('func greet(name) {\n    print("hi")\n}'), { kt, sw });

  /* a Kotlin-only node must not overwrite the Swift file */
  const only = NC.model.hydrateGraph({
    graph: 'main',
    nodes: [{ id: 'w1', snippet: 'kotlin-core/when', x: 40, y: 40, values: { value: 'x' } }],
    edges: []
  }, 'main');
  const onlyOut = NC.compiler.compile(only, lib, { targets: ['kotlin-core', 'swift-core'] });
  check('missing counterpart is reported per language',
    onlyOut.outputs[0].errors.length === 0 && onlyOut.outputs[1].errors.some(e => e.includes('no Swift counterpart')),
    onlyOut.outputs.map(o => o.errors));
  check('a failed target leaves the project not-ok', onlyOut.ok === false);

  /* shape validation: JS function has no return-type slot, Kotlin one does */
  const js = collections.find(c => c.id === 'js-core');
  if (js) {
    const mixedLib = NC.model.buildLibrary([js, kotlin]);
    const mixed = NC.model.hydrateGraph({
      graph: 'main',
      nodes: [
        { id: 'jf', snippet: 'js-core/function', x: 40, y: 40, values: { name: 'f', params: '' } }
      ],
      edges: []
    }, 'main');
    const mixedOut = NC.compiler.compile(mixed, mixedLib, { targets: ['js-core', 'kotlin-core'] });
    check('shape-mismatched counterpart is rejected',
      mixedOut.outputs[0].errors.length === 0 &&
      mixedOut.outputs[1].errors.some(e => e.includes('does not match its Kotlin counterpart')),
      mixedOut.outputs.map(o => o.errors));
  }
}

console.log('\n' + (failures ? failures + ' failure(s)' : 'all collection checks passed'));
process.exit(failures ? 1 : 0);
