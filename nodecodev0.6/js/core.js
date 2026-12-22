/* NodeCode Studio — core utilities (no dependencies) */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});

  const uid = (prefix) => (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function escapeRegExp(s) {
    return String(s == null ? '' : s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function slugify(s, fallback) {
    const out = String(s || '')
      .toLowerCase().trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return out || fallback || 'untitled';
  }

  /* Slugs a path while keeping its folder structure: "src/UI Panel" -> "src/ui-panel". */
  function slugifyPath(s, fallback) {
    const parts = String(s || '').replace(/\\/g, '/').split('/').filter(Boolean);
    const out = parts.map(p => slugify(p, '')).filter(Boolean).join('/');
    return out || fallback || 'untitled';
  }

  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  function debounce(fn, ms) {
    let t = null;
    const wrapped = function (...args) {
      clearTimeout(t);
      t = setTimeout(() => { t = null; fn.apply(this, args); }, ms);
    };
    wrapped.flush = function (...args) { if (t) { clearTimeout(t); t = null; fn.apply(this, args); } };
    wrapped.cancel = () => { clearTimeout(t); t = null; };
    return wrapped;
  }

  function deepClone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

  /* 64-bit FNV-1a: fast, deterministic change detection for the dual-source hash. */
  function fnv1a64(str) {
    const bytes = new TextEncoder().encode(String(str));
    let h = 14695981039346656037n;
    const prime = 1099511628211n;
    const mask = 0xffffffffffffffffn;
    for (let i = 0; i < bytes.length; i++) {
      h ^= BigInt(bytes[i]);
      h = (h * prime) & mask;
    }
    return h.toString(16).padStart(16, '0');
  }

  function isTypingTarget(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
  }

  /* ---------- line diff ---------- */
  function lineDiff(aText, bText) {
    const A = String(aText == null ? '' : aText).split('\n');
    const B = String(bText == null ? '' : bText).split('\n');
    const n = A.length, m = B.length;
    if (n * m > 6000000) {
      return [{ type: 'hunk', text: 'Files are too large to diff here. Use the hash to compare.' }];
    }
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * w + j] = A[i] === B[j]
          ? dp[(i + 1) * w + j + 1] + 1
          : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
      }
    }
    const ops = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { ops.push({ type: 'ctx', text: A[i], a: i + 1, b: j + 1 }); i++; j++; }
      else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { ops.push({ type: 'del', text: A[i], a: i + 1 }); i++; }
      else { ops.push({ type: 'add', text: B[j], b: j + 1 }); j++; }
    }
    while (i < n) { ops.push({ type: 'del', text: A[i], a: i + 1 }); i++; }
    while (j < m) { ops.push({ type: 'add', text: B[j], b: j + 1 }); j++; }

    // collapse long unchanged runs, keep 4 lines of context
    const out = [];
    const ctx = 4;
    let lastShown = -1;
    for (let k = 0; k < ops.length; k++) {
      if (ops[k].type === 'ctx') continue;
      const from = Math.max(0, k - ctx), to = Math.min(ops.length - 1, k + ctx);
      if (from > lastShown + 1) out.push({ type: 'hunk', text: '···' });
      for (let q = Math.max(from, lastShown + 1); q <= to; q++) {
        if (out.length && out[out.length - 1] === ops[q]) continue;
        out.push(ops[q]);
      }
      lastShown = to;
    }
    if (!ops.some(o => o.type !== 'ctx')) return [];
    const tail = Math.min(ops.length, lastShown + ctx + 1);
    for (let q = lastShown + 1; q < tail; q++) out.push(ops[q]);
    return out;
  }

  /* ---------- stored (uncompressed) zip writer ---------- */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function u16(n) { return [n & 255, (n >>> 8) & 255]; }
  function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }

  function zipStore(files) {
    const enc = new TextEncoder();
    const chunks = [];
    const central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
    const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;

    for (const f of files) {
      const nameBytes = enc.encode(f.path);
      const data = f.bytes || enc.encode(String(f.text == null ? '' : f.text));
      const crc = crc32(data);
      const local = [
        ...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0),
        ...u16(dosTime), ...u16(dosDate),
        ...u32(crc), ...u32(data.length), ...u32(data.length),
        ...u16(nameBytes.length), ...u16(0)
      ];
      chunks.push(new Uint8Array(local), nameBytes, data);
      central.push({ nameBytes, crc, size: data.length, offset });
      offset += local.length + nameBytes.length + data.length;
    }

    const cdStart = offset;
    let cdSize = 0;
    for (const c of central) {
      const hdr = [
        ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0),
        ...u16(dosTime), ...u16(dosDate),
        ...u32(c.crc), ...u32(c.size), ...u32(c.size),
        ...u16(c.nameBytes.length), ...u16(0), ...u16(0),
        ...u16(0), ...u16(0), ...u32(0), ...u32(c.offset)
      ];
      chunks.push(new Uint8Array(hdr), c.nameBytes);
      cdSize += hdr.length + c.nameBytes.length;
    }
    const eocd = [
      ...u32(0x06054b50), ...u16(0), ...u16(0),
      ...u16(central.length), ...u16(central.length),
      ...u32(cdSize), ...u32(cdStart), ...u16(0)
    ];
    chunks.push(new Uint8Array(eocd));
    return new Blob(chunks, { type: 'application/zip' });
  }

  function anchorDownload(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  /* Inside the Android WebView wrapper, window.NodeCodeAndroid.saveBlob writes
     the file to Downloads/NodeCode (blob: anchor downloads do not work there). */
  function downloadBlob(name, blob) {
    const bridge = window.NodeCodeAndroid;
    if (bridge && typeof bridge.saveBlob === 'function' && typeof FileReader !== 'undefined') {
      try {
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const res = String(reader.result || '');
            const comma = res.indexOf(',');
            const b64 = comma >= 0 ? res.slice(comma + 1) : res;
            bridge.saveBlob(name, blob.type || 'application/octet-stream', b64);
          } catch (err) {
            console.warn('[android] saveBlob failed, using browser download', err);
            anchorDownload(name, blob);
          }
        };
        reader.onerror = () => anchorDownload(name, blob);
        reader.readAsDataURL(blob);
        return;
      } catch (e) {
        console.warn('[android] save bridge failed, using browser download', e);
      }
    }
    anchorDownload(name, blob);
  }

  async function shareOrDownload(name, blob) {
    try {
      if (navigator.canShare) {
        const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: name });
          return 'shared';
        }
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
    }
    downloadBlob(name, blob);
    return 'downloaded';
  }

  /* ---------- toasts ---------- */
  let toastHost = null;
  function toast(message, kind, ms) {
    if (!toastHost) toastHost = document.getElementById('toast-host');
    if (!toastHost) return;
    const t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.textContent = message;
    toastHost.appendChild(t);
    while (toastHost.children.length > 4) toastHost.firstElementChild.remove();
    setTimeout(() => {
      t.style.opacity = '0';
      t.style.transition = 'opacity .18s';
      setTimeout(() => t.remove(), 200);
    }, ms || 2600);
  }

  function fmtTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    const pad = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function sortBy(arr, fn) {
    return arr.slice().sort((a, b) => {
      const av = fn(a), bv = fn(b);
      return av < bv ? -1 : av > bv ? 1 : 0;
    });
  }

  /* Clipboard with a document.execCommand fallback for older Android webviews. */
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove();
      return ok;
    }
  }

  NC.util = {
    uid, escapeHtml, escapeRegExp, slugify, slugifyPath, clamp, debounce, deepClone,
    fnv1a64, isTypingTarget, lineDiff, zipStore, crc32,
    downloadBlob, shareOrDownload, copyText, toast, fmtTime, sortBy
  };
})();
