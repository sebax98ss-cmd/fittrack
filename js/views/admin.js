// Módulo de administración (solo lectura): lista de usuarios y detalle de cada uno.
// El acceso lo protege Supabase con RLS (supabase/admin.sql); el router además oculta las rutas a quien no es admin.
import { normalize } from '../core/autocomplete.js';
import { db } from '../core/db.js';
import { $, $$, esc, n, today } from '../core/ui.js';
import { ACTIVIDAD, calcAge, EXPERIENCIA, GRUPOS, LESIONES, OBJETIVOS, SEXOS } from '../logic/calc.js';
import { allFoods, dayTotals, mealsByDate, planFor, PREF_CATEGORIES, progressSorted, workoutsSorted } from '../logic/analytics.js';
import { activitiesSorted, INTENSIDADES, SPORTS } from '../logic/activity.js';

const fmtDate = iso => (iso ? String(iso).slice(0, 10) : '—');
const label = (map, k) => (map && k in map ? (Array.isArray(map[k]) ? map[k][1] : map[k]) : k || '—');
const header = (title, back) => `<div class="d-flex flex-wrap align-items-center gap-2 mb-3">
  ${back ? `<a href="${back}" class="btn btn-sm btn-outline-secondary"><i class="bi bi-arrow-left"></i></a>` : ''}
  <h4 class="mb-0"><i class="bi bi-shield-lock text-warning"></i> ${title}</h4>
  <span class="badge bg-warning text-dark ms-auto">Solo lectura</span></div>`;

// ---------- lista de usuarios ----------
export const usersView = {
  async render() {
    const users = await db.listUsers();
    const hoy = today();
    const rows = users.map(u => {
      const p = u.profile || {};
      return { u, p, edad: calcAge(p.fecha_nacimiento, hoy) };
    });
    const count = k => rows.filter(r => r.p.objetivo === k).length;

    return `${header('Administración · Usuarios')}
    <div class="row g-2 g-md-3 mb-3">
      <div class="col-6 col-lg-3"><div class="card h-100"><div class="card-body">
        <div class="stat-label">Usuarios</div><div class="stat-value">${users.length}</div></div></div></div>
      <div class="col-6 col-lg-3"><div class="card h-100"><div class="card-body">
        <div class="stat-label">Perfil incompleto</div><div class="stat-value">${rows.filter(r => !r.p.nombre).length}</div></div></div></div>
      <div class="col-6 col-lg-3"><div class="card h-100"><div class="card-body">
        <div class="stat-label">Pérdida de grasa</div><div class="stat-value">${count('perdida_grasa')}</div></div></div></div>
      <div class="col-6 col-lg-3"><div class="card h-100"><div class="card-body">
        <div class="stat-label">Aumento de músculo</div><div class="stat-value">${count('aumento_musculo')}</div></div></div></div>
    </div>

    <div class="card"><div class="card-body">
      <input type="search" class="form-control mb-3" id="admin-search" placeholder="Buscar por nombre o usuario…" autocomplete="off">
      ${users.length === 1 ? `<div class="alert alert-info small py-2">Solo ves tu propio usuario. Si hay más cuentas, revisa que ejecutaste <code>supabase/admin.sql</code> en Supabase.</div>` : ''}
      <div class="table-responsive"><table class="table table-hover align-middle mb-0 admin-table">
        <thead><tr><th>Nombre</th><th>Usuario</th><th>Nacimiento</th><th class="text-end">Edad</th><th>Sexo</th><th>Objetivo</th><th>Registro</th><th></th></tr></thead>
        <tbody>${rows.map(({ u, p, edad }) => `
          <tr data-user-row data-search="${esc(`${p.nombre || ''} ${u.username}`.toLowerCase())}" data-href="#/admin/usuario?id=${encodeURIComponent(u.id)}" role="button">
            <td class="fw-semibold">${p.nombre ? esc(p.nombre) : '<span class="text-secondary fst-italic">Sin completar</span>'}</td>
            <td>@${esc(u.username)}</td>
            <td>${esc(p.fecha_nacimiento || '—')}</td>
            <td class="text-end">${edad ?? '—'}</td>
            <td>${esc(label(SEXOS, p.sexo))}</td>
            <td>${p.objetivo ? `<span class="badge ${p.objetivo === 'perdida_grasa' ? 'bg-accent' : 'bg-info text-dark'}">${esc(label(OBJETIVOS, p.objetivo))}</span>` : '—'}</td>
            <td class="small text-secondary">${fmtDate(u.created_at)}</td>
            <td class="text-end"><a class="btn btn-sm btn-outline-light" href="#/admin/usuario?id=${encodeURIComponent(u.id)}">Ver</a></td>
          </tr>`).join('')}</tbody>
      </table></div>
      <p class="small text-secondary mt-2 mb-0 d-none" id="admin-empty">Ningún usuario coincide con la búsqueda.</p>
    </div></div>`;
  },

  mount() {
    const input = $('#admin-search');
    input?.addEventListener('input', () => {
      const q = normalize(input.value);
      let visible = 0;
      $$('[data-user-row]').forEach(tr => {
        const show = !q || normalize(tr.dataset.search).includes(q);
        tr.classList.toggle('d-none', !show);
        visible += show;
      });
      $('#admin-empty').classList.toggle('d-none', visible > 0);
    });
    $$('[data-user-row]').forEach(tr => tr.addEventListener('click', e => {
      if (!e.target.closest('a')) location.hash = tr.dataset.href;
    }));
  },
};

