import { supabase } from './supabase.js';

export const toSyntheticEmail = username => `${username.trim().toLowerCase().replace(/[^a-z0-9_.-]/gi, '')}@fittrack.local`;

export class SupabaseBackend {
  async test() { const { error } = await supabase.from('profiles').select('id').limit(1); if (error) throw error; }

  async getSessionUser() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    return data.session?.user || null;
  }

  async signIn(username, password) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: toSyntheticEmail(username), password,
    });
    if (error) throw new Error('Usuario o contraseña incorrectos.');
    return data.user;
  }

  async signUp(username, password) {
    const { data, error } = await supabase.auth.signUp({
      email: toSyntheticEmail(username), password,
      options: { data: { username: username.trim().toLowerCase() } },
    });
    if (error) throw error;
    if (!data.user) throw new Error('No se pudo crear la cuenta.');
    if (!data.session) throw new Error('Confirma el correo y luego inicia sesión.');
    return data.user;
  }

  async signOut() { const { error } = await supabase.auth.signOut(); if (error) throw error; }

  async getProfile(uid) {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    if (error) throw error;
    return data ? { id: data.id, username: data.username, created_at: data.created_at, profile: data.profile } : null;
  }

  async createProfile(uid, username, profile) {
    const { error } = await supabase.from('profiles').insert({ id: uid, username, profile });
    if (error) throw error;
  }

  async updateProfile(uid, profile) {
    const { error } = await supabase.from('profiles').update({ profile }).eq('id', uid);
    if (error) throw error;
  }

  async listItems(uid, kind) {
    const { data, error } = await supabase.from('fittrack_items').select('id,data').eq('user_id', uid).eq('kind', kind).order('created_at');
    if (error) throw error;
    return (data || []).map(row => ({ id: row.id, ...row.data }));
  }

  async addItem(uid, kind, item) {
    const { error } = await supabase.from('fittrack_items').insert({ user_id: uid, kind, id: item.id, data: item });
    if (error) throw error;
  }

  async addMany(uid, kind, items) {
    const rows = items.map(item => ({ user_id: uid, kind, id: item.id, data: item }));
    const { error } = await supabase.from('fittrack_items').insert(rows);
    if (error) throw error;
  }

  async deleteItem(uid, kind, id) {
    const { data, error } = await supabase.from('fittrack_items').delete().eq('user_id', uid).eq('kind', kind).eq('id', id).select('data').maybeSingle();
    if (error) throw error;
    return data ? data.data : null;
  }

  async getDoc(uid, name) {
    const { data, error } = await supabase.from('fittrack_docs').select('data').eq('user_id', uid).eq('name', name).maybeSingle();
    if (error) throw error;
    return data?.data ?? null;
  }

  async setDoc(uid, name, data) {
    const { error } = await supabase.from('fittrack_docs').upsert({ user_id: uid, name, data, updated_at: new Date().toISOString() });
    if (error) throw error;
  }

  async putFile(uid, file, b64, mime) {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const { error } = await supabase.storage.from('progress-photos').upload(`${uid}/${file}`, new Blob([bytes], { type: mime }), {
      contentType: mime, upsert: true,
    });
    if (error) throw error;
  }

  async getFileUrl(uid, file) {
    const path = `${uid}/${file}`;
    const { data, error } = await supabase.storage.from('progress-photos').createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  }

  async deleteFile(uid, file) {
    const { error } = await supabase.storage.from('progress-photos').remove([`${uid}/${file}`]);
    if (error) throw error;
  }

  async updateItem(uid, kind, id, data) {
    const { error } = await supabase.from('fittrack_items').update({ data }).eq('user_id', uid).eq('kind', kind).eq('id', id);
    if (error) throw error;
  }
}
