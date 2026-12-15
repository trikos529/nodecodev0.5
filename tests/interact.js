#!/usr/bin/env node
/* Pointer/keyboard level interaction test: quick-add, drag, linking, marquee,
   context menu, undo. Run: node tests/interact.js [baseUrl] */
'use strict';
const path = require('path');
const os = require('os');
const fs = require('fs');
const { withPage } = require('./harness');

const BASE = (process.argv[2] || process.env.NC_BASE || 'http://127.0.0.1:8123').replace(/\/$/, '');
const SHOT_DIR = process.env.NC_SHOTS || path.join(os.tmpdir(), 'nc-shots');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (ok || detail === undefined ? '' : '\n      ' + JSON.stringify(detail)));
}

(async () => {
  try { fs.mkdirSync(SHOT_DIR, { recursive: true }); } catch (e) { /* ignore */ }
  const consoleErrors = [];

  await withPage({
    url: BASE + '/?demo=interact',
    waitExpr: 'NC.app && NC.app.ready && document.querySelectorAll(".node").length > 0',
    console: (type, text) => {
      if (type === 'error' || type === 'exception') consoleErrors.push(text);
    }
  }, async ({ ev, cdp, shot }) => {
    const ms = (type, x, y, opts) => cdp.send('Input.dispatchMouseEvent', Object.assign({ type, x, y }, opts || {}));
    const move = (x, y) => ms('mouseMoved', x, y, { button: 'none', buttons: 0 });
    const press = (x, y, opts) => ms('mousePressed', x, y, Object.assign({ button: 'left', buttons: 1, clickCount: 1 }, opts || {}));
    const release = (x, y, opts) => ms('mouseReleased', x, y, Object.assign({ button: 'left', buttons: 0, clickCount: 1 }, opts || {}));

    async function drag(from, to, steps = 10) {
      await move(from.x, from.y);
      await press(from.x, from.y);
      for (let i = 1; i <= steps; i++) {
        await move(from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps);
        await sleep(14);
      }
      await release(to.x, to.y);
      await sleep(120);
    }

    async function dblclick(x, y) {
      await press(x, y, { clickCount: 1 }); await release(x, y, { clickCount: 1 });
      await press(x, y, { clickCount: 2 }); await release(x, y, { clickCount: 2 });
      await sleep(220);
    }

    async function key(name, code, vk, modifiers) {
      const base = { key: name, code: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: modifiers || 0 };
      await cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, base));
      await cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base));
      await sleep(80);
    }

    const rect = async (sel) => ev(`(function(){
      var el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return null;
      var r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, w: r.width, h: r.height };
    })()`);

    const state = async () => ev(`(function(){
      var a = NC.app, g = a.graph;
      var menu = document.querySelector('#layer .menu');
      var q = function (s) { return document.querySelector(s); };
      return {
        nodes: g ? g.nodes.length : 0,
        edges: g ? g.edges.length : 0,
        menuOpen: !!menu,
        menuItems: menu ? [...menu.querySelectorAll('.menu-item')].map(b => b.textContent.trim()) : [],
        selection: a.selection.size,
        selectedEdge: a.selectedEdge,
        saveState: document.getElementById('save-state').textContent,
        code: a.codeInfo ? a.codeInfo.expected : null,
        errors: a.codeInfo ? a.codeInfo.errors.slice() : null,
        toast: (q('#toast-host .toast') || {}).textContent || null,
        history: a.history.length,
        domNodes: document.querySelectorAll('.node').length
      };
    })()`, true);

    const vp = await rect('#viewport');
    const st0 = await state();

    /* 1. double-click empty canvas → quick add menu */
    await dblclick(vp.left + vp.w * 0.58, vp.top + vp.h * 0.72);
    const st1 = await state();
    check('double-click opens the quick-add menu', st1.menuOpen === true && st1.menuItems.length > 5, st1.menuItems.length);
    const focusedSearch = await ev('!!(document.activeElement && document.activeElement.closest(".menu-search"))');
    check('quick-add focuses its search field', focusedSearch === true);

    /* 2. filter + Enter adds the node at the click point */
    await cdp.send('Input.insertText', { text: 'while' });
    await sleep(150);
    const filtered = await state();
    check('search filters the node list', filtered.menuItems.length > 0 && filtered.menuItems.length < st1.menuItems.length, filtered.menuItems);
    await key('Enter', 'Enter', 13);
    await sleep(400);
    const st2 = await state();
    const newNode = await ev(`(function(){
      var n = NC.app.graph.nodes.find(function (x) { return x.snippet === 'js-core/while'; });
      return n ? { id: n.id, x: n.x, y: n.y } : null;
    })()`);
    check('Enter inserts the chosen snippet', st2.nodes === st0.nodes + 1 && newNode != null, { nodes: st2.nodes, newNode });
    check('quick-add menu closes after inserting', st2.menuOpen === false);
    check('inserted node is selected', st2.selection === 1, st2.selection);

    /* 3. drag the node by its header */
    const headRect = await rect('.node[data-id="' + newNode.id + '"] .node-head');
    await drag({ x: headRect.x, y: headRect.y }, { x: headRect.x + 130, y: headRect.y + 40 });
    const moved = await ev(`(function(){
      var n = NC.model.nodeById(NC.app.graph, ${JSON.stringify(newNode.id)});
      return { x: n.x, y: n.y, zoom: NC.app.graph.view.zoom };
    })()`);
    check('dragging the header moves the node', moved.x > newNode.x + 100 && moved.y > newNode.y + 25, { before: newNode, after: moved });

    /* 3b. typing inside a field must not fire canvas shortcuts */
    const nodesBeforeTyping = (await state()).nodes;
    await ev(`(function(){
      var i = document.querySelector('.node[data-id="${newNode.id}"] input[data-field="condition"]');
      i.focus(); return true;
    })()`);
    await cdp.send('Input.insertText', { text: 'd' });
    await sleep(150);
    const typed = await state();
    check('typing in a field does not add/duplicate nodes', typed.nodes === nodesBeforeTyping && typed.menuOpen === false, typed.nodes);
    await ev(`(function(){
      var i = document.querySelector('.node[data-id="${newNode.id}"] input[data-field="condition"]');
      i.focus(); i.select(); return true;
    })()`);
    await cdp.send('Input.insertText', { text: 'true' });
    await key('Escape', 'Escape', 27);
    await sleep(1250);

    /* 4. edit a value field inline → code regenerates */
    const field = await rect('.node[data-id="n_for"] input[data-field="condition"]');
    check('value slots render an inline editor', field != null);
    await press(field.x, field.y);
    await release(field.x, field.y);
    await ev(`(function(){ var i = document.querySelector('.node[data-id="n_for"] input[data-field="condition"]'); i.focus(); i.select(); return true; })()`);
    await cdp.send('Input.insertText', { text: 'i < 5' });
    await key('Escape', 'Escape', 27);
    await sleep(1250);
    const st3 = await state();
    check('field edit lands in the generated code', st3.code.includes('for (let i = 0; i < 5; i++)'), st3.code.split('\n').filter(l => l.includes('for ')));
    check('field edit saves automatically', st3.saveState === 'Saved', st3.saveState);

    /* 5. drag a wire from the for-loop exec-out to the new while exec-in */
    const fromPin = await rect('.node[data-id="n_for"] > .pin.exec.out');
    const toPin = await rect('.node[data-id="' + newNode.id + '"] > .pin.exec.in');
    await drag(fromPin, toPin, 12);
    await sleep(1250);
    const st4 = await state();
    check('pin-to-pin drag creates an exec link', st4.edges === st2.edges + 1, { edges: st4.edges });
    check('linked statement appears in the output', st4.code.includes('while (true) {'), st4.code.split('\n').filter(l => l.includes('while')));

    /* 6. edit the while condition */
    await ev(`(function(){
      var i = document.querySelector('.node[data-id="${newNode.id}"] input[data-field="condition"]');
      i.focus(); i.select(); return true;
    })()`);
    await cdp.send('Input.insertText', { text: 'i < 5' });
    await key('Escape', 'Escape', 27);
    await sleep(1250);
    const st5 = await state();
    check('nested body + condition compile together', st5.code.includes('while (i < 5) {'), st5.code.split('\n').filter(l => l.includes('while')));

    /* 7. marquee select over empty space then delete */
    const marqueeFrom = { x: vp.left + vp.w * 0.30, y: vp.top + vp.h * 0.55 };
    const marqueeTo = { x: vp.left + vp.w * 0.95, y: vp.top + vp.h * 0.95 };
    await drag(marqueeFrom, marqueeTo, 12);
    const st6 = await state();
    check('marquee selects nodes', st6.selection >= 1, st6.selection);
    await key('Delete', 'Delete', 46);
    await sleep(400);
    const st7 = await state();
    const dangling = await ev(`NC.app.graph.edges.filter(function (e) {
      return !NC.model.nodeById(NC.app.graph, e.from.node) || !NC.model.nodeById(NC.app.graph, e.to.node);
    }).length`);
    check('Delete removes exactly the marquee selection', st7.nodes === st6.nodes - st6.selection, { before: st6.nodes, selected: st6.selection, after: st7.nodes });
    check('deleting nodes also drops their wires', st7.edges < st6.edges && dangling === 0, { edgesBefore: st6.edges, edgesAfter: st7.edges, dangling });

    /* 8. right-click node → duplicate → undo */
    const logHead = await rect('.node[data-id="n_log"] .node-head');
    await press(logHead.x, logHead.y, { button: 'right', buttons: 2 });
    await release(logHead.x, logHead.y, { button: 'right', buttons: 0 });
    await sleep(220);
    const st8 = await state();
    check('right-click opens the node menu', st8.menuOpen === true && st8.menuItems.some(t => /Duplicate/i.test(t)), st8.menuItems.slice(0, 6));
    await ev(`(function(){
      var b = [...document.querySelectorAll('.menu-item')].find(function (x) { return /Duplicate/i.test(x.textContent); });
      if (b) b.click();
      return !!b;
    })()`);
    await sleep(500);
    const st9 = await state();
    check('Duplicate adds a copy', st9.nodes === st8.nodes + 1, { before: st8.nodes, after: st9.nodes });
    await key('z', 'KeyZ', 90, 2);
    await sleep(400);
    const st10 = await state();
    check('Ctrl+Z undoes the duplicate', st10.nodes === st8.nodes, { nodes: st10.nodes });

    /* 9. dragging a wire to empty canvas opens a filtered quick-add */
    const forOut = await rect('.node[data-id="n_for"] > .pin.exec.out');
    const emptySpot = { x: vp.left + vp.w * 0.45, y: vp.top + vp.h * 0.88 };
    await drag(forOut, emptySpot, 10);
    await sleep(250);
    const stLink = await state();
    check('drop-on-canvas asks what to connect next', stLink.menuOpen === true && stLink.menuItems.length > 0 && stLink.menuItems.length < 29, stLink.menuItems.length);
    await key('Escape', 'Escape', 27);
    check('Escape closes the quick-add without adding', (await state()).menuOpen === false);

    /* 10. type-to-search while dragging a wire */
    const forOut2 = await rect('.node[data-id="n_for"] > .pin.exec.out');
    const wireSpot = { x: vp.left + vp.w * 0.42, y: vp.top + vp.h * 0.80 };
    await move(forOut2.x, forOut2.y);
    await press(forOut2.x, forOut2.y);
    for (let i = 1; i <= 6; i++) {
      await move(forOut2.x + (wireSpot.x - forOut2.x) * i / 6, forOut2.y + (wireSpot.y - forOut2.y) * i / 6);
      await sleep(14);
    }
    await key('l', 'KeyL', 76);
    await release(wireSpot.x, wireSpot.y);
    await sleep(260);
    const wireTyped = await ev(`(function(){
      var input = document.querySelector('#layer .menu-search input');
      var menu = document.querySelector('#layer .menu');
      return {
        open: !!menu,
        query: input ? input.value : null,
        items: menu ? [...menu.querySelectorAll('.menu-item')].map(function (b) { return b.textContent.trim(); }) : []
      };
    })()`);
    check('typing during a wire drag opens the add menu', wireTyped.open === true && wireTyped.query === 'l', wireTyped);
    check('type-to-search keeps only compatible candidates', wireTyped.items.length > 0 && wireTyped.items.length < 29, wireTyped.items.length);
    await key('Escape', 'Escape', 27);

    /* 11. sidebar node click adds at the last canvas position */
    const dropPoint = { x: vp.left + vp.w * 0.70, y: vp.top + vp.h * 0.55 };
    await move(dropPoint.x, dropPoint.y);
    await sleep(120);
    const expected = await ev('NC.canvas.screenToGraph(' + dropPoint.x + ',' + dropPoint.y + ')');
    await ev(`(function(){
      var el = document.querySelector('.palette-item[data-ref="js-core/log"]');
      if (el) el.scrollIntoView({ block: 'center' });
      return !!el;
    })()`);
    const itemRect = await rect('.palette-item[data-ref="js-core/log"]');
    const beforeSidebarAdd = (await state()).nodes;
    await press(itemRect.x, itemRect.y);
    await release(itemRect.x, itemRect.y);
    await sleep(500);
    const sidebarAdd = await ev(`(function(){
      var ns = NC.app.graph.nodes.filter(function (n) { return n.snippet === 'js-core/log'; });
      var n = ns[ns.length - 1];
      return n ? { x: n.x, y: n.y } : null;
    })()`);
    const afterSidebarAdd = (await state()).nodes;
    check('sidebar click adds a node at the last canvas position',
      afterSidebarAdd === beforeSidebarAdd + 1 && sidebarAdd != null &&
      Math.abs(sidebarAdd.x - expected.x) < 50 && Math.abs(sidebarAdd.y - expected.y) < 50,
      { expected, sidebarAdd, beforeSidebarAdd, afterSidebarAdd });
    await key('z', 'KeyZ', 90, 2);
    await sleep(350);

    /* 12. key hygiene */
    check('no console errors during interaction', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    const final = await state();
    check('generated code stays valid', Array.isArray(final.errors) && final.errors.length === 0, final.errors);
    await shot(path.join(SHOT_DIR, 'interaction.png'));
  });

  const fails = results.filter(x => !x.ok);
  console.log('\n' + (results.length - fails.length) + '/' + results.length + ' interaction checks passed');
  process.exit(fails.length ? 1 : 0);
})().catch(err => {
  console.error('INTERACT CRASHED', err && err.stack || err);
  process.exit(1);
});