// ---------- detalle de un usuario ----------
const item = (k, v) => `<div class="col-6 col-md-4 col-lg-3"><div class="stat-label">${k}</div><div>${v ?? '—'}</div></div>`;

function profileTab(u, p, plan, hoy) {
  const lista = (arr, map) => (arr?.length ? arr.map(x => esc(label(map, x))).join(', ') : 'Ninguna');
  return `<div class="row g-3 mb-3">
      ${item('Nombre', esc(p.nombre || '—'))}
      ${item('Usuario', '@' + esc(u.username))}
      ${item('Fecha de nacimiento', esc(p.fecha_nacimiento || '—'))}
      ${item('Edad', calcAge(p.fecha_nacimiento, hoy) ?? '—')}
      ${item('Sexo', esc(label(SEXOS, p.sexo)))}
      ${item('Estatura', p.estatura_cm ? `${n(p.estatura_cm)} cm` : '—')}
      ${item('Peso inicial', p.peso_kg ? `${n(p.peso_kg, 1)} kg` : '—')}
      ${item('Peso deseado', p.peso_deseado_kg ? `${n(p.peso_deseado_kg, 1)} kg` : '—')}
      ${item('Objetivo', esc(label(OBJETIVOS, p.objetivo)))}
      ${item('Semanas del plan', p.semanas_objetivo ?? '—')}
      ${item('Inicio del plan', esc(p.fecha_inicio || '—'))}
      ${item('Actividad', esc(label(ACTIVIDAD, p.nivel_actividad)))}
      ${item('Experiencia', esc(label(EXPERIENCIA, p.experiencia)))}
      ${item('Días de entreno', p.dias_entrenamiento ?? '—')}
      ${item('Deporte', p.practica_deporte ? `${esc(p.deporte)} (${p.deporte_dias} días)` : 'No')}
      ${item('Unidad de peso', esc(p.unidad_peso || 'kg'))}
      ${item('Registrado', fmtDate(u.created_at))}
    </div>
    <div class="row g-3 mb-3">
      <div class="col-md-6"><div class="stat-label">Lesiones</div><div>${lista(p.lesiones, LESIONES)}${p.lesiones_detalle ? `<div class="small text-secondary">${esc(p.lesiones_detalle)}</div>` : ''}</div></div>
      <div class="col-md-6"><div class="stat-label">Grupos prioritarios</div><div>${lista(p.grupos_prioritarios, GRUPOS)}</div></div>
    </div>
    ${plan ? `<h6 class="mt-4">Plan calculado</h6>
    <div class="row g-3">
      ${item('Peso usado', `${n(plan.peso_usado, 1)} kg`)}
      ${item('TMB', `${n(plan.tmb)} kcal (${esc(plan.metodo_tmb)})`)}
      ${item('Gasto total (TDEE)', `${n(plan.tdee)} kcal`)}
      ${item('Ajuste diario', `${plan.ajuste_diario > 0 ? '+' : ''}${n(plan.ajuste_diario)} kcal`)}
      ${item('Calorías objetivo', `<strong>${n(plan.kcal_objetivo)} kcal</strong>`)}
      ${item('Proteína', `${n(plan.proteina_g)} g`)}
      ${item('Carbohidratos', `${n(plan.carbos_g)} g`)}
      ${item('Grasa', `${n(plan.grasa_g)} g`)}
      ${item('IMC', n(plan.imc, 1))}
      ${item('Ritmo', `${plan.ritmo_kg_semana > 0 ? '+' : ''}${n(plan.ritmo_kg_semana, 2)} kg/sem`)}
      ${item('Fecha objetivo', esc(plan.fecha_objetivo || '—'))}
    </div>` : '<p class="small text-secondary">No se pudo calcular el plan: el perfil está incompleto.</p>'}`;
}

