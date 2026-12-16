// Cronómetro de entreno + temporizador de descanso entre series.
// El estado vive en localStorage (por usuario), así sobrevive a cambios de pantalla y recargas.
// Los tiempos se calculan con marcas de reloj (Date.now), no contando ticks: si el iPhone
// suspende la app, al volver el tiempo sigue siendo correcto.
const KEY = 'fittrack.workout';
const MAX_MIN = 600;

let uid = null;
let audio = null;
let wakeLock = null;
let dock = null;
let hideDoneAt = 0;

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const save = s => { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); };
const mine = () => { const s = load(); return s && s.uid === uid ? s : null; };

export const fmt = sec => {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};

// ---------- API ----------
export const setTimerUser = id => { uid = id || null; tick(); };
export const activeWorkout = () => mine();
export const elapsedSec = () => { const s = mine(); return s ? (Date.now() - s.start) / 1000 : 0; };
/** Minutos transcurridos (redondeo hacia arriba, mínimo 1, tope de validación 600). */
export const elapsedMin = () => Math.min(MAX_MIN, Math.max(1, Math.ceil(elapsedSec() / 60)));

/** Inicia el entreno. Llamar desde un toque del usuario (permite sonido y notificaciones en iOS). */
export function startWorkout(diaIndex) {
  if (!uid) return null;
  const cur = mine();
  if (cur) return cur;
  const s = { uid, start: Date.now(), dia: diaIndex ?? null, rest: null };
  save(s);
  unlockAudio();
  requestNotifications();
  keepAwake(true);
  tick();
  return s;
}

export function finishWorkout() {
  if (mine()) save(null);
  keepAwake(false);
  tick();
}

/** Empieza (o reinicia) el descanso tras terminar una serie. */
export function startRest(seconds, label) {
  if (!uid) return;
  unlockAudio();
  const s = mine() || startWorkout(null);
  if (!s) return;
  const total = Math.max(5, Math.round(+seconds || 90));
  s.rest = { end: Date.now() + total * 1000, total, label: label || '', notified: false };
  save(s);
  hideDoneAt = 0;
  tick();
}

const adjustRest = delta => {
  const s = mine();
  if (!s?.rest) return;
  s.rest.end = Math.max(Date.now(), s.rest.end + delta * 1000);
  s.rest.total = Math.max(5, s.rest.total + delta);
  if (s.rest.end > Date.now()) s.rest.notified = false;
  save(s);
  tick();
};
const clearRest = () => { const s = mine(); if (s) { s.rest = null; save(s); } tick(); };

// ---------- notificaciones, sonido, pantalla encendida ----------
export const notifySupport = () => {
  if (!('Notification' in window)) return 'unsupported'; // p. ej. Safari iOS fuera de la pantalla de inicio
  return Notification.permission; // 'default' | 'granted' | 'denied'
};

export { unlockAudio };

export async function requestNotifications() {
  try {
    if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  } catch { /* algunos navegadores solo aceptan la versión con callback */ }
}

async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { body, tag: 'fittrack-rest', renotify: true, icon: 'icon.svg', badge: 'icon.svg', vibrate: [300, 150, 300] };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) return await reg.showNotification(title, opts); // iOS exige notificaciones vía service worker
    new Notification(title, opts);
  } catch { /* sin notificación: queda el aviso en pantalla y el sonido */ }
}

function unlockAudio() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch { audio = null; }
}

function beep() {
  if (!audio) return;
  try {
    const t0 = audio.currentTime;
    [0, 0.25, 0.5].forEach((d, k) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine';
      o.frequency.value = k === 2 ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(0.4, t0 + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.18);
      o.connect(g).connect(audio.destination);
      o.start(t0 + d);
      o.stop(t0 + d + 0.2);
    });
  } catch { /* sin sonido */ }
}

