// Inicio: plan, comida de hoy, peso real vs plan, próxima sesión.
import { db } from '../core/db.js';
import { $, $$, esc, flash, lineChart, n, nowIso, showError, today } from '../core/ui.js';
import { analyze } from '../logic/ai.js';
import { allFoods, buildSummary, compliance, dayTotals, mealsByDate, menuOptions, nextRoutineDay, planFor, progressSorted, workoutsSorted } from '../logic/analytics.js';
import { expectedWeight, OBJETIVOS } from '../logic/calc.js';
import { gymStreak, weeklyGoal } from '../logic/streak.js';
import { streakCard } from './streak.js';
import { bindMenuSection, menuSection, menuSectionState } from './menuCards.js';
import { activitySummary } from '../logic/activity.js';
import { planBalance } from '../logic/balance.js';
import { balanceCard } from './balance.js';

/** Calorías quemadas hoy y en la semana (gym + deportes). */
function activityCard(a) {
  return `<div class="card h-100"><div class="card-body">
    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
      <h5 class="mb-0"><i class="bi bi-fire"></i> Actividad física</h5>
      <a href="#/deportes" class="btn btn-sm btn-outline-light"><i class="bi bi-plus-lg"></i> Deporte</a>
    </div>
    <div class="row g-2 mb-2">
      <div class="col-6"><div class="stat-label">Quemadas hoy</div>
        <div class="stat-value text-warning">≈ ${n(a.hoy.kcal)} <small class="fs-6 text-secondary">kcal</small></div>
        <div class="small text-secondary">${a.hoy.min ? `${n(a.hoy.min)} min de actividad` : 'Sin actividad registrada'}</div></div>
      <div class="col-6"><div class="stat-label">Esta semana</div>
        <div class="stat-value">≈ ${n(a.semana.kcal)} <small class="fs-6 text-secondary">kcal</small></div>
        <div class="small text-secondary">${a.semana.sesiones} ${a.semana.sesiones === 1 ? 'actividad' : 'actividades'} · ${n(a.semana.min)} min</div></div>
    </div>
    ${a.hoy.items.length ? `<div class="border-top border-secondary border-opacity-25 pt-2">${a.hoy.items.map(i => `
      <div class="d-flex justify-content-between align-items-center small py-1 gap-2">
        <span class="min-w-0 text-truncate"><i class="bi ${i.icon} text-accent"></i> ${esc(i.nombre)}${i.intensidad ? ` · ${esc(i.intensidad)}` : ''}
          <span class="text-secondary">· ${i.estimado ? '≈ ' : ''}${n(i.min)} min</span></span>
        <strong class="text-nowrap">≈ ${n(i.kcal)} kcal</strong>
      </div>`).join('')}</div>` : ''}
    <p class="small text-secondary mt-2 mb-0">Estimación con METs y tu peso (${n(a.kg, 1)} kg). Gym sin duración registrada: se estima por series y descansos.</p>
  </div></div>`;
}