function routineTab(routine) {
  if (!routine?.dias?.length) return '<p class="text-secondary mb-0">Este usuario no tiene rutina configurada.</p>';
  return `${routine.nombre ? `<p class="fw-semibold">${esc(routine.nombre)}</p>` : ''}
    <div class="row g-3">${routine.dias.map((d, i) => `<div class="col-md-6 col-xl-4"><div class="border rounded p-2 h-100">
      <div class="fw-semibold mb-1">Día ${i + 1} · ${esc(d.nombre)}</div>
      <ul class="small mb-0 ps-3">${(d.ejercicios || []).map(e => `<li>${esc(e.nombre)} <span class="text-secondary">— ${e.series}×${e.reps_min}${e.reps_max && e.reps_max !== e.reps_min ? '-' + e.reps_max : ''}${e.descanso_s ? ` · ${e.descanso_s}s` : ''}</span></li>`).join('')}</ul>
    </div></div>`).join('')}</div>`;
}

function foodsTab(prefs, foods, custom) {
  const byId = Object.fromEntries(foods.map(f => [f.id, f.nombre]));
  const prefsHtml = !prefs ? '<p class="text-secondary">No ha configurado sus gustos (se usan todos los alimentos).</p>'
    : `${prefs.comidas?.length ? `<p class="mb-2"><span class="stat-label d-block">Comidas del día</span>${prefs.comidas.map(c => `<span class="badge bg-secondary me-1">${esc(c)}</span>`).join('')}</p>` : ''}
      ${PREF_CATEGORIES.map(c => {
        const ids = prefs[c.key];
        const txt = !Array.isArray(ids) ? 'Sin configurar'
          : !ids.length ? (c.key === 'frutas' ? 'No incluye frutas' : 'Todos')
          : ids.map(id => esc(byId[id] || id)).join(', ');
        return `<p class="mb-2"><span class="stat-label d-block"><i class="bi ${c.icon}"></i> ${c.label}</span><span class="small">${txt}</span></p>`;
      }).join('')}
      ${prefs.actualizado ? `<p class="small text-secondary">Actualizado: ${fmtDate(prefs.actualizado)}</p>` : ''}`;

  return `<h6>Gustos de alimentos</h6>${prefsHtml}
    <h6 class="mt-4">Alimentos personalizados (${custom.length})</h6>
    ${custom.length ? `<div class="table-responsive"><table class="table table-sm mb-0">
      <thead><tr><th>Alimento</th><th class="text-end">kcal</th><th class="text-end">Prot.</th><th class="text-end">Carbos</th><th class="text-end">Grasa</th><th>Porción</th></tr></thead>
      <tbody>${custom.map(f => `<tr><td>${esc(f.nombre)}</td><td class="text-end">${n(f.kcal)}</td><td class="text-end">${n(f.proteina, 1)}</td>
        <td class="text-end">${n(f.carbos, 1)}</td><td class="text-end">${n(f.grasa, 1)}</td><td class="small">${n(f.porcion_g)} g ${esc(f.porcion_desc || '')}</td></tr>`).join('')}</tbody>
    </table><div class="small text-secondary">Valores por 100 g.</div></div>` : '<p class="text-secondary mb-0">No ha creado alimentos.</p>'}`;
}

