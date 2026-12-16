// Historial de nutrición por semana + modal con el resumen semanal y sugerencias.
import { $, $$, esc, n, today } from '../core/ui.js';
import { mealsByDate, planFor } from '../logic/analytics.js';
import { nutritionWeek } from '../logic/nutritionWeek.js';
import { weekStart } from '../logic/streak.js';
import { weekOptions } from '../logic/weekSummary.js';

let state = null;

const ESTADO = {
  ok: ['bg-accent', '✓ Cumplió'],
  no: ['text-bg-warning', 'Fuera de rango'],
  sin: ['text-bg-secondary', 'Sin registro'],
  futuro: ['text-bg-dark border', 'Pendiente'],
};

/** Barra de un valor frente a su rango aceptable (marca mínimo y máximo). */
function rangeBar(v, r) {
  const top = Math.max(v, r.max) * 1.1 || 1;
  const cls = v > r.max ? 'bg-danger' : v < r.min ? 'bg-warning' : 'bg-accent';
  return `<div class="musc-bar"><div class="${cls}" style="width:${Math.min(100, (100 * v) / top)}%"></div>
    <span class="musc-goal" style="left:${(100 * r.min) / top}%"></span><span class="musc-goal" style="left:${(100 * r.max) / top}%"></span></div>`;
}

const okIcon = ok => (ok ? '<i class="bi bi-check-circle-fill text-accent"></i>' : '<i class="bi bi-x-circle-fill text-danger"></i>');

function dayCard(d, R) {
  const [cls, txt] = d.estado === 'no' && d.exceso > 0 ? ['text-bg-danger', `+${n(d.exceso)} kcal`] : ESTADO[d.estado];
  return `<div class="card mb-2 nday ${d.hoy ? 'border-accent' : ''}"><div class="card-body p-3">
    <div class="d-flex justify-content-between align-items-center gap-2">
      <a class="fw-semibold text-decoration-none text-body" href="#/nutricion?fecha=${d.fecha}">${esc(d.label)}${d.hoy ? ' <span class="badge bg-accent">Hoy</span>' : ''}</a>
      <span class="badge ${cls}">${txt}</span>
    </div>
    ${d.registros ? `
      <div class="d-flex justify-content-between small mt-2"><span>${n(d.kcal)} kcal</span><span class="text-secondary">rango ${n(R.kcal.min)}–${n(R.kcal.max)}</span></div>
      ${rangeBar(d.kcal, R.kcal)}
      <div class="d-flex flex-wrap gap-3 small mt-2">
        <span>${okIcon(d.proteina_ok)} P ${n(d.proteina)} g</span>
        <span>${okIcon(d.carbos_ok)} C ${n(d.carbos)} g</span>
        <span>${okIcon(d.grasa_ok)} G ${n(d.grasa)} g</span>
      </div>
      ${d.exceso > 0 && d.top.length ? `<div class="small text-secondary mt-1">Más calórico: ${d.top.slice(0, 2).map(f => `${esc(f.nombre)} (${n(f.kcal)})`).join(', ')}</div>` : ''}`
    : d.futuro ? '' : `<div class="small text-secondary mt-1"><a href="#/nutricion?fecha=${d.fecha}" class="text-accent">Registrar comidas de este día</a></div>`}
  </div></div>`;
}

