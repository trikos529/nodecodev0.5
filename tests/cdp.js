#!/usr/bin/env node
/* Minimal CDP driver: boots headless Chrome, navigates, waits, evaluates, screenshots.
   Usage: node tests/cdp.js <url> [screenshot.png] [waitExpr] */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CHROME = process.env.CHROME_PATH || '/data/user/0/com.oc.ide/files/runtime/bin/chrome';
const PORT = 9333 + Math.floor(Math.random() * 200);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-chrome-'));
const url = process.argv[2] || 'http://127.0.0.1:8123/?demo=1';
const shot = process.argv[3] || '';
const waitExpr = process.argv[4] || 'false';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function waitForPort() {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch('http://127.0.0.1:' + PORT + '/json/version');
      if (res.ok) return await res.json();
    } catch (e) { /* retry */ }
    await sleep(120);
  }
  throw new Error('Chrome debugging port never opened');
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let nextId = 1;
    const events = [];
    ws.onopen = () => resolve({
      send(method, params) {
        const id = nextId++;
        return new Promise((res, rej) => {
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params: params || {} }));
        });
      },
      ws,
      events,
      waitEvent(name, timeout) {
        return new Promise((res) => {
          const hit = events.find(e => e.method === name);
          if (hit) return res(hit.params);
          const t = setTimeout(() => res(null), timeout || 15000);
          const iv = setInterval(() => {
            const h = events.find(e => e.method === name);
            if (h) { clearInterval(iv); clearTimeout(t); res(h.params); }
          }, 60);
        });
      }
    });
    ws.onmessage = (msg) => {
      const data = JSON.parse(msg.data);
      if (data.id && pending.has(data.id)) {
        const p = pending.get(data.id);
        pending.delete(data.id);
        if (data.error) p.rej(new Error(data.error.message));
        else p.res(data.result);
      } else if (data.method) {
        events.push(data);
        if (data.method === 'Runtime.consoleAPICalled') {
          const args = data.params.args.map(a => a.value !== undefined ? a.value : a.description || a.type);
          const line = '[' + data.params.type + '] ' + args.join(' ');
          if (!/dbus|inotify/i.test(line)) console.log('CONSOLE', line);
        }
        if (data.method === 'Runtime.exceptionThrown') {
          const d = data.params.exceptionDetails;
          console.log('EXCEPTION', (d.exception && (d.exception.description || d.exception.value)) || d.text);
        }
        if (data.method === 'Log.entryAdded') {
          const e = data.params.entry;
          if (!/favicon|dbus|inotify/i.test(e.text)) console.log('LOG', e.level, e.text);
        }
      }
    };
    ws.onerror = reject;
  });
}

(async () => {
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1280,860', '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + profile,
    '--no-first-run', '--disable-extensions', '--mute-audio',
    'about:blank'
  ], { stdio: ['ignore', 'ignore', 'ignore'] });

  const cleanup = (code) => {
    try { chrome.kill('SIGKILL'); } catch (e) {}
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
    process.exit(code || 0);
  };
  process.on('SIGINT', () => cleanup(1));

  try {
    await waitForPort();
    const targetRes = await fetch('http://127.0.0.1:' + PORT + '/json/new?about:blank', { method: 'PUT' });
    const target = await targetRes.json();
    const cdp = await connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url });
    await cdp.waitEvent('Page.loadEventFired', 20000);

    const started = Date.now();
    let ready = false;
    while (Date.now() - started < 25000) {
      try {
        const r = await cdp.send('Runtime.evaluate', {
          expression: 'Boolean(' + waitExpr + ')', returnByValue: true
        });
        if (r.result && r.result.value === true) { ready = true; break; }
      } catch (e) { /* page may be navigating */ }
      await sleep(250);
    }
    console.log(ready ? 'READY' : 'WAIT-TIMEOUT');

    const info = await cdp.send('Runtime.evaluate', {
      expression: `(function(){
        const q = (s) => document.querySelector(s);
        return {
          bootError: document.documentElement.getAttribute('data-boot-error') || null,
          project: NC.app && NC.app.project ? NC.app.project.name : null,
          graphs: NC.app && NC.app.project ? NC.app.project.graphs : null,
          nodes: NC.app && NC.app.graph ? NC.app.graph.nodes.length : null,
          edges: NC.app && NC.app.graph ? NC.app.graph.edges.length : null,
          domNodes: document.querySelectorAll('.node').length,
          palette: document.querySelectorAll('.palette-item').length,
          libraryNodes: document.querySelectorAll('.node-row').length,
          codePath: q('#code-path') ? q('#code-path').textContent : null,
          codeLines: q('#code-text') ? q('#code-text').textContent.split('\\n').length : null,
          errors: NC.app && NC.app.codeInfo ? NC.app.codeInfo.errors : null,
          stale: NC.app && NC.app.codeInfo ? NC.app.codeInfo.stale : null,
          storage: NC.fs ? NC.fs.mode : null,
          startVisible: q('#start-screen') ? !q('#start-screen').hidden : null
        };
      })()`, returnByValue: true
    });
    console.log('INFO', JSON.stringify(info.result.value, null, 2));

    if (shot) {
      await sleep(500);
      const png = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(shot, Buffer.from(png.data, 'base64'));
      console.log('SHOT', shot);
    }

    // allow caller to run an extra expression via env
    if (process.env.NC_EVAL) {
      const r = await cdp.send('Runtime.evaluate', { expression: process.env.NC_EVAL, awaitPromise: true, returnByValue: true });
      console.log('EVAL', JSON.stringify(r.result && r.result.value, null, 2));
    }
    cleanup(0);
  } catch (err) {
    console.error('FAILED', err && err.stack || err);
    cleanup(1);
  }
})();
