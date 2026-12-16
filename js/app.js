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
    window.scrollTo(0, 0);
    await view.mount?.(ctx);
  } catch (e) {
    if (ticket !== rendering) return;
    app.innerHTML = `<div class="card"><div class="card-body text-center py-5">
      <p class="text-danger mb-3">No se pudieron cargar los datos.</p><p class="small text-secondary">${String(e.message).replace(/</g, '&lt;')}</p>
      <a class="btn btn-outline-light" href="#/ajustes">Revisar conexión</a></div></div>`;
    showError(e);
  }
}

function initModalScrollLock() {
  if (window.matchMedia('(max-width: 991.98px)').matches !== true) return;
  let saved = null;

  const lock = () => {
    if (saved) return;
    saved = {
      y: window.scrollY,
      position: document.body.style.position,
      top: document.body.style.top,
      left: document.body.style.left,
      right: document.body.style.right,
      width: document.body.style.width,
      overflow: document.body.style.overflow,
    };
    document.body.style.position = 'fixed';
    document.body.style.top = `-${saved.y}px`;
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';
    document.body.style.overflow = 'hidden';
  };

  const unlock = () => {
    if (!saved) return;
    document.body.style.position = saved.position;
    document.body.style.top = saved.top;
    document.body.style.left = saved.left;
    document.body.style.right = saved.right;
    document.body.style.width = saved.width;
    document.body.style.overflow = saved.overflow;
    const y = saved.y;
    saved = null;
    window.scrollTo(0, y);
  };

  document.addEventListener('shown.bs.modal', lock);
  document.addEventListener('hidden.bs.modal', () => {
    setTimeout(() => {
      if (!document.querySelector('.modal.show')) unlock();
    }, 50);
  });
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
  render();
}

boot();