function weekBody(s) {
  const ICON = { ok: 'bi-check-circle-fill text-accent', info: 'bi-lightbulb-fill text-info', warn: 'bi-exclamation-triangle-fill text-warning' };
  const stat = (v, l, extra = '') => `<div class="col-6"><div class="insight-stat text-start px-2"><div class="small text-secondary">${l}</div><div class="fs-5 fw-bold">${v}</div>${extra}</div></div>`;
  const bal = s.balance;
  return `
    <div class="week-verdict mb-3">
      <div class="week-score ${s.veredicto.cls}">${s.score}<span class="small">/100</span></div>
      <div class="min-w-0">
        <div class="fw-bold ${s.veredicto.cls}"><i class="bi ${s.veredicto.icon}"></i> ${s.veredicto.txt}</div>
        <div class="small text-secondary">${s.enCurso ? 'Semana en curso (hoy cuenta solo si ya te pasaste). ' : ''}Calorías 40 %, proteína 30 %, carbos y grasa 15 % c/u, ajustado por los días registrados.</div>
      </div>
    </div>

    <div class="row g-2 mb-3">
      ${stat(`${s.cumplidos}/${s.registrados}`, 'Días que cumpliste todo', `<div class="small text-secondary">${s.registrados} de ${s.transcurridos} días registrados</div>`)}
      ${stat(`${n(s.metricas[0].promedio)} <span class="small">kcal</span>`, 'Promedio diario', `<div class="small text-secondary">objetivo ${n(s.rangos.kcal.ideal)}</div>`)}
      ${stat(`<span class="${s.excesos.length ? 'text-danger' : ''}">${s.excesos.length}</span>`, 'Días con exceso de calorías', s.bajos.length ? `<div class="small text-secondary">${s.bajos.length} por debajo del mínimo</div>` : '')}
      ${stat(`<span class="${bal > 0 ? 'text-danger' : 'text-accent'}">${bal > 0 ? '+' : ''}${n(bal)}</span> <span class="small">kcal</span>`, 'Balance vs. objetivo', `<div class="small text-secondary">≈ ${bal > 0 ? '+' : ''}${s.kgEq} kg</div>`)}
    </div>

    <h6 class="insight-head text-secondary text-uppercase">Cumplimiento por meta (días dentro del rango)</h6>
    ${s.metricas.map(m => `<div class="musc-row">
      <div class="d-flex justify-content-between small">
        <span>${m.nombre} <span class="text-secondary">· prom. ${n(m.promedio)} ${m.u} (rango ${n(m.rango.min)}–${n(m.rango.max)})</span></span>
        <span><strong>${m.ok}</strong>/${m.total}</span>
      </div>
      <div class="musc-bar"><div class="${m.total && m.ok / m.total >= 0.7 ? 'bg-accent' : 'bg-warning'}" style="width:${m.total ? (100 * m.ok) / m.total : 0}%"></div></div>
      ${m.altos || m.bajos ? `<div class="small text-secondary">${m.altos ? `<span class="text-danger">${m.altos} por encima</span>` : ''}${m.altos && m.bajos ? ' · ' : ''}${m.bajos ? `<span class="text-warning">${m.bajos} por debajo</span>` : ''}</div>` : ''}
    </div>`).join('')}

    ${s.excesos.length ? `<h6 class="insight-head text-secondary text-uppercase mt-3">Días con exceso</h6>
      ${s.excesos.map(d => `<div class="insight-ex">
        <div class="d-flex justify-content-between"><strong>${esc(d.label)}</strong><span class="text-danger">${n(d.kcal)} kcal · +${n(d.exceso)}</span></div>
        <div class="small text-secondary">${d.top.map(f => `${esc(f.nombre)} (${n(f.kcal)}${f.tipo ? ` · ${esc(f.tipo)}` : ''})`).join(', ')}</div>
      </div>`).join('')}` : ''}

    ${s.distribucion.length ? `<h6 class="insight-head text-secondary text-uppercase mt-3">Calorías por comida</h6>
      <div class="small mb-1">${s.distribucion.map(x => `<span class="badge text-bg-dark border me-1 mb-1">${esc(x.tipo)} ${x.pct}%${x.ideal ? ` <span class="text-secondary">/ ~${x.ideal}%</span>` : ''}</span>`).join('')}</div>` : ''}

    ${s.topFoods.length ? `<h6 class="insight-head text-secondary text-uppercase mt-3">Lo que más calorías aportó</h6>
      <ol class="small ps-3 mb-0">${s.topFoods.map(f => `<li>${esc(f.nombre)} — ${n(f.kcal)} kcal${f.veces > 1 ? ` <span class="text-secondary">(${f.veces} veces)</span>` : ''}</li>`).join('')}</ol>` : ''}

    <h6 class="insight-head text-secondary text-uppercase mt-3">Sugerencias</h6>
    ${s.sugerencias.length ? s.sugerencias.map(x => `<div class="insight-row mb-1"><i class="bi ${ICON[x.tipo]}"></i><div class="small">${esc(x.txt)}</div></div>`).join('')
      : '<p class="small text-secondary mb-0">Registra tus comidas para recibir sugerencias.</p>'}`;
}