export function macroBars(totals, plan) {
  const r = plan.macros || {
    kcal_min: plan.kcal_objetivo * 0.90, kcal_ideal: plan.kcal_objetivo, kcal_max: plan.kcal_objetivo * 1.10,
    proteina_min: plan.proteina_g * 0.9, proteina_ideal: plan.proteina_g, proteina_max: plan.proteina_g * 1.3,
    carbos_min: 0, carbos_ideal: plan.carbos_g, carbos_max: plan.carbos_g * 1.4,
    grasa_min: 0, grasa_ideal: plan.grasa_g, grasa_max: plan.grasa_g * 1.4,
  };
  return [
    ['Calorías', totals.kcal, r.kcal_min, r.kcal_ideal, r.kcal_max, 'kcal'],
    ['Proteína', totals.proteina, r.proteina_min, r.proteina_ideal, r.proteina_max, 'g'],
    ['Carbohidratos', totals.carbos, r.carbos_min, r.carbos_ideal, r.carbos_max, 'g'],
    ['Grasa', totals.grasa, r.grasa_min, r.grasa_ideal, r.grasa_max, 'g'],
  ].map(([l, v, min, ideal, max, u]) => {
    const scaleMax = Math.max(max * 1.12, v * 1.08, ideal * 1.12);
    const currentPct = Math.max(0, Math.min((v / scaleMax) * 100, 100));
    const idealPct = Math.max(0, Math.min((ideal / scaleMax) * 100, 100));
    const minPct = Math.max(0, Math.min((min / scaleMax) * 100, 100));
    const maxPct = Math.max(0, Math.min((max / scaleMax) * 100, 100));
    const inRange = v >= min && v <= max;
    return `<div class="col-12 col-sm-6 mb-3">
      <div class="d-flex justify-content-between align-items-end mb-1 gap-2">
        <div><strong class="small">${l}</strong><div class="small text-secondary">Aceptable</div><strong class="small">${n(min)}–${n(max)} ${u}</strong></div>
        <div class="text-end"><div class="small text-secondary">Ideal</div><strong class="small text-accent">${n(ideal)} ${u}</strong></div>
      </div>
      <div class="position-relative macro-track">
        <div class="macro-progress ${inRange ? '' : 'out-range'}" style="width:${currentPct}%"></div>
        <div class="macro-range" style="left:${minPct}%; width:${maxPct - minPct}%"></div>
        <div class="macro-ideal" style="left:${idealPct}%"></div>
        <div class="macro-current ${inRange ? '' : 'out-range'}" style="left:${currentPct}%"><span>${n(v)} ${u}</span></div>
      </div>
      <div class="d-flex justify-content-between mt-1"><span class="small text-secondary">${n(min)}</span><span class="small text-secondary">${n(max)}</span></div>
    </div>`;
  }).join('');
}

let chartData = null;

