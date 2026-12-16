// Router por hash (#/ruta?x=1) y arranque de la app. Funciona en GitHub Pages sin configurar nada.
import { currentUser, logout } from './core/auth.js';
import { initAutocomplete } from './core/autocomplete.js';
import { db } from './core/db.js';
import { isConfigured } from './core/settings.js';
import { $, $$, flash, renderFlashes, showError } from './core/ui.js';
import { loadFoods } from './logic/analytics.js';
import { loadLibrary } from './logic/routines.js';

import * as admin from './views/admin.js';
import * as analysis from './views/analysis.js';
import * as auth from './views/auth.js';
import * as connect from './views/connect.js';
import * as dashboard from './views/dashboard.js';
import * as nutrition from './views/nutrition.js';
import { nutritionHistoryView } from './views/nutritionHistory.js';
import { challengesView } from './views/challenges.js';
import * as profile from './views/profile.js';
import { initTechnique } from './views/technique.js';
import { initWorkoutTimer, setTimerUser } from './core/workoutTimer.js';
import * as progress from './views/progress.js';
import * as workouts from './views/workouts.js';

// ruta -> [vista, ¿requiere sesión?, sección del menú, ¿solo admin?]
const ROUTES = {
  '/conectar': [connect.connectView, false],
  '/login': [auth.loginView, false],
  '/registro': [auth.registerView, false],
  '/inicio': [dashboard.dashboardView, true, 'inicio'],
  '/nutricion': [nutrition.nutritionView, true, 'nutricion'],
  '/alimentos': [nutrition.foodsView, true, 'nutricion'],
  '/nutricion/historial': [nutritionHistoryView, true, 'nutricion'],
  '/retos': [challengesView, true, 'retos'],
  '/gustos': [nutrition.prefsView, true, 'nutricion'],
  '/rutina': [workouts.routineView, true, 'entreno'],
  '/rutina/editar': [workouts.editRoutineView, true, 'entreno'],
  '/entreno': [workouts.logView, true, 'entreno'],
  '/historial': [workouts.historyView, true, 'entreno'],
  '/deportes': [workouts.sportsView, true, 'entreno'],
  '/progresion': [workouts.progressionView, true, 'entreno'],
  '/progreso': [progress.progressView, true, 'progreso'],
  '/progreso/nuevo': [progress.newProgressView, true, 'progreso'],
  '/analisis': [analysis.analysisView, true, 'analisis'],
  '/perfil': [profile.profileView, true],
  '/ajustes': [profile.settingsView, true],
  '/admin': [admin.usersView, true, 'admin', true],
  '/admin/usuario': [admin.userDetailView, true, 'admin', true],
};

export const go = path => { location.hash = '#' + path; };

function parseHash() {
  const h = location.hash.slice(1) || '/inicio';
  const [path, qs] = h.split('?');
  return { path, params: Object.fromEntries(new URLSearchParams(qs || '')) };
}

/** Globito rojo en "Retos" con las invitaciones sin responder (no bloquea el render). */
let badgeUid = null;
function updateInvitesBadge(uid) {
  badgeUid = uid;
  db.pendingInvites(uid).then(nInv => {
    $$('[data-retos-badge]').forEach(b => {
      b.classList.toggle('d-none', !nInv);
      b.textContent = nInv > 9 ? '9+' : nInv || '';
      b.setAttribute('aria-label', nInv ? `${nInv} ${nInv === 1 ? 'reto pendiente' : 'retos pendientes'} por aceptar` : '');
    });
  }).catch(() => {});
}
// Revisa nuevas invitaciones cada minuto y al volver a la app (la consulta se cachea 60 s).
setInterval(() => { if (badgeUid && document.visibilityState === 'visible') updateInvitesBadge(badgeUid); }, 60000);
document.addEventListener('visibilitychange', () => {
  if (badgeUid && document.visibilityState === 'visible') { db.invites = null; updateInvitesBadge(badgeUid); }
});

