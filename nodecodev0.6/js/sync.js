/* NodeCode Studio v0.6 — code → node parameter sync.

   When you edit a generated file and only parameter literals change, the edit is
   structural: the template text still matches, the captured values differ. This
   module walks the edited code with the same statement order the compiler used,
   captures every value slot and updates graph.nodes[].values in place.

   Anything structural (new lines, renamed calls, reordered chains) fails the
   match and returns ok:false so the caller can offer "keep edited code" instead
   of silently rewriting the graph. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const M = NC.model;
  const U = NC.util;

  function indentUnitFor(target) {
    const setting = target && target.indent;
    if (setting === 'tab' || setting === '\\t') return '\t';
    return ' '.repeat(Math.max(1, Math.min(8, Number(setting) || 2)));
  }

  function lineRegex(segs, level, unit) {
    let src = '^' + U.escapeRegExp(unit.repeat(level));
    const names = [];
    for (const seg of segs) {
      if (seg.type === 'text') {
        const trimmed = seg.text.replace(/[ \t]+$/, '');
        src += U.escapeRegExp(trimmed);
        if (trimmed !== seg.text) src += '[ \\t]*';
        continue;
      }
      if (seg.type === 'body') return null;
      names.push(seg.name);
      src += '(.*?)';
    }
    src += '[ \\t]*$';
    return { re: new RegExp(src), names };
  }

  function isBodyLine(segs) {
    return segs.length === 1 && segs[0].type === 'body' ? segs[0] : null;
  }

  function skipNoise(lines, i, comment) {
    while (i < lines.length) {
      const t = lines[i].trim();
      if (t === '') { i++; continue; }
      if (comment && t.startsWith(comment) && /generated from .+ by NodeCode Studio/.test(t)) { i++; continue; }
      break;
    }
    return i;
  }

  /* collectionId selects which language's templates the code is matched against. */
  function applyToGraph(graph, lib, project, code, collectionId) {
    const result = { ok: false, updates: [], matched: 0, reason: '' };
    if (!graph || !lib) { result.reason = 'No graph'; return result; }

    const targets = NC.compiler ? NC.compiler.resolveTargets(graph, lib, project) : [];
    let target = null;
    if (collectionId) target = targets.find(t => t.collectionId === collectionId) || null;
    if (!target) target = targets[0] || null;
    const unit = indentUnitFor(target);
    const comment = target && typeof target.comment === 'string' ? target.comment : '//';
    const emptyBody = target && typeof target.emptyBody === 'string' ? target.emptyBody : '';

    const byId = new Map(graph.nodes.map(n => [n.id, n]));

    function defOf(node) {
      const own = M.resolveRef(lib, node.snippet);
      if (!own) return null;
      if (!target || !target.collection) return own.def;
      if (own.collection.id === target.collection.id) return own.def;
      const alt = lib.byRef[target.collection.id + '/' + own.def.id];
      if (alt && M.sameShape(own.def, alt.def)) return alt.def;
      if (own.collection.language === target.language) return own.def;
      return null;
    }

    const statementIds = new Set();
    for (const node of graph.nodes) {
      const def = defOf(node);
      if (def && def.kind === 'statement') statementIds.add(node.id);
    }
    const hasIncoming = new Set();
    for (const e of graph.edges) {
      if (statementIds.has(e.to.node) && e.to.pin === 'exec') hasIncoming.add(e.to.node);
    }
    const entries = graph.nodes
      .filter(n => statementIds.has(n.id) && !hasIncoming.has(n.id))
      .slice()
      .sort((a, b) => (a.y - b.y) || (a.x - b.x));

    const lines = String(code == null ? '' : code).replace(/\r\n?/g, '\n').split('\n');
    const matchedIds = new Set();
    const updates = [];
    let i = 0;
    let failed = false;

    function matchChain(startId, level, from) {
      let cur = startId;
      let idx = from;
      let guard = 0;
      while (cur && guard++ < 4000) {
        const node = byId.get(cur);
        if (!node) return { ok: false, reason: 'missing node' };
        const def = defOf(node);
        if (!def || def.kind !== 'statement') return { ok: false, reason: 'missing definition for ' + cur };
        matchedIds.add(node.id);

        for (const segs of def.parsed.lines) {
          const bodySeg = isBodyLine(segs);
          if (bodySeg) {
            const outEdge = M.outgoing(graph, node.id, 'body:' + bodySeg.name)[0];
            if (outEdge && byId.has(outEdge.to.node)) {
              const inner = matchChain(outEdge.to.node, level + 1, idx);
              if (!inner.ok) return inner;
              idx = inner.idx;
            } else if (emptyBody) {
              const re = new RegExp('^' + U.escapeRegExp(unit.repeat(level + 1)) + U.escapeRegExp(emptyBody) + '[ \\t]*$');
              if (idx < lines.length && re.test(lines[idx])) idx++;
            }
            continue;
          }

          if (idx >= lines.length) return { ok: false, reason: 'ran out of lines at ' + node.id };
          const rx = lineRegex(segs, level, unit);
          if (!rx) return { ok: false, reason: 'bad template line' };
          const m = rx.re.exec(lines[idx]);
          if (!m) return { ok: false, reason: 'structure changed near node ' + node.id };
          for (let k = 0; k < rx.names.length; k++) {
            const name = rx.names[k];
            const captured = String(m[k + 1] == null ? '' : m[k + 1]).trim();
            const current = String(M.fieldValue(node, def, name));
            if (captured !== current) {
              const seen = updates.find(u => u.nodeId === node.id && u.field === name);
              if (seen) seen.to = captured;
              else updates.push({ nodeId: node.id, field: name, from: current, to: captured });
            }
          }
          idx++;
        }

        const out = M.outgoing(graph, node.id, 'exec')[0];
        cur = out ? out.to.node : null;
      }
      if (guard >= 4000) return { ok: false, reason: 'chain too long' };
      return { ok: true, idx };
    }

    for (const entry of entries) {
      i = skipNoise(lines, i, comment);
      if (i >= lines.length) { failed = true; break; }
      const res = matchChain(entry.id, 0, i);
      if (!res.ok) {
        result.reason = res.reason || 'structure changed';
        failed = true;
        break;
      }
      i = res.idx;
    }

    if (!failed && matchedIds.size !== statementIds.size) {
      failed = true;
      result.reason = 'some statements are missing from the code';
    }
    if (failed) {
      result.ok = false;
      result.matched = matchedIds.size;
      return result;
    }

    result.ok = true;
    result.matched = matchedIds.size;
    result.updates = updates;
    for (const u of updates) {
      const node = byId.get(u.nodeId);
      if (node) M.setFieldValue(node, u.field, u.to);
    }
    return result;
  }

  /* Compare an edited buffer with the current graph output to decide whether the
     change is parameter-only, structural, or cosmetic. */
  function classify(graph, lib, project, code, collectionId) {
    const res = applyToGraph(graph, lib, project, code, collectionId);
    if (!res.ok) return { kind: 'structural', result: res };
    if (res.updates.length) return { kind: 'params', result: res };
    return { kind: 'same', result: res };
  }

  NC.sync = { applyToGraph, classify, indentUnitFor, lineRegex };
})();