async function keepAwake(on) {
  try {
    if (on && !wakeLock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}

// ---------- interfaz flotante ----------
function buildDock() {
  dock = document.createElement('div');
  dock.id = 'wt-dock';
  dock.className = 'wt-dock d-none';
  dock.setAttribute('aria-live', 'polite');
  document.body.appendChild(dock);
  dock.addEventListener('click', e => {
    const b = e.target.closest('[data-wt]');
    if (!b) return;
    const a = b.dataset.wt;
    if (a === 'minus') adjustRest(-15);
    if (a === 'plus') adjustRest(15);
    if (a === 'skip' || a === 'ok') clearRest();
  });
}

function tick() {
  if (!dock) return;
  const s = mine();
  const now = Date.now();

  // Elementos de la vista que muestran el tiempo total del entreno
  document.querySelectorAll('[data-wt-elapsed]').forEach(el => { el.textContent = s ? fmt((now - s.start) / 1000) : '0:00'; });

  const onLog = location.hash.startsWith('#/entreno');
  let html = '', mode = '';

  if (s?.rest) {
    const left = (s.rest.end - now) / 1000;
    if (left > 0) {
      mode = 'rest';
      const pct = Math.min(100, 100 * (1 - left / s.rest.total));
      html = `<div class="wt-rest">
        <div class="d-flex justify-content-between small"><span class="text-truncate">Descanso${s.rest.label ? ` · ${escapeHtml(s.rest.label)}` : ''}</span>
          <span class="text-secondary text-nowrap ms-2"><i class="bi bi-stopwatch"></i> ${fmt((now - s.start) / 1000)}</span></div>
        <div class="d-flex align-items-center gap-2">
          <div class="wt-rest-time">${fmt(left)}</div>
          <div class="btn-group btn-group-sm ms-auto">
            <button type="button" class="btn btn-outline-light" data-wt="minus">−15 s</button>
            <button type="button" class="btn btn-outline-light" data-wt="plus">+15 s</button>
            <button type="button" class="btn btn-accent" data-wt="skip">Saltar</button>
          </div>
        </div>
        <div class="wt-bar"><div style="width:${pct}%"></div></div>
      </div>`;
    } else {
      mode = 'done';
      if (!s.rest.notified) {
        s.rest.notified = true;
        save(s);
        hideDoneAt = now + 20000;
        // Solo avisa "a tiempo": si la app estuvo suspendida mucho rato, no tiene sentido sonar al volver.
        if (now - s.rest.end < 60000) {
          beep();
          navigator.vibrate?.([300, 150, 300]);
          notify('¡Descanso terminado! 💪', `Empieza la siguiente serie${s.rest.label ? ` de ${s.rest.label.split(' · ')[0]}` : ''}.`);
        }
      }
      if (!hideDoneAt) hideDoneAt = now + 20000;
      if (now > hideDoneAt) { s.rest = null; save(s); }
      else {
        const over = Math.round((now - s.rest.end) / 1000);
        html = `<div class="wt-rest wt-done">
          <div class="d-flex align-items-center gap-2">
            <i class="bi bi-bell-fill fs-4"></i>
            <div class="flex-grow-1 min-w-0"><div class="fw-semibold">¡A la siguiente serie!</div>
              <div class="small text-truncate">${s.rest.label ? escapeHtml(s.rest.label.split(' · ')[0]) + ' · ' : ''}descanso terminado${over > 5 ? ` hace ${fmt(over)}` : ''}</div></div>
            <button type="button" class="btn btn-sm btn-light" data-wt="ok">OK</button>
          </div>
        </div>`;
      }
    }
  }
  if (!html && s && !onLog) {
    mode = 'chip';
    html = `<a class="wt-chip" href="#/entreno"><i class="bi bi-stopwatch"></i> Entreno en curso · <strong>${fmt((now - s.start) / 1000)}</strong></a>`;
  }

  if (dock.dataset.html !== html) { dock.innerHTML = html; dock.dataset.html = html; }
  dock.classList.toggle('d-none', !html);
  dock.classList.toggle('wt-chip-mode', mode === 'chip');
  document.body.classList.toggle('wt-dock-rest', mode === 'rest' || mode === 'done');
}

const escapeHtml = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function initWorkoutTimer() {
  buildDock();
  setInterval(tick, 500);
  window.addEventListener('hashchange', tick);
  window.addEventListener('storage', tick); // otra pestaña
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { tick(); if (mine()) keepAwake(true); }
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}