export const nutritionHistoryView = {
  async render({ user, params }) {
    const hoy = today();
    const [plan, byDate] = await Promise.all([planFor(user, hoy), mealsByDate(user.id)]);
    const fechas = Object.keys(byDate).sort().map(fecha => ({ fecha }));
    const semanas = weekOptions(fechas, hoy);
    const pedida = /^\d{4}-\d{2}-\d{2}$/.test(params.semana || '') ? weekStart(params.semana) : semanas[0].lunes;
    const si = Math.max(0, semanas.findIndex(s => s.lunes === pedida));
    const s = nutritionWeek({ byDate, plan, lunes: semanas[si].lunes, hoy, objetivo: user.profile?.objetivo });
    state = { s, label: semanas[si].label };

    return `
    <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
      <h2 class="mb-0"><i class="bi bi-calendar-week"></i> Historial de comidas</h2>
      <a href="#/nutricion" class="btn btn-sm btn-outline-secondary text-nowrap"><i class="bi bi-arrow-left"></i> Nutrición</a>
    </div>
    <div class="card mb-3 week-picker"><div class="card-body p-3">
      <div class="d-flex align-items-center gap-2">
        <button type="button" class="btn btn-outline-light" data-week="${semanas[si + 1]?.lunes || ''}" ${semanas[si + 1] ? '' : 'disabled'} aria-label="Semana anterior"><i class="bi bi-chevron-left"></i></button>
        <select class="form-select" id="week-sel" aria-label="Semana">
          ${semanas.map(o => `<option value="${o.lunes}" ${o.lunes === semanas[si].lunes ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-outline-light" data-week="${semanas[si - 1]?.lunes || ''}" ${si > 0 ? '' : 'disabled'} aria-label="Semana siguiente"><i class="bi bi-chevron-right"></i></button>
      </div>
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-2">
        <div class="small text-secondary"><strong class="text-body">${s.cumplidos}/${s.registrados}</strong> días cumplidos ·
          ${s.excesos.length ? `<span class="text-danger">${s.excesos.length} con exceso</span>` : 'sin excesos'} · prom. ${n(s.metricas[0].promedio)} kcal</div>
        <button type="button" class="btn btn-sm btn-accent" id="week-summary-btn"><i class="bi bi-clipboard-data"></i> Resumen de la semana</button>
      </div>
    </div></div>

    ${[...s.dias].reverse().filter(d => !d.futuro).map(d => dayCard(d, s.rangos)).join('')}
    <p class="small text-secondary">Rangos según tu plan actual: calorías ${n(s.rangos.kcal.min)}–${n(s.rangos.kcal.max)}, proteína ${n(s.rangos.proteina.min)}–${n(s.rangos.proteina.max)} g,
      carbos ${n(s.rangos.carbos.min)}–${n(s.rangos.carbos.max)} g, grasa ${n(s.rangos.grasa.min)}–${n(s.rangos.grasa.max)} g. Toca un día para ver o editar sus comidas.</p>

    <div class="modal fade" id="nweek-modal" tabindex="-1" aria-labelledby="nweek-title" aria-hidden="true">
      <div class="modal-dialog modal-dialog-scrollable modal-dialog-centered modal-fullscreen-sm-down"><div class="modal-content">
        <div class="modal-header">
          <div><h5 class="modal-title" id="nweek-title"><i class="bi bi-clipboard-data text-accent"></i> Resumen de la semana</h5>
            <div class="small text-secondary" id="nweek-sub"></div></div>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
        </div>
        <div class="modal-body" id="nweek-body"></div>
      </div></div>
    </div>`;
  },

  mount(ctx) {
    // El modal va directo en <body> (no lo recorta ningún contenedor); se reemplaza el de una visita anterior.
    document.querySelectorAll('body > #nweek-modal').forEach(m => m.remove());
    const modalEl = $('#nweek-modal');
    if (modalEl) document.body.appendChild(modalEl);
    $('#week-summary-btn').addEventListener('click', () => {
      $('#nweek-sub').textContent = state.label;
      $('#nweek-body').innerHTML = weekBody(state.s);
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    });
    const goWeek = v => { if (v) ctx.go(`/nutricion/historial?semana=${v}`); };
    $('#week-sel').addEventListener('change', e => goWeek(e.target.value));
    $$('[data-week]').forEach(b => b.addEventListener('click', () => goWeek(b.dataset.week)));
  },
};