let rendering = 0;
async function render() {
  const ticket = ++rendering; // si el usuario navega rápido, solo se pinta la última ruta
  const { path, params } = parseHash();
  const app = $('#app');

  if (!isConfigured() && path !== '/conectar') return go('/conectar');
  const route = ROUTES[path];
  if (!route) return go('/inicio');
  const [view, needsAuth, section, adminOnly] = route;

  try {
    const user = isConfigured() ? await currentUser() : null;
    if (needsAuth && !user) return go('/login');
    if (!needsAuth && user && (path === '/login' || path === '/registro')) return go('/inicio');

    // Las cuentas recuperadas pueden existir antes de tener el perfil completo.
    if (user && path !== '/perfil' && path !== '/ajustes' && (!user.profile || !user.profile.nombre)) {
      return go('/perfil');
    }

    setTimerUser(user?.id);
    if (user) user.isAdmin = await db.isAdmin(user.id);
    if (adminOnly && !user?.isAdmin) { flash('No tienes acceso al módulo de administración.', 'danger'); return go('/inicio'); }

    // Navegación visible solo con sesión
    $('#topnav').classList.toggle('d-none', !user);
    $('#bottomnav').classList.toggle('d-none', !user);
    document.body.classList.toggle('with-bottom-nav', !!user);
    if (user) $('#nav-name').textContent = ' ' + (user.profile?.nombre || user.username || 'Usuario').split(' ')[0];
    $$('[data-admin-link]').forEach(a => a.classList.toggle('d-none', !user?.isAdmin));
    $$('[data-sec]').forEach(a => a.classList.toggle('active', a.dataset.sec === section));
    if (user) updateInvitesBadge(user.id); else badgeUid = null;

    const ctx = { user, params, go, rerender: render };
    const html = await view.render(ctx);
    if (ticket !== rendering) return;
    app.innerHTML = html;
    renderFlashes();
    resetScroll();
    await view.mount?.(ctx);
  } catch (e) {
    if (ticket !== rendering) return;
    app.innerHTML = `<div class="card"><div class="card-body text-center py-5">
      <p class="text-danger mb-3">No se pudieron cargar los datos.</p><p class="small text-secondary">${String(e.message).replace(/</g, '&lt;')}</p>
      <a class="btn btn-outline-light" href="#/ajustes">Revisar conexión</a></div></div>`;
    showError(e);
  }
}

// ---------- scroll (app shell) ----------
// El contenido se desplaza dentro de #scroller; la página (window) debe quedarse siempre en 0.
const scroller = () => document.getElementById('scroller');
function resetScroll() {
  const s = scroller();
  if (s) s.scrollTop = 0;
  if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
}

/** iOS a veces deja la página corrida al cerrar el teclado: se devuelve a 0 cuando ya no hay campo activo. */
function initIosViewportFix() {
  const isField = el => el && (el.matches?.('input, textarea, select, [contenteditable="true"]'));
  const fix = () => { if ((window.scrollY || window.scrollX) && !isField(document.activeElement)) window.scrollTo(0, 0); };
  document.addEventListener('focusout', () => setTimeout(fix, 120));
  const vv = window.visualViewport;
  // Teclado cerrado = el viewport visual vuelve a ocupar casi toda la pantalla.
  vv?.addEventListener('resize', () => { if (vv.height > window.innerHeight - 80) setTimeout(fix, 60); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fix(); });
  window.addEventListener('orientationchange', () => setTimeout(fix, 300));
}

function initModalScrollLock() {
  // Ya no se fija el body con position:fixed (descuadraba iOS): la página no se desplaza nunca y
  // Bootstrap ya bloquea el fondo. Solo se oculta el panel del cronómetro mientras hay un modal abierto.
  document.addEventListener('shown.bs.modal', () => {
    const dock = $('#wt-dock');
    if (dock) dock.style.visibility = 'hidden';
  });
  document.addEventListener('hidden.bs.modal', () => {
    setTimeout(() => {
      if (!document.querySelector('.modal.show')) {
        const dock = $('#wt-dock');
        if (dock) dock.style.visibility = '';
      }
    }, 50);
  });
}

async function boot() {
  if (isConfigured()) db.init();
  initAutocomplete();
  initTechnique();
  initWorkoutTimer();
  await Promise.all([loadLibrary(), loadFoods()]);

  $('#btn-logout').addEventListener('click', () => { logout(); flash('Sesión cerrada.', 'info'); go('/login'); });
  $('#btn-sync').addEventListener('click', () => { db.refresh(); flash('Datos sincronizados.', 'info'); render(); });
  window.addEventListener('hashchange', render);
  initModalScrollLock();
  initIosViewportFix();
  render();
}

boot();