function mealsTab(byDate, plan) {
  const fechas = Object.keys(byDate).sort().reverse().slice(0, 14);
  if (!fechas.length) return '<p class="text-secondary mb-0">No ha registrado comidas.</p>';
  return `<p class="small text-secondary">Últimos ${fechas.length} días con registros${plan ? ` · objetivo ${n(plan.kcal_objetivo)} kcal` : ''}.</p>
    <div class="accordion" id="admin-meals">${fechas.map((f, i) => {
      const meals = byDate[f], t = dayTotals(meals);
      return `<div class="accordion-item"><h2 class="accordion-header">
        <button class="accordion-button collapsed py-2" type="button" data-bs-toggle="collapse" data-bs-target="#am${i}">
          <span class="me-auto">${f}</span>
          <span class="small me-3">${n(t.kcal)} kcal · P ${n(t.proteina)} · C ${n(t.carbos)} · G ${n(t.grasa)}</span></button></h2>
        <div id="am${i}" class="accordion-collapse collapse" data-bs-parent="#admin-meals"><div class="accordion-body p-2">
          <table class="table table-sm mb-0"><tbody>${meals.map(m => `<tr><td class="small text-secondary">${esc(m.tipo_comida || '')}</td>
            <td>${esc(m.nombre || m.alimento || '')}${m.gramos ? ` <span class="small text-secondary">${n(m.gramos)} g</span>` : ''}</td>
            <td class="text-end small">${n(m.kcal)} kcal</td></tr>`).join('')}</tbody></table>
        </div></div></div>`;
    }).join('')}</div>`;
}