export const dashboardView = {
  async render({ user }) {
    const p = user.profile, uid = user.id, hoy = today();
    const [plan, byDate, prog, routine, ws, analyses, foods, prefs] = await Promise.all([
      planFor(user, hoy), mealsByDate(uid), progressSorted(uid), db.getDoc(uid, 'routine'),
      workoutsSorted(uid), db.listItems(uid, 'analyses'), allFoods(uid), db.getDoc(uid, 'food_prefs'),
    ]);
    const totals = dayTotals(byDate[hoy] || []);
    const menuCtx = menuSectionState({ totals, plan, foods, prefs, options: menuOptions(foods), dayMeals: byDate[hoy] || [], isToday: true });
    const comp = compliance(totals, plan);
    const pesos = prog.filter(e => e.peso);
    chartData = { labels: pesos.map(e => e.fecha), peso: pesos.map(e => e.peso),
      esperado: pesos.map(e => Math.round(expectedWeight(p, e.fecha) * 10) / 10), menuCtx, uid, hoy };
    const total = p.peso_deseado_kg - p.peso_kg;
    const avance = total ? Math.round(Math.max(Math.min((plan.peso_usado - p.peso_kg) / total * 100, 100), 0)) : 0;
    const nextIdx = await nextRoutineDay(routine, uid);
    const last = ws.at(-1);
    const lastAn = analyses.sort((a, b) => a.fecha.localeCompare(b.fecha)).at(-1);
    const ajLabel = plan.ajuste_diario < 0 ? 'Déficit diario' : 'Superávit diario';
    const streak = gymStreak(ws, weeklyGoal(routine, p), hoy);
    const [act, balance] = await Promise.all([activitySummary(user, hoy), planBalance(user, plan, hoy).catch(e => { console.error('planBalance', e); return { error: e.message || String(e) }; })]);

    return `
    <div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
      <div>
        <h2 class="mb-0">Hola, ${esc(p.nombre.split(' ')[0])} 👋</h2>
        <span class="text-secondary small">${OBJETIVOS[p.objetivo]} · ${p.peso_kg} → ${p.peso_deseado_kg} kg · meta ${plan.fecha_objetivo}</span>
      </div>
      <button class="btn btn-accent" id="btn-analyze"><i class="bi bi-stars"></i> Analizar con IA</button>
    </div>
    ${plan.advertencias.map(a => `<div class="alert alert-warning py-2 small"><i class="bi bi-exclamation-triangle"></i> ${esc(a)}</div>`).join('')}

    <div class="row g-2 g-md-3 mb-3">
      ${[['TMB', plan.tmb, ''], ['Gasto diario', plan.tdee, ''], [ajLabel, Math.abs(plan.ajuste_diario), 'text-warning'],
        ['Calorías objetivo', plan.kcal_objetivo, 'text-accent']].map(([l, v, c]) => `
        <div class="col-6 col-lg-3"><div class="card h-100"><div class="card-body">
          <div class="stat-label">${l}</div><div class="stat-value ${c}">${n(v)} <small class="fs-6 text-secondary">kcal</small></div>
        </div></div></div>`).join('')}
    </div>

    <!-- Móvil: Hoy → Menús → Peso. Escritorio: Hoy | Peso, y debajo Menús. -->
    <div class="row g-3 mb-3">
      <div class="col-lg-6 order-1"><div class="card h-100"><div class="card-body">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="mb-0"><i class="bi bi-egg-fried"></i> Hoy</h5>
          ${totals.kcal > 0 ? `<span class="badge ${comp.cumple ? 'bg-success' : 'bg-secondary'}">${comp.cumple ? 'Cumple' : 'En curso'}</span>` : ''}
        </div>
        <div class="row">${macroBars(totals, plan)}</div>
        <p class="small text-secondary mb-2">${n(comp.kcal_restantes)} kcal restantes hoy.</p>
        <a href="#/nutricion" class="btn btn-sm btn-outline-light">Registrar comida</a>
      </div></div></div>

      <div class="col-lg-6 order-3 order-lg-2"><div class="card h-100"><div class="card-body">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <h5 class="mb-0"><i class="bi bi-graph-down"></i> Peso</h5>
          <a href="#/progreso/nuevo" class="btn btn-sm btn-outline-light">Actualizar</a>
        </div>
        <div class="d-flex flex-wrap gap-3 mb-2 small">
          <span>Actual: <strong>${plan.peso_usado} kg</strong></span>
          <span>Esperado hoy: <strong>${(Math.round(expectedWeight(p, hoy) * 10) / 10)} kg</strong></span>
          <span>Avance: <strong>${avance} %</strong></span>
        </div>
        <div class="progress mb-3" style="height:6px"><div class="progress-bar bg-accent" style="width:${avance}%"></div></div>
        <div class="chart-box"><canvas id="weightChart"></canvas></div>
      </div></div></div>

      ${menuCtx ? `<div class="col-12 order-2 order-lg-3"><div class="card"><div class="card-body">
        <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
          <div><h5 class="mb-1"><i class="bi bi-basket"></i> Menús sugeridos</h5>
            <div class="small text-secondary">Una comida a la vez, con su parte de lo que te falta hoy.
              <a href="#/gustos" class="text-accent text-nowrap"><i class="bi bi-heart"></i> Gustos y comidas</a></div></div>
          <span class="badge text-bg-secondary">${n(Math.max((plan.macros?.kcal_ideal || plan.kcal_objetivo) - totals.kcal, 0))} kcal restantes en el día</span>
        </div>
        ${menuSection(menuCtx)}
      </div></div></div>` : ''}
    </div>

    <div class="row g-3">
      <div class="col-lg-6">${streakCard(streak)}</div>

      <div class="col-lg-6"><div class="card h-100"><div class="card-body">
        <h5><i class="bi bi-trophy"></i> Próxima sesión</h5>
        ${routine?.dias?.length ? (() => {
          const d = routine.dias[nextIdx];
          return `<p class="mb-2"><strong>${esc(d.nombre)}</strong> · ${d.ejercicios.length} ejercicios</p>
            <ul class="small text-secondary mb-3">${d.ejercicios.slice(0, 5).map(e => `<li>${esc(e.nombre)} — ${e.series}×${e.reps_min}-${e.reps_max}</li>`).join('')}${d.ejercicios.length > 5 ? '<li>…</li>' : ''}</ul>
            <a href="#/entreno?dia=${nextIdx}" class="btn btn-sm btn-accent">Registrar entreno</a>`;
        })() : '<p class="text-secondary">Aún no tienes rutina.</p><a href="#/rutina" class="btn btn-sm btn-accent">Crear rutina</a>'}
        ${last ? `<p class="small text-secondary mt-3 mb-0">Última sesión: ${last.fecha} (${esc(last.dia_nombre)})</p>` : ''}
      </div></div></div>

      <div class="col-lg-6">${activityCard(act)}</div>

      <div class="col-lg-6"><div class="card h-100"><div class="card-body">
        <h5><i class="bi bi-pie-chart"></i> Tu plan</h5>
        <ul class="list-unstyled small mb-3">
          <li>Proteína <strong>${plan.proteina_g} g</strong> · Carbos <strong>${plan.carbos_g} g</strong> · Grasa <strong>${plan.grasa_g} g</strong></li>
          <li>Ritmo planeado: <strong>${plan.ritmo_kg_semana > 0 ? '+' : ''}${plan.ritmo_kg_semana.toFixed(2)} kg/semana</strong></li>
          <li>TMB con ${plan.metodo_tmb} · IMC ${plan.imc} · Edad ${plan.edad}</li>
          <li class="text-secondary">Fórmula: ((${p.peso_kg} − ${p.peso_deseado_kg}) × 7700 / ${p.semanas_objetivo} semanas) / 7 = ${Math.abs(plan.ajuste_diario)} kcal/día</li>
          <li>Calorías: mínimo <strong>${plan.macros?.kcal_min || Math.round(plan.kcal_objetivo * 0.9)}</strong> · ideal <strong>${plan.kcal_objetivo}</strong> · máximo <strong>${plan.macros?.kcal_max || Math.round(plan.kcal_objetivo * 1.1)}</strong> kcal</li>
          <li>Proteína: mínimo <strong>${plan.macros?.proteina_min || plan.proteina_g}</strong> · ideal <strong>${plan.proteina_g}</strong> · máximo <strong>${plan.macros?.proteina_max || plan.proteina_g}</strong> g</li>
          <li>Carbohidratos: mínimo <strong>${plan.macros?.carbos_min || 0}</strong> · ideal <strong>${plan.carbos_g}</strong> · máximo <strong>${plan.macros?.carbos_max || plan.carbos_g}</strong> g</li>
          <li>Grasa: mínimo <strong>${plan.macros?.grasa_min || 0}</strong> · ideal <strong>${plan.grasa_g}</strong> · máximo <strong>${plan.macros?.grasa_max || plan.grasa_g}</strong> g</li>
        </ul>
        ${lastAn ? `<p class="small mb-1">Último análisis IA: ${lastAn.fecha.slice(0, 10)}</p><a href="#/analisis" class="btn btn-sm btn-outline-light">Ver análisis</a>`
          : '<p class="small text-secondary mb-0">Aún no has corrido un análisis.</p>'}
      </div></div></div>

      ${balance ? `<div class="col-12">${balanceCard(balance)}</div>` : ''}
    </div>`;
  },

  mount(ctx) {
    lineChart('weightChart', chartData.labels, [
      { label: 'Peso real', data: chartData.peso },
      { label: 'Según plan', data: chartData.esperado, color: '#888', dash: true },
    ], 'kg');
    $('#btn-analyze').addEventListener('click', e => runAnalysis(e.currentTarget, ctx));

    // Menús sugeridos: elegir comida, editar alimentos/gramos y agregar el menú tal como quedó.
    const menuCtx = chartData.menuCtx;
    if (menuCtx) menuCtx.onAdd = async (menu, tipo) => {
      try {
        await db.addMany(chartData.uid, 'meals', menu.items.map(item => ({
          fecha: chartData.hoy,
          tipo_comida: tipo,
          nombre: item.nombre,
          gramos: item.gramos,
          food_id: item.id || null,
          kcal: item.kcal,
          proteina: item.proteina,
          carbos: item.carbos,
          grasa: item.grasa,
          creado: nowIso(),
        })));
        flash(`Menú agregado como ${tipo} de hoy.`);
        ctx.rerender();
      } catch (err) { showError(err); }
    };
    bindMenuSection(menuCtx);
  },
};

/** Ejecuta el análisis IA y lo guarda en analyses.json (usado también desde la vista de análisis). */
export async function runAnalysis(btn, { user, go, rerender }) {
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Analizando…';
  try {
    const datos = await buildSummary(user, today());
    const { proveedor, contenido } = await analyze(datos);
    await db.addItem(user.id, 'analyses', { fecha: nowIso(), proveedor, contenido, datos });
    flash('Análisis generado.');
    if (location.hash.startsWith('#/analisis')) rerender(); else go('/analisis');
  } catch (e) { showError(e); } finally { btn.disabled = false; btn.innerHTML = old; }
}
