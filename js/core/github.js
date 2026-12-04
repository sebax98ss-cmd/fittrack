// Backend de almacenamiento sobre un repositorio (privado) de GitHub usando la Contents API.
// Cada escritura = un commit. Los JSON y las fotos quedan versionados en tu repo de datos.

const API = 'https://api.github.com';

export class ConflictError extends Error {
  constructor(msg) { super(msg); this.conflict = true; }
}

// --- base64 <-> UTF-8 (btoa/atob solo manejan Latin-1) ---
export function utf8ToB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function b64ToUtf8(b64) {
  const bin = atob(b64.replace(/\n/g, ''));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function ghError(res) {
  let detail = '';
  try { detail = (await res.json()).message || ''; } catch { /* sin cuerpo */ }
  const hints = {
    401: 'Token inválido o vencido.',
    403: 'El token no tiene permiso (necesita Contents: Read and write) o alcanzaste el límite de la API.',
    404: 'No se encontró el repositorio o el token no tiene acceso a él.',
  };
  return new Error(`GitHub ${res.status}: ${hints[res.status] || detail}`);
}

export class GitHubBackend {
  constructor({ token, owner, repo, branch }) {
    this.token = token;
    this.owner = owner;
    this.repo = repo;
    this.branch = branch || 'main';
    this.shas = new Map();      // sha de cada archivo (obligatorio para actualizar/borrar)
    this.blobUrls = new Map();  // cache de fotos ya descargadas
  }

  _url(path) {
    const p = path.split('/').map(encodeURIComponent).join('/');
    return `${API}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${p}`;
  }

  _fetch(url, { method = 'GET', body, accept = 'application/vnd.github+json' } = {}) {
    return fetch(url, {
      method,
      cache: 'no-store', // evita respuestas cacheadas (otro dispositivo pudo escribir)
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  /** Verifica token y repo. Devuelve info del repo o lanza error. */
  async test() {
    const res = await this._fetch(`${API}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`);
    if (!res.ok) throw await ghError(res);
    const info = await res.json();
    if (info.permissions && !info.permissions.push) throw new Error('El token no tiene permiso de escritura en ese repo.');
    if (info.size === 0) throw new Error('El repo está vacío: créalo marcando "Add a README file".');
    return { private: info.private, defaultBranch: info.default_branch, fullName: info.full_name };
  }

  /** Lee un JSON. Devuelve null si no existe. */
  async readJSON(path) {
    const ref = `?ref=${encodeURIComponent(this.branch)}`;
    const res = await this._fetch(this._url(path) + ref);
    if (res.status === 404) { this.shas.delete(path); return null; }
    if (!res.ok) throw await ghError(res);
    const meta = await res.json();
    this.shas.set(path, meta.sha);
    let text;
    if (meta.encoding === 'base64' && meta.content) {
      text = b64ToUtf8(meta.content);
    } else {
      // Archivos > 1 MB: la API no trae el contenido inline -> se pide en crudo
      const raw = await this._fetch(this._url(path) + ref, { accept: 'application/vnd.github.raw+json' });
      if (!raw.ok) throw await ghError(raw);
      text = await raw.text();
    }
    return JSON.parse(text);
  }

  async writeJSON(path, data, message) {
    return this._put(path, utf8ToB64(JSON.stringify(data, null, 1)), message || `update ${path}`);
  }

  async _put(path, b64, message) {
    const body = { message, content: b64, branch: this.branch };
    const sha = this.shas.get(path);
    if (sha) body.sha = sha;
    const res = await this._fetch(this._url(path), { method: 'PUT', body });
    // 409 = sha desactualizado; 422 = el archivo ya existe y no mandamos sha
    if (res.status === 409 || res.status === 422) throw new ConflictError(`Conflicto al guardar ${path}`);
    if (!res.ok) throw await ghError(res);
    const j = await res.json();
    this.shas.set(path, j.content.sha);
  }

  forget(path) { this.shas.delete(path); }

  /** Sube un archivo binario ya en base64 (fotos). */
  async putFile(path, b64, mime) {
    await this._put(path, b64, `foto ${path.split('/').pop()}`);
  }

  /** Devuelve un object URL para mostrar la foto en un <img>. */
  async getFileUrl(path) {
    if (this.blobUrls.has(path)) return this.blobUrls.get(path);
    const res = await this._fetch(this._url(path) + `?ref=${encodeURIComponent(this.branch)}`,
      { accept: 'application/vnd.github.raw+json' });
    if (!res.ok) throw await ghError(res);
    const url = URL.createObjectURL(await res.blob());
    this.blobUrls.set(path, url);
    return url;
  }

  async deleteFile(path) {
    let sha = this.shas.get(path);
    if (!sha) {
      const res = await this._fetch(this._url(path) + `?ref=${encodeURIComponent(this.branch)}`);
      if (res.status === 404) return;
      if (!res.ok) throw await ghError(res);
      sha = (await res.json()).sha;
    }
    const res = await this._fetch(this._url(path), {
      method: 'DELETE', body: { message: `delete ${path}`, sha, branch: this.branch },
    });
    if (!res.ok && res.status !== 404) throw await ghError(res);
    this.shas.delete(path);
    this.blobUrls.delete(path);
  }
}
