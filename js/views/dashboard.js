// Inicio: plan, comida de hoy, peso real vs plan, próxima sesión.
import { db } from '../core/db.js';
import { $, esc, flash, lineChart, n, nowIso, showError, today } from '../core/ui.js';
import { analyze } from '../logic/ai.js';
import { buildSummary, compliance, dayTotals, mealsByDate, nextRoutineDay, planFor, progressSorted, workoutsSorted } from '../logic/analytics.js';
import { expectedWeight, OBJETIVOS } from '../logic/calc.js';
import { gymStreak, weeklyGoal } from '../logic/streak.js';
import { streakCard } from './streak.js';

export function macroBars(totals, plan) {
  return [['Calorías', totals.kcal, plan.kcal_objetivo, 'kcal'], ['Proteína', totals.proteina, plan.proteina_g, 'g'],
    ['Carbohidratos', totals.carbos, plan.carbos_g, 'g'], ['Grasa', totals.grasa, plan.grasa_g, 'g']]
    .map(([l, v, m, u]) => {
      const pct = m ? v / m * 100 : 0;
      return `<div class="col-12 col-sm-6 mb-2">
        <div class="d-flex justify-content-between small gap-2"><span>${l}</span><span class="text-nowrap">${n(v)} / ${n(m)} ${u}</span></div>
        <div class="progress" style="height:8px"><div class="progress-bar ${pct > 110 ? 'bg-danger' : 'bg-accent'}" style="width:${Math.min(pct, 100)}%"></div></div>
      </div>`;
    }).join('');
}

let chartData = null;

export const dashboardView = {
  async render({ user }) {
    const p = user.profile, uid = user.id, hoy = today();
    const [plan, byDate, prog, routine, ws, analyses] = await Promise.all([
      planFor(user, hoy), mealsByDate(uid), progressSorted(uid), db.getDoc(uid, 'routine'),
      workoutsSorted(uid), db.listItems(uid, 'analyses'),
    ]);
    const totals = dayTotals(byDate[hoy] || []);
    const comp = compliance(totals, plan);
    const pesos = prog.filter(e => e.peso);
    chartData = { labels: pesos.map(e => e.fecha), peso: pesos.map(e => e.peso),
      esperado: pesos.map(e => Math.round(expectedWeight(p, e.fecha) * 10) / 10) };
    const total = p.peso_deseado_kg - p.peso_kg;
    const avance = total ? Math.round(Math.max(Math.min((plan.peso_usado - p.peso_kg) / total * 100, 100), 0)) : 0;
    const nextIdx = await nextRoutineDay(routine, uid);
    const last = ws.at(-1);
    const lastAn = analyses.sort((a, b) => a.fecha.localeCompare(b.fecha)).at(-1);
    const ajLabel = plan.ajuste_diario < 0 ? 'Déficit diario' : 'Superávit diario';
    const streak = gymStreak(ws, weeklyGoal(routine, p), hoy);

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

    <div class="row g-3 mb-3">
      <div class="col-lg-6"><div class="card h-100"><div class="card-body">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="mb-0"><i class="bi bi-egg-fried"></i> Hoy</h5>
          ${totals.kcal > 0 ? `<span class="badge ${comp.cumple ? 'bg-success' : 'bg-secondary'}">${comp.cumple ? 'Cumple' : 'En curso'}</span>` : ''}
        </div>
        <div class="row">${macroBars(totals, plan)}</div>
        <p class="small text-secondary mb-2">${n(comp.kcal_restantes)} kcal restantes hoy.</p>
        <a href="#/nutricion" class="btn btn-sm btn-outline-light">Registrar comida</a>
      </div></div></div>

      <div class="col-lg-6"><div class="card h-100"><div class="card-body">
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

      <div class="col-12"><div class="card h-100"><div class="card-body">
        <h5><i class="bi bi-pie-chart"></i> Tu plan</h5>
        <ul class="list-unstyled small mb-3">
          <li>Proteína <strong>${plan.proteina_g} g</strong> · Carbos <strong>${plan.carbos_g} g</strong> · Grasa <strong>${plan.grasa_g} g</strong></li>
          <li>Ritmo planeado: <strong>${plan.ritmo_kg_semana > 0 ? '+' : ''}${plan.ritmo_kg_semana.toFixed(2)} kg/semana</strong></li>
          <li>TMB con ${plan.metodo_tmb} · IMC ${plan.imc} · Edad ${plan.edad}</li>
          <li class="text-secondary">Fórmula: ((${p.peso_kg} − ${p.peso_deseado_kg}) × 7700 / ${p.semanas_objetivo} semanas) / 7 = ${Math.abs(plan.ajuste_diario)} kcal/día</li>
        </ul>
        ${lastAn ? `<p class="small mb-1">Último análisis IA: ${lastAn.fecha.slice(0, 10)}</p><a href="#/analisis" class="btn btn-sm btn-outline-light">Ver análisis</a>`
          : '<p class="small text-secondary mb-0">Aún no has corrido un análisis.</p>'}
      </div></div></div>
    </div>`;
  },

  mount(ctx) {
    lineChart('weightChart', chartData.labels, [
      { label: 'Peso real', data: chartData.peso },
      { label: 'Según plan', data: chartData.esperado, color: '#888', dash: true },
    ], 'kg');
    $('#btn-analyze').addEventListener('click', e => runAnalysis(e.currentTarget, ctx));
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
