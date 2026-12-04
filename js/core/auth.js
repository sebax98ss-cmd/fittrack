// Sesión administrada por Supabase Auth; no se almacena una contraseña propia.
import { db } from './db.js';
import { supabase } from './supabase.js';

export async function hashPassword(password) {
  return password;
}

export async function verifyPassword(password) {
  return typeof password === 'string';
}

export function login() {}

export async function logout() {
  await db.signOut();
}

export function sessionUid() {
  return null;
}

export async function currentUser() {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user?.id;
  if (!uid) return null;
  return db.getUser(uid);
}
