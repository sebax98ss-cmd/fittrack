// Backend local (IndexedDB) con la misma interfaz que GitHubBackend.
// Sirve para "probar sin token" y como modo offline de un solo dispositivo.

const DB_NAME = 'fittrack';
const STORE = 'files';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result.result);
    t.onerror = () => reject(t.error);
  });
}

export class LocalBackend {
  constructor() { this.blobUrls = new Map(); }

  async test() { await openDB(); return { private: true, local: true }; }

  async readJSON(path) {
    const v = await tx('readonly', s => s.get(path));
    return v === undefined ? null : JSON.parse(v);
  }

  async writeJSON(path, data) {
    await tx('readwrite', s => s.put(JSON.stringify(data), path));
  }

  forget() { /* sin shas en local */ }

  async putFile(path, b64, mime) {
    await tx('readwrite', s => s.put({ b64, mime }, path));
  }

  async getFileUrl(path) {
    if (this.blobUrls.has(path)) return this.blobUrls.get(path);
    const v = await tx('readonly', s => s.get(path));
    if (!v) throw new Error('Foto no encontrada');
    const bytes = Uint8Array.from(atob(v.b64), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: v.mime }));
    this.blobUrls.set(path, url);
    return url;
  }

  async deleteFile(path) {
    await tx('readwrite', s => s.delete(path));
    this.blobUrls.delete(path);
  }

  /** Exporta todo (para pasar los datos al repo de GitHub o hacer backup). */
  async exportAll() {
    const out = {};
    await tx('readonly', s => {
      const req = s.openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (c) { out[c.key] = c.value; c.continue(); }
      };
      return req;
    });
    return out;
  }
}
