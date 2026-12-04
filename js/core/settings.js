// Configuración local del dispositivo (API key de IA y preferencias).
const KEY = 'fittrack.settings';

export const settings = {
  get() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  },
  set(patch) {
    const s = { ...this.get(), ...patch };
    localStorage.setItem(KEY, JSON.stringify(s));
    return s;
  },
  clear() { localStorage.removeItem(KEY); },
};

export function isConfigured() { return true; }
