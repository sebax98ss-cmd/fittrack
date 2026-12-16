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

  // ---------- retos ----------
  // Todo pasa por funciones de supabase/challenges.sql que validan quién puede hacer qué.
  async rpc(fn, args) {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw challengeError(error);
    return data;
  }

  async listChallenges() {
    const { data, error } = await supabase.from('challenges').select('*').order('created_at', { ascending: false });
    if (error) throw challengeError(error);
    return data || [];
  }

  async findChallengeUser(username) {
    const rows = await this.rpc('find_challenge_user', { uname: username });
    return rows?.[0] || null;
  }

  createChallenge({ username, periodo, meta, premio, inicio, mensaje }) {
    return this.rpc('create_challenge', { uname: username, p_periodo: periodo, p_meta: meta, p_premio: premio, p_inicio: inicio, p_mensaje: mensaje || null });
  }
  respondChallenge(id, aceptar) { this.invites = null; return this.rpc('respond_challenge', { cid: id, aceptar }); }
  cancelChallenge(id) { return this.rpc('cancel_challenge', { cid: id }); }
  markChallengePaid(id, deudor, pagado) { return this.rpc('mark_challenge_paid', { cid: id, deudor, pagado }); }
  async challengeProgress(id) { return (await this.rpc('challenge_progress', { cid: id })) || []; }

  /** Invitaciones recibidas sin responder (para el globito del menú). Caché de 60 s; 0 si falla. */
  async pendingInvites(uid) {
    if (this.invites && this.invites.uid === uid && Date.now() - this.invites.at < 60000) return this.invites.n;
    const { count, error } = await supabase.from('challenges').select('id', { count: 'exact', head: true })
      .eq('opponent_id', uid).eq('estado', 'pendiente');
    const n = error ? 0 : count || 0;
    this.invites = { uid, n, at: Date.now() };
    return n;
  }

  async getSessionUser() { return this.backend.getSessionUser(); }
  async signOut() { this.adminCache?.clear(); this.cache.clear(); this.invites = null; return this.backend.signOut(); }
}

/** Traduce errores de Supabase a mensajes claros (p. ej. si aún no se ejecutó challenges.sql). */
function challengeError(error) {
  const msg = error?.message || String(error);
  if (/mark_challenge_paid|_pagado/.test(msg) && /does not exist|not find|schema cache/i.test(msg)) {
    return new Error('Falta activar el registro de pagos: ejecuta supabase/challenges_pagos.sql en el SQL Editor de Supabase.');
  }
  if (/challenges|challenge_|find_challenge_user/.test(msg) && /does not exist|not find|schema cache/i.test(msg)) {
    return new Error('Los retos aún no están activados: ejecuta supabase/challenges.sql en el SQL Editor de Supabase.');
  }
  return new Error(msg);
}

export const db = new Database();
