#!/usr/bin/env node
/* Shared headless-Chrome harness for NodeCode Studio tests.
   Spawns Chrome, serves nothing itself (caller starts a server or uses file://),
   connects over CDP using Node's built-in WebSocket, and exposes eval(). */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = process.env.CHROME_PATH || '/data/user/0/com.oc.ide/files/runtime/bin/chrome';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let portCursor = 9400 + Math.floor(Math.random() * 200);

function connect(wsUrl, onConsole) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let nextId = 1;
    const handlers = {};

    ws.onopen = () => resolve({
      send(method, params) {
        const id = nextId++;
        return new Promise((res, rej) => {
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params: params || {} }));
        });
      },
      on(method, fn) { (handlers[method] = handlers[method] || []).push(fn); },
      close() { try { ws.close(); } catch (e) { /* ignore */ } }
    });

    ws.onmessage = (msg) => {
      const data = JSON.parse(msg.data);
      if (data.id && pending.has(data.id)) {
        const p = pending.get(data.id);
        pending.delete(data.id);
        if (data.error) p.rej(new Error(data.error.message));
        else p.res(data.result);
        return;
      }
      (handlers[data.method] || []).forEach(fn => fn(data.params));
      if (data.method === 'Runtime.consoleAPICalled' && onConsole) {
        const args = data.params.args.map(a => a.value !== undefined ? a.value : (a.description || a.type));
        onConsole(data.params.type, args.join(' '));
      }
      if (data.method === 'Runtime.exceptionThrown' && onConsole) {
        const d = data.params.exceptionDetails;
        onConsole('exception', (d.exception && (d.exception.description || d.exception.value)) || d.text);
      }
    };
    ws.onerror = reject;
  });
}

/* fn receives: { ev(expr, awaitPromise), info(), shot(path), page } */
async function withPage(opts, fn) {
  const port = portCursor++;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-chrome-'));
  const viewport = opts.viewport || { width: 1280, height: 860 };
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--window-size=' + viewport.width + ',' + viewport.height,
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + profile,
    '--no-first-run', '--disable-extensions', '--mute-audio',
    '--enable-features=FileSystemAccessAPI',
    'about:blank'
  ], { stdio: ['ignore', 'ignore', 'ignore'] });

  const seed = (opts.seed || []).map(s => ({ path: path.join(profile, s.path), text: s.text }));

  const cleanup = (code) => {
    try { chrome.kill('SIGKILL'); } catch (e) { /* ignore */ }
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    return code;
  };

  let cdp = null;
  try {
    let version = null;
    for (let i = 0; i < 120 && !version; i++) {
      try {
        const res = await fetch('http://127.0.0.1:' + port + '/json/version');
        if (res.ok) version = await res.json();
      } catch (e) { /* retry */ }
      if (!version) await sleep(120);
    }
    if (!version) throw new Error('Chrome debugging port never opened');

    const targetRes = await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' });
    const target = await targetRes.json();
    cdp = await connect(target.webSocketDebuggerUrl, (type, text) => {
      if (opts.console && !/dbus|inotify|favicon/i.test(text)) opts.console(type, text);
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false
    });
    await cdp.send('Page.navigate', { url: opts.url });
    await new Promise(res => {
      const t = setTimeout(res, 20000);
      cdp.on('Page.loadEventFired', () => { clearTimeout(t); res(); });
    });

    const ev = async (expression, awaitPromise) => {
      const r = await cdp.send('Runtime.evaluate', {
        expression, returnByValue: true, awaitPromise: !!awaitPromise, userGesture: true
      });
      if (r.exceptionDetails) {
        const d = r.exceptionDetails;
        throw new Error('eval failed: ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text));
      }
      return r.result ? r.result.value : undefined;
    };

    if (opts.waitExpr) {
      const started = Date.now();
      let ready = false;
      while (Date.now() - started < (opts.waitTimeout || 30000)) {
        try {
          if (await ev('Boolean(' + opts.waitExpr + ')') === true) { ready = true; break; }
        } catch (e) { /* page may still be loading */ }
        await sleep(200);
      }
      if (!ready) throw new Error('waitExpr never became true: ' + opts.waitExpr);
    }

    return await fn({
      ev,
      cdp,
      page: async () => {
        const r = await cdp.send('Runtime.evaluate', {
          expression: `(function(){
            var q = function (s) { return document.querySelector(s); };
            return {
              bootError: document.documentElement.getAttribute('data-boot-error') || null,
              storage: NC.fs ? NC.fs.mode : null,
              project: NC.app && NC.app.project ? NC.app.project.name : null,
              nodes: NC.app && NC.app.graph ? NC.app.graph.nodes.length : null,
              edges: NC.app && NC.app.graph ? NC.app.graph.edges.length : null,
              domNodes: document.querySelectorAll('.node').length,
              palette: document.querySelectorAll('.palette-item').length,
              codePath: q('#code-path') ? q('#code-path').textContent : null,
              codeText: q('#code-text') ? q('#code-text').textContent : null,
              errors: NC.app && NC.app.codeInfo ? NC.app.codeInfo.errors : null,
              stale: NC.app && NC.app.codeInfo ? NC.app.codeInfo.stale : null
            };
          })()`, returnByValue: true
        });
        return r.result.value;
      },
      shot: async (file) => {
        await sleep(400);
        const png = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(file, Buffer.from(png.data, 'base64'));
        return file;
      }
    });
  } finally {
    cleanup(0);
  }
}

module.exports = { withPage, CHROME };
