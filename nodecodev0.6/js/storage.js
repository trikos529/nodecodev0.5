/* NodeCode Studio v0.6 — storage layer.
   OPFS when available (http/https), IndexedDB fallback (file:// on Chrome),
   in-memory last resort. Paths are slash-separated relative to the app root.

   v0.6 mirrors the repository layout 1:1: a graph named "src/ui/panel" is stored
   as nodecode_ir/src/ui/panel.json and emits src/ui/panel.<ext>. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const DB_NAME = 'nodecode-studio';
  const STORE = 'files';

  class FileStore {
    constructor() {
      this.mode = 'mem';
      this.root = null;
      this.db = null;
      this.mem = new Map();
    }

    async init() {
      if (navigator.storage && navigator.storage.getDirectory) {
        try {
          this.root = await navigator.storage.getDirectory();
          this.mode = 'opfs';
          return this.mode;
        } catch (err) {
          console.warn('[storage] OPFS unavailable:', err && err.message);
        }
      }
      try {
        await this.openIDB();
        this.mode = 'idb';
        return this.mode;
      } catch (err) {
        console.warn('[storage] IndexedDB unavailable:', err && err.message);
      }
      this.mode = 'mem';
      return this.mode;
    }

    openIDB() {
      return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('no indexedDB'));
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        };
        req.onsuccess = () => { this.db = req.result; resolve(); };
        req.onerror = () => reject(req.error || new Error('idb open failed'));
        req.onblocked = () => reject(new Error('idb blocked'));
      });
    }

    idbStore(mode) {
      return this.db.transaction(STORE, mode).objectStore(STORE);
    }

    idbReq(req) {
      return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    parts(path) { return String(path || '').split('/').filter(Boolean); }

    async dirHandle(parts, create) {
      let h = this.root;
      for (const p of parts) h = await h.getDirectoryHandle(p, { create: !!create });
      return h;
    }

    async read(path) {
      const parts = this.parts(path);
      if (!parts.length) return null;
      if (this.mode === 'opfs') {
        try {
          const dir = await this.dirHandle(parts.slice(0, -1), false);
          const fh = await dir.getFileHandle(parts[parts.length - 1]);
          const file = await fh.getFile();
          return await file.text();
        } catch (e) { return null; }
      }
      if (this.mode === 'idb') {
        const v = await this.idbReq(this.idbStore('readonly').get(path));
        return v == null ? null : String(v);
      }
      return this.mem.has(path) ? this.mem.get(path) : null;
    }

    async write(path, text) {
      const parts = this.parts(path);
      if (!parts.length) throw new Error('empty path');
      if (this.mode === 'opfs') {
        const dir = await this.dirHandle(parts.slice(0, -1), true);
        const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
        const w = await fh.createWritable();
        await w.write(String(text));
        await w.close();
        return;
      }
      if (this.mode === 'idb') {
        await this.idbReq(this.idbStore('readwrite').put(String(text), path));
        return;
      }
      this.mem.set(path, String(text));
    }

    async exists(path) {
      const parts = this.parts(path);
      if (!parts.length) return false;
      if (this.mode === 'opfs') {
        try {
          const dir = await this.dirHandle(parts.slice(0, -1), false);
          await dir.getFileHandle(parts[parts.length - 1]);
          return true;
        } catch (e) { return false; }
      }
      if (this.mode === 'idb') return (await this.read(path)) != null;
      return this.mem.has(path);
    }

    async remove(path) {
      const parts = this.parts(path);
      if (!parts.length) return;
      if (this.mode === 'opfs') {
        try {
          const dir = await this.dirHandle(parts.slice(0, -1), false);
          await dir.removeEntry(parts[parts.length - 1], { recursive: true });
        } catch (e) { /* already gone */ }
        return;
      }
      if (this.mode === 'idb') {
        await this.idbReq(this.idbStore('readwrite').delete(path));
        return;
      }
      this.mem.delete(path);
    }

    async list(path) {
      const parts = this.parts(path);
      if (this.mode === 'opfs') {
        try {
          const dir = await this.dirHandle(parts, false);
          const out = [];
          for await (const [name, handle] of dir.entries()) {
            out.push({ name, kind: handle.kind, path: (parts.length ? parts.join('/') + '/' : '') + name });
          }
          return out.sort((a, b) => a.name.localeCompare(b.name));
        } catch (e) { return []; }
      }
      if (this.mode === 'idb') {
        const keys = await this.idbReq(this.idbStore('readonly').getAllKeys());
        const prefix = parts.length ? parts.join('/') + '/' : '';
        const seen = new Map();
        for (const k of keys) {
          if (!k.startsWith(prefix)) continue;
          const rest = k.slice(prefix.length);
          const first = rest.split('/')[0];
          if (!first) continue;
          if (!rest.includes('/')) seen.set(first, { name: first, kind: 'file', path: prefix + first });
          else if (!seen.has(first)) seen.set(first, { name: first, kind: 'directory', path: prefix + first });
        }
        return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
      }
      const prefix = parts.length ? parts.join('/') + '/' : '';
      const seen = new Map();
      for (const k of this.mem.keys()) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        const first = rest.split('/')[0];
        if (!first) continue;
        if (!rest.includes('/')) seen.set(first, { name: first, kind: 'file', path: prefix + first });
        else if (!seen.has(first)) seen.set(first, { name: first, kind: 'directory', path: prefix + first });
      }
      return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
    }

    async readJSON(path) {
      const txt = await this.read(path);
      if (txt == null || txt === '') return null;
      try { return JSON.parse(txt); } catch (e) {
        throw new Error('Invalid JSON in ' + path + ': ' + e.message);
      }
    }

    async writeJSON(path, obj) {
      return this.write(path, JSON.stringify(obj, null, 2) + '\n');
    }

    async walk(dir) {
      const out = [];
      const entries = await this.list(dir);
      for (const ent of entries) {
        if (ent.kind === 'directory') out.push(...await this.walk(ent.path));
        else out.push(ent);
      }
      return out;
    }

    async removeTree(dir) {
      if (this.mode === 'opfs') {
        await this.remove(dir);
        return;
      }
      if (this.mode === 'idb') {
        const files = await this.walk(dir);
        for (const f of files) await this.remove(f.path);
        return;
      }
      for (const k of [...this.mem.keys()]) {
        if (k === dir || k.startsWith(dir + '/')) this.mem.delete(k);
      }
    }
  }

  const fs = new FileStore();

  /* A graph name is a repository-relative path without an extension, e.g.
     "src/ui/panel". Legacy names ("main") are mapped under src/. */
  function graphBase(name) {
    const n = String(name || '').replace(/^\/+/, '');
    return n.includes('/') ? n : 'src/' + n;
  }

  const P = {
    projectDir: (id) => 'projects/' + id,
    projectJson: (id) => 'projects/' + id + '/project.json',
    irDir: (id) => 'projects/' + id + '/nodecode_ir',
    /* nodecode_ir/ mirrors src/ 1:1: graph "src/ui/panel" -> nodecode_ir/src/ui/panel.json */
    irFile: (id, graph) => 'projects/' + id + '/nodecode_ir/' + graphBase(graph) + '.json',
    srcDir: (id) => 'projects/' + id + '/src',
    srcFile: (project, graph, extension) =>
      'projects/' + project.id + '/' + graphBase(graph) + '.' + (extension || project.extension || 'txt'),
    libraryDir: 'library',
    collectionFile: (id) => 'library/' + id + '.json',
    graphBase: graphBase
  };

  const store = {
    fs, P,

    async seedLibrary() {
      const existing = await fs.list(P.libraryDir);
      if (existing.length) return false;
      const demo = NC.DEMO_COLLECTION;
      if (!demo) return false;
      await fs.writeJSON(P.collectionFile(demo.id), demo);
      const extras = Array.isArray(NC.EXTRA_COLLECTIONS) ? NC.EXTRA_COLLECTIONS : [];
      for (const col of extras) {
        if (col && col.id && col.id !== demo.id) await fs.writeJSON(P.collectionFile(col.id), col);
      }
      return true;
    },

    async loadLibrary() {
      const out = [];
      const files = (await fs.list(P.libraryDir)).filter(f => f.kind === 'file' && f.name.endsWith('.json'));
      for (const f of files) {
        try {
          const json = await fs.readJSON(f.path);
          if (!json || !Array.isArray(json.nodes)) continue;
          const res = NC.model.normalizeCollection(json);
          if (res.collection) out.push(res.collection);
          if (res.errors.length) console.warn('[library]', f.name, res.errors);
        } catch (err) {
          console.warn('[library] skipping', f.path, err.message);
        }
      }
      return out.sort((a, b) => a.id.localeCompare(b.id));
    },

    async loadCollectionRaw(id) {
      return fs.readJSON(P.collectionFile(id));
    },

    async saveCollection(col) {
      await fs.writeJSON(P.collectionFile(col.id), col);
    },

    async deleteCollection(id) {
      await fs.remove(P.collectionFile(id));
    },

    async listProjects() {
      const dirs = (await fs.list('projects')).filter(d => d.kind === 'directory');
      const out = [];
      for (const d of dirs) {
        try {
          const proj = await fs.readJSON(P.projectJson(d.name));
          if (proj) out.push(proj);
        } catch (err) {
          console.warn('[projects] unreadable', d.name, err.message);
        }
      }
      return out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    },

    async loadProject(id) {
      return fs.readJSON(P.projectJson(id));
    },

    async saveProject(project) {
      await fs.writeJSON(P.projectJson(project.id), project);
    },

    async loadGraph(projectId, graph) {
      return fs.readJSON(P.irFile(projectId, graph));
    },

    async saveGraph(projectId, graph, ir) {
      await fs.writeJSON(P.irFile(projectId, graph), ir);
    },

    async readSrc(project, graph) {
      return fs.read(P.srcFile(project, graph));
    },

    async writeSrc(project, graph, code) {
      await fs.write(P.srcFile(project, graph), code);
    },

    async deleteProject(id) {
      await fs.removeTree(P.projectDir(id));
    },

    async projectFiles(id) {
      return fs.walk(P.projectDir(id));
    },

    async libraryFiles() {
      return fs.walk(P.libraryDir);
    },

    /* Export keeps the repository shape: <project>/project.json,
       <project>/nodecode_ir/<same tree as src>, <project>/src/... and the library. */
    async exportEntries(project) {
      const files = [];
      const root = P.projectDir(project.id);
      for (const f of await this.projectFiles(project.id)) {
        const txt = await fs.read(f.path);
        files.push({ path: project.id + '/' + f.path.replace(root + '/', ''), text: txt });
      }
      for (const f of await this.libraryFiles()) {
        const txt = await fs.read(f.path);
        files.push({ path: project.id + '/' + f.path, text: txt });
      }
      return files;
    }
  };

  NC.fs = fs;
  NC.store = store;
  NC.P = P;
})();
