/* NodeCode Studio — graph → code.
   Language agnostic: the "transpiler" only expands user templates.
   Statement chains are found by walking exec pins; body slots recurse;
   unconnected value pins use their inline literal.

   A project can target one or two language packs (collections). Each node is
   looked up by its stable snippet id in every target collection, so a single
   graph emits e.g. main.kt and main.swift. Missing or shape-mismatched
   counterparts are reported on the node and leave that language's file alone. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const M = NC.model;

  function targetFromCollection(col) {
    return {
      collectionId: col.id,
      collection: col,
      language: col.language,
      languageLabel: col.languageLabel || M.languageLabel(col.language),
      extension: col.extension || 'txt',
      comment: col.comment,
      indent: col.indent,
      emptyBody: col.emptyBody
    };
  }

  function legacyTarget(project) {
    const p = project || {};
    const language = p.language || 'any';
    return {
      collectionId: null,
      collection: null,
      language,
      languageLabel: M.languageLabel(language),
      extension: String(p.extension || 'txt').replace(/^\./, '') || 'txt',
      comment: typeof p.comment === 'string' ? p.comment : '//',
      indent: p.indent == null ? '2' : String(p.indent),
      emptyBody: typeof p.emptyBody === 'string' ? p.emptyBody : ''
    };
  }

  /* Ordered list of emit targets. Explicit project targets win; otherwise a
     single legacy target built from the project's own language settings. */
  function resolveTargets(graph, lib, project) {
    const out = [];
    const ids = Array.isArray(project && project.targets) ? project.targets : [];
    for (const id of ids) {
      const col = lib && lib.collections ? lib.collections[id] : null;
      if (col) out.push(targetFromCollection(col));
      if (out.length >= 2) break;
    }
    if (!out.length) out.push(legacyTarget(project));
    return out;
  }

  function compile(graph, lib, project) {
    const targets = resolveTargets(graph, lib, project);
    const outputs = targets.map(t => compileFor(graph, lib, project, t));
    const primary = outputs[0];
    return {
      code: primary.code,
      errors: primary.errors,
      warnings: primary.warnings,
      entries: primary.entries,
      emitted: primary.emitted,
      unreachable: primary.unreachable,
      language: primary.language,
      languageLabel: primary.languageLabel,
      outputs,
      ok: outputs.every(o => o.errors.length === 0)
    };
  }

  function compileFor(graph, lib, project, target) {
    const errors = [];
    const warnings = [];
    const indentSetting = target.indent;
    const indentUnit = indentSetting === 'tab' || indentSetting === '\\t'
      ? '\t'
      : ' '.repeat(Math.max(1, Math.min(8, Number(indentSetting) || 2)));
    const comment = typeof target.comment === 'string' ? target.comment : '//';
    const emptyBody = typeof target.emptyBody === 'string' ? target.emptyBody : '';

    const byId = new Map(graph.nodes.map(n => [n.id, n]));
    const reported = new Set();
    function report(msg) {
      const key = target.collectionId + '|' + msg;
      if (reported.has(key)) return;
      reported.add(key);
      errors.push(msg);
    }

    function findDefByLanguage(language, id) {
      if (!lib || !Array.isArray(lib.order)) return null;
      for (const cid of lib.order) {
        const col = lib.collections[cid];
        if (!col || col.language !== language) continue;
        const hit = lib.byRef[cid + '/' + id];
        if (hit) return hit;
      }
      return null;
    }

    const defCache = new Map();
    function defFor(node) {
      if (defCache.has(node.id)) return defCache.get(node.id);
      const own = M.resolveRef(lib, node.snippet);
      if (!own) {
        report('Node ' + node.id + ' uses "' + node.snippet + '", which is not in the library.');
        defCache.set(node.id, null);
        return null;
      }
      let hit = own;
      if (target.collection && own.collection.id !== target.collection.id) {
        hit = lib.byRef[target.collection.id + '/' + own.def.id] || null;
        if (!hit && own.collection.language === target.language) hit = own;
        if (!hit) hit = findDefByLanguage(target.language, own.def.id);
        if (!hit) {
          report('Node ' + node.id + ' ("' + own.def.id + '") has no ' + target.languageLabel + ' counterpart in ' + target.collection.name + '.');
          defCache.set(node.id, null);
          return null;
        }
        if (hit.collection.id !== own.collection.id && !M.sameShape(own.def, hit.def)) {
          report('Node ' + node.id + ' ("' + own.def.id + '") does not match its ' + target.languageLabel + ' counterpart: pins or body slots differ.');
          defCache.set(node.id, null);
          return null;
        }
      }
      defCache.set(node.id, hit);
      return hit;
    }

    const defOf = (node) => {
      const hit = defFor(node);
      return hit ? hit.def : null;
    };

    const seenStatements = new Set();
    const valueStack = [];
    const valueCache = new Map();

    function literalFor(node, def, key) {
      const name = key.startsWith('value:') ? key.slice(6) : key;
      return M.fieldValue(node, def, name);
    }

    function sourceOfValue(node, key) {
      const edges = M.incoming(graph, node.id, key);
      if (!edges.length) return null;
      if (edges.length > 1) warnings.push('Node ' + node.id + ' has multiple links into ' + key + '; using the first.');
      return byId.get(edges[0].from.node) || null;
    }

    function valueExpr(node, depth) {
      if (!node) return '';
      if (valueCache.has(node.id)) return valueCache.get(node.id);
      if (valueStack.includes(node.id)) {
        report('Value loop through node ' + node.id);
        return '/* loop */';
      }
      const def = defOf(node);
      if (!def) return '';
      if (def.kind !== 'expression') {
        report('Node ' + node.id + ' (' + def.label + ') is a statement but is wired into a value input.');
        return '';
      }
      valueStack.push(node.id);
      const chunks = [];
      def.parsed.lines.forEach((segs, lineIdx) => {
        if (lineIdx > 0) chunks.push(' ');
        chunks.push(renderSegments(segs, node, def, depth + 1));
      });
      valueStack.pop();
      const out = chunks.join('').replace(/[ \t]+$/g, '');
      valueCache.set(node.id, out);
      return out;
    }

    function renderSegments(segs, node, def, depth) {
      let out = '';
      for (const seg of segs) {
        if (seg.type === 'text') { out += seg.text; continue; }
        if (seg.type === 'body') {
          report('Node ' + node.id + ' (' + def.label + '): expression templates cannot contain a body slot.');
          continue;
        }
        const key = 'value:' + seg.name;
        const meta = M.fieldMeta(def, seg.name);
        const src = sourceOfValue(node, key);
        let val;
        if (src) {
          val = valueExpr(src, depth);
        } else {
          val = literalFor(node, def, key);
          if (meta.ui === 'checkbox') val = String(val).toLowerCase() === 'true' ? 'true' : 'false';
        }
        if (val === '' && seg.optional) {
          if (out.endsWith(' ')) out = out.slice(0, -1);
          continue;
        }
        out += val;
      }
      return out;
    }

    function bodyTargets(node, slot) {
      return M.outgoing(graph, node.id, 'body:' + slot)
        .filter(e => {
          const targetNode = byId.get(e.to.node);
          if (!targetNode) { report('A body link from ' + node.id + ' points at a deleted node.'); return false; }
          const tdef = defOf(targetNode);
          if (tdef && tdef.kind !== 'statement') {
            report('Node ' + targetNode.id + ' is a value node but is wired into body "' + slot + '" of ' + node.id + '.');
            return false;
          }
          return true;
        });
    }

    function emitChain(startId, level) {
      const lines = [];
      let curId = startId;
      let guard = 0;
      while (curId && guard++ < 4000) {
        const node = byId.get(curId);
        if (!node) break;
        if (seenStatements.has(node.id)) {
          warnings.push('Node ' + node.id + ' is reached more than once; the second chain was skipped.');
          break;
        }
        const def = defOf(node);
        if (!def) break;
        if (def.kind !== 'statement') {
          report('Node ' + node.id + ' (' + def.label + ') is wired into an execution chain but is not a statement.');
          break;
        }
        seenStatements.add(node.id);
        lines.push(...emitStatementLines(node, def, level));
        const out = M.outgoing(graph, node.id, 'exec')[0];
        curId = out ? out.to.node : null;
      }
      if (guard >= 4000) report('Execution chain too long or looping near node ' + startId + '.');
      return lines;
    }

    function emitStatementLines(node, def, level) {
      const pad = indentUnit.repeat(level);
      const out = [];
      def.parsed.lines.forEach(segs => {
        const only = segs.length === 1 && segs[0].type === 'body' ? segs[0] : null;
        if (only) {
          const targets = bodyTargets(node, only.name);
          if (!targets.length) {
            if (emptyBody) out.push(indentUnit.repeat(level + 1) + emptyBody);
            return;
          }
          if (targets.length > 1) {
            warnings.push('Body "' + only.name + '" of ' + node.id + ' has ' + targets.length + ' links; only the first is emitted.');
          }
          out.push(...emitChain(targets[0].to.node, level + 1));
          return;
        }
        const text = renderSegments(segs, node, def, 0);
        out.push(pad + text);
      });
      return out;
    }

    const header = [];
    if (comment) {
      const irPath = 'nodecode_ir/' + M.graphBase(graph.name) + '.json';
      header.push(comment + ' ' + graph.name + ' — generated from ' + irPath + ' by NodeCode Studio');
      header.push('');
    }

    const statementIds = new Set();
    graph.nodes.forEach(n => {
      const hit = defFor(n);
      if (hit && hit.def.kind === 'statement') statementIds.add(n.id);
    });
    const hasIncomingExec = new Set();
    graph.edges.forEach(e => {
      if (statementIds.has(e.to.node) && e.to.pin === 'exec') hasIncomingExec.add(e.to.node);
    });
    const entries = graph.nodes
      .filter(n => statementIds.has(n.id) && !hasIncomingExec.has(n.id))
      .slice()
      .sort((a, b) => (a.y - b.y) || (a.x - b.x));

    const body = [];
    for (const entry of entries) {
      const def = defOf(entry);
      if (!def || def.kind !== 'statement') continue;
      body.push(...emitChain(entry.id, 0));
      body.push('');
    }
    if (body.length && body[body.length - 1] === '') body.pop();

    const unreachable = statementIds.size - seenStatements.size;
    if (unreachable > 0) {
      warnings.push(unreachable + ' statement node' + (unreachable === 1 ? ' is' : 's are') + ' not connected to an execution chain and will not be emitted.');
    }

    graph.edges.forEach(e => {
      if (!byId.has(e.from.node) || !byId.has(e.to.node)) {
        report('A link points at a node that no longer exists.');
      }
    });

    let code = header.concat(body).join('\n');
    code = code.split('\n').map(l => l.replace(/[ \t]+$/g, '')).join('\n');
    code = code.replace(/\n{4,}/g, '\n\n\n');
    if (code && !code.endsWith('\n')) code += '\n';

    return {
      code,
      errors,
      warnings,
      entries: entries.length,
      emitted: seenStatements.size,
      unreachable: Math.max(0, unreachable),
      language: target.language,
      languageLabel: target.languageLabel,
      collectionId: target.collectionId,
      extension: target.extension
    };
  }

  NC.compiler = { compile, resolveTargets, targetFromCollection, legacyTarget };
})();
