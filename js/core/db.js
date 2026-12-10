// Capa de datos sobre Supabase: PostgreSQL con RLS y Storage para fotos.
import { SupabaseBackend } from './supabase-db.js';
import { supabase } from './supabase.js';

export const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);
const clone = value => structuredClone(value);

class Database {
  constructor() { this.backend = new SupabaseBackend(); this.cache = new Map(); }

  init() { this.cache.clear(); }
  refresh() { this.cache.clear(); }

  async test() { await this.backend.test(); }

  async getUser(uid) { return this.backend.getProfile(uid); }

  async findUserByUsername(username) {
    const normalized = username.trim().toLowerCase();
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('username', normalized)
      .maybeSingle();
    if (error) throw error;
    return data ? { id: data.id, username: data.username, created_at: data.created_at, profile: data.profile } : null;
  }

  async createUser(username, password, profile) {
    const user = await this.backend.signUp(username, password);
    await this.backend.createProfile(user.id, username.trim().toLowerCase(), profile);
    return this.getUser(user.id);
  }

  async signIn(username, password) {
    const authUser = await this.backend.signIn(username, password);
    let user = await this.getUser(authUser.id);

    // Recuperación para cuentas creadas antes de que estuvieran configurados los permisos.
    if (!user) {
      const normalized = username.trim().toLowerCase();
      await this.backend.createProfile(authUser.id, normalized, {});
      user = await this.getUser(authUser.id);
    }

    return user;
  }

  async updateUser(uid, fn) {
    const user = await this.getUser(uid);
    if (!user) throw new Error('Usuario no encontrado.');
    fn(user);
    await this.backend.updateProfile(uid, user.profile);
    return user;
  }

  async listItems(uid, name) {
    const key = `items:${uid}:${name}`;
    if (!this.cache.has(key)) this.cache.set(key, clone(await this.backend.listItems(uid, name)));
    return clone(this.cache.get(key));
  }

  async addItem(uid, name, item) {
    const it = { id: newId(), ...item };
    await this.backend.addItem(uid, name, it);
    this.cache.delete(`items:${uid}:${name}`);
    return it;
  }

  async updateItem(uid, name, id, data) {
    await this.backend.updateItem(uid, name, id, data);
    this.cache.delete(`items:${uid}:${name}`);
    return { id, ...data };
  }

  async deleteItem(uid, name, id) {
    const removed = await this.backend.deleteItem(uid, name, id);
    this.cache.delete(`items:${uid}:${name}`);
    return removed;
  }

  async addMany(uid, name, list) {
    const items = list.map(item => ({ id: newId(), ...item }));
    await this.backend.addMany(uid, name, items);
    this.cache.delete(`items:${uid}:${name}`);
    return items.length;
  }

  async getDoc(uid, name, def = null) {
    const key = `doc:${uid}:${name}`;
    if (!this.cache.has(key)) {
      const value = await this.backend.getDoc(uid, name);
      this.cache.set(key, clone(value ?? def));
    }
    return clone(this.cache.get(key));
  }

  async setDoc(uid, name, data) {
    await this.backend.setDoc(uid, name, data);
    this.cache.set(`doc:${uid}:${name}`, clone(data));
  }

  photoPath(uid, file) { return `${uid}/${file}`; }
  putPhoto(uid, file, b64, mime) { return this.backend.putFile(uid, file, b64, mime); }
  photoUrl(uid, file) { return this.backend.getFileUrl(uid, file); }
  deletePhoto(uid, file) { return this.backend.deleteFile(uid, file); }

  // ---------- administración ----------
  // El permiso real lo controla Supabase (tabla admins + RLS); esto solo decide qué mostrar.
  async isAdmin(uid) {
    const key = `admin:${uid}`;
    if (!this.adminCache) this.adminCache = new Map();
    if (!this.adminCache.has(key)) {
      const { data, error } = await supabase.rpc('is_admin');
      // Si aún no se ejecutó supabase/admin.sql la función no existe: se trata como no admin.
      this.adminCache.set(key, !error && data === true);
    }
    return this.adminCache.get(key);
  }

  async listUsers() {
    const { data, error } = await supabase.from('profiles').select('id,username,profile,created_at').order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map(d => ({ id: d.id, username: d.username, created_at: d.created_at, profile: d.profile || {} }));
  }

  async getSessionUser() { return this.backend.getSessionUser(); }
  async signOut() { this.adminCache?.clear(); this.cache.clear(); return this.backend.signOut(); }
}

export const db = new Database();