function trainingTab(ws, acts) {
  const sport = id => SPORTS[id]?.nombre || id;
  const intens = k => INTENSIDADES.find(x => x.key === k)?.label || k;
  return `<h6>Entrenamientos (${ws.length})</h6>
    ${ws.length ? `<div class="table-responsive"><table class="table table-sm mb-3">
      <thead><tr><th>Fecha</th><th>Día</th><th class="text-end">Ejercicios</th><th class="text-end">Series</th><th class="text-end">Duración</th></tr></thead>
      <tbody>${ws.slice(-15).reverse().map(w => `<tr><td>${esc(w.fecha)}</td><td>${esc(w.dia_nombre || '')}</td>
        <td class="text-end">${(w.ejercicios || []).length}${w.omitidos?.length ? ` <span class="text-warning small" title="${esc(w.omitidos.map(o => o.nombre).join(', '))}">(${w.omitidos.length} sin hacer)</span>` : ''}</td>
        <td class="text-end">${(w.ejercicios || []).reduce((a, e) => a + (e.series?.length || 0), 0)}</td>
        <td class="text-end">${w.duracion_min ? `${w.duracion_min} min` : '—'}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="text-secondary">Sin entrenamientos registrados.</p>'}
    <h6>Deportes (${acts.length})</h6>
    ${acts.length ? `<div class="table-responsive"><table class="table table-sm mb-0">
      <thead><tr><th>Fecha</th><th>Deporte</th><th>Intensidad</th><th class="text-end">Minutos</th></tr></thead>
      <tbody>${acts.slice(-15).reverse().map(a => `<tr><td>${esc(a.fecha)}</td><td>${esc(sport(a.deporte))}</td>
        <td>${esc(intens(a.intensidad))}</td><td class="text-end">${n(a.minutos)}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="text-secondary mb-0">Sin deportes registrados.</p>'}`;
}

function progressTab(prog) {
  if (!prog.length) return '<p class="text-secondary mb-0">Sin registros de progreso.</p>';
  return `<div class="table-responsive"><table class="table table-sm mb-0">
    <thead><tr><th>Fecha</th><th class="text-end">Peso</th><th class="text-end">% grasa</th><th class="text-end">Músculo</th><th class="text-end">Fotos</th><th>Notas</th></tr></thead>
    <tbody>${prog.slice().reverse().map(e => `<tr><td>${esc(e.fecha)}</td>
      <td class="text-end">${e.peso ? `${n(e.peso, 1)} kg` : '—'}</td>
      <td class="text-end">${e.bio?.grasa_pct != null ? `${n(e.bio.grasa_pct, 1)} %` : '—'}</td>
      <td class="text-end">${e.bio?.masa_muscular_kg != null ? `${n(e.bio.masa_muscular_kg, 1)} kg` : '—'}</td>
      <td class="text-end">${(e.fotos || []).length || '—'}</td>
      <td class="small text-secondary">${esc(e.notas || '')}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

export const userDetailView = {
  async render({ params }) {
    const uid = params.id;
    const u = uid ? await db.getUser(uid) : null;
    if (!u) return `${header('Usuario', '#/admin')}<div class="alert alert-warning">No se encontró el usuario o no tienes permiso para verlo.</div>`;
    const p = u.profile || {}, hoy = today();

    const [plan, routine, prefs, foods, custom, byDate, ws, acts, prog] = await Promise.all([
      p.nombre ? planFor(u, hoy).catch(() => null) : null,
      db.getDoc(uid, 'routine'), db.getDoc(uid, 'food_prefs'), allFoods(uid), db.listItems(uid, 'foods_custom'),
      mealsByDate(uid), workoutsSorted(uid), activitiesSorted(uid), progressSorted(uid),
    ]);
    const nMeals = Object.values(byDate).reduce((a, l) => a + l.length, 0);
    const lastActivity = [...Object.keys(byDate), ...ws.map(w => w.fecha), ...acts.map(a => a.fecha), ...prog.map(e => e.fecha)].sort().pop();

    const tabs = [
      ['perfil', 'Perfil y plan', 'bi-person', profileTab(u, p, plan, hoy)],
      ['rutina', 'Rutina', 'bi-trophy', routineTab(routine)],
      ['alimentos', 'Alimentos', 'bi-basket', foodsTab(prefs, foods, custom)],
      ['comidas', `Comidas (${nMeals})`, 'bi-egg-fried', mealsTab(byDate, plan)],
      ['entreno', 'Entreno y deportes', 'bi-activity', trainingTab(ws, acts)],
      ['progreso', `Progreso (${prog.length})`, 'bi-graph-up-arrow', progressTab(prog)],
    ];

    return `${header(esc(p.nombre || '@' + u.username), '#/admin')}
    <p class="text-secondary small mb-3">@${esc(u.username)} · ${esc(label(OBJETIVOS, p.objetivo))} · última actividad: ${lastActivity || 'ninguna'}</p>
    <div class="row g-2 g-md-3 mb-3">
      <div class="col-6 col-lg-3"><div class="card h-100"><div class="card-body"><div class="stat-label">Comidas registradas</div><div class="stat-value">${nMeals}</div><div class="small text-secondary">${Object.keys(byDate).length} días</div></div></div></div>
      <div class="col-6 col-lg-3"><div class="card h-100"><div class="card-body"><div class="stat-label">Entrenamientos</div><div class="stat-value">${ws.length}</div></div></div></div>
      <div class="col-6 col-lg-3"><div class="card h-100"><div class="card-body"><div class="stat-label">Deportes</div><div class="stat-value">${acts.length}</div></div></div></div>
      <div class="col-6 col-lg-3"><div class="card h-100"><div class="card-body"><div class="stat-label">Peso más reciente</div><div class="stat-value">${prog.filter(e => e.peso).pop()?.peso ? n(prog.filter(e => e.peso).pop().peso, 1) + ' kg' : '—'}</div></div></div></div>
    </div>
    <div class="card"><div class="card-body">
      <ul class="nav nav-pills flex-nowrap overflow-auto mb-3 admin-tabs" role="tablist">${tabs.map(([id, t, icon], i) => `
        <li class="nav-item"><button class="nav-link text-nowrap ${i ? '' : 'active'}" data-bs-toggle="pill" data-bs-target="#at-${id}" type="button" role="tab"><i class="bi ${icon}"></i> ${t}</button></li>`).join('')}
      </ul>
      <div class="tab-content">${tabs.map(([id, , , html], i) => `<div class="tab-pane fade ${i ? '' : 'show active'}" id="at-${id}" role="tabpanel">${html}</div>`).join('')}</div>
    </div></div>`;
  },
};
