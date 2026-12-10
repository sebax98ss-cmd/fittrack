// Tarjeta "Balance de tu plan": déficit por alimentación + actividad física frente a la meta del plan.
import { esc, n } from '../core/ui.js';

const sg = v => (v > 0 ? '' : v < 0 ? '−' : '') + n(Math.abs(v));
const pct = (v, total) => Math.max(0, Math.min(v / total * 100, 100));
const fmtDate = iso => { const [, m, d] = iso.split('-'); return `${+d}/${+m}`; };

export function balanceCard(b) {
  if (!b) return '';
  if (b.motivo || b.error) return `<div class="card"><div class="card-body">
    <h5 class="mb-1"><i class="bi bi-bullseye"></i> Balance de tu plan</h5>
    <p class="small ${b.error ? 'text-danger' : 'text-secondary'} mb-0">${esc(b.motivo || `No se pudo calcular: ${b.error}`)}</p>
  </div></div>`;
  const h = b.hoy, a = b.acum;
  const diff = a.total - b.esperado;
  const dietaPct = pct(Math.max(a.dieta, 0), b.metaTotal);
  const ejPct = Math.min(pct(a.ejercicio, b.metaTotal), 100 - dietaPct);
  const espPct = pct(b.esperado, b.metaTotal);
  const hoyPct = Math.round(h.total / b.metaDiaria * 100);

  return `<div class="card"><div class="card-body">
    <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
      <div><h5 class="mb-1"><i class="bi bi-bullseye"></i> Balance de tu plan</h5>
        <div class="small text-secondary">Meta: −${n(b.kgMeta, 1)} kg de grasa × 7.700 = <strong class="text-body">${n(b.metaTotal)} kcal</strong> de déficit
          en ${b.semanas} semanas (${fmtDate(b.inicio)} → ${fmtDate(b.fin)}).</div></div>
      <span class="badge ${diff >= 0 ? 'bg-success' : 'bg-warning text-dark'}">${diff >= 0 ? 'Vas adelantado' : 'Vas atrasado'} ${sg(Math.abs(diff))} kcal</span>
    </div>

    <div class="row g-2 g-md-3 mb-3">
      <div class="col-6 col-lg-3"><div class="balance-stat">
        <div class="stat-label">Meta diaria</div>
        <div class="stat-value">${n(b.metaDiaria)} <small class="fs-6 text-secondary">kcal</small></div>
        <div class="small text-secondary">${n(b.metaSemanal)} kcal por semana</div>
      </div></div>
      <div class="col-6 col-lg-3"><div class="balance-stat">
        <div class="stat-label">Hoy (en curso)</div>
        <div class="stat-value ${h.total >= b.metaDiaria ? 'text-accent' : ''}">${sg(h.total)} <small class="fs-6 text-secondary">kcal</small></div>
        <div class="small text-secondary">${h.registrado ? `Alimentación ${sg(h.dieta)} + ejercicio ${n(h.ejercicio)}` : `Sin comidas registradas · ejercicio ${n(h.ejercicio)}`} · ${hoyPct} % de la meta</div>
      </div></div>
      <div class="col-6 col-lg-3"><div class="balance-stat">
        <div class="stat-label">Acumulado</div>
        <div class="stat-value text-accent">${sg(a.total)} <small class="fs-6 text-secondary">kcal</small></div>
        <div class="small text-secondary">≈ ${n(b.kgLogrados, 1)} kg de grasa · ${b.transcurridos} de ${b.dias} días</div>
      </div></div>
      <div class="col-6 col-lg-3"><div class="balance-stat">
        <div class="stat-label">Esperado a hoy</div>
        <div class="stat-value">${n(b.esperado)} <small class="fs-6 text-secondary">kcal</small></div>
        <div class="small text-secondary">${n(Math.round(b.esperado / b.metaTotal * 100))} % de la meta total</div>
      </div></div>
    </div>

    <div class="small d-flex flex-wrap justify-content-between gap-2 mb-1">
      <span><span class="legend-dot bg-accent"></span> Alimentación ${sg(a.dieta)} kcal
        · <span class="legend-dot bg-warning"></span> Actividad física ${n(a.ejercicio)} kcal</span>
      <span class="text-secondary">${n(Math.round(a.total / b.metaTotal * 100))} % de ${n(b.metaTotal)} kcal</span>
    </div>
    <div class="balance-bar mb-1" role="img" aria-label="Acumulado ${n(a.total)} de ${n(b.metaTotal)} kcal; esperado ${n(b.esperado)}">
      <div class="bb-diet" style="width:${dietaPct}%"></div>
      <div class="bb-ex" style="left:${dietaPct}%; width:${ejPct}%"></div>
      <div class="bb-expected" style="left:${espPct}%" title="Esperado a hoy"></div>
    </div>
    <div class="small text-secondary mb-3">La línea blanca marca dónde deberías ir hoy según el plan.</div>

    <p class="small mb-3">
      ${b.diasRestantes
        ? `Te faltan <strong>${n(b.faltante)} kcal</strong> en ${b.diasRestantes} días: necesitas ≈ <strong>${n(b.necesarioDiario)} kcal/día</strong> de déficit (alimentación + ejercicio).`
        : `El plazo del plan terminó. Llevas ${n(a.total)} de ${n(b.metaTotal)} kcal.`}
      ${b.proyeccion ? (b.proyeccion.fecha
        ? ` A tu ritmo promedio (${n(b.proyeccion.promedio)} kcal/día en días con registro) llegarías a la meta hacia el <strong>${fmtDate(b.proyeccion.fecha)}</strong>${b.proyeccion.fecha > b.fin ? ' <span class="text-warning">(después de la fecha meta)</span>' : ' <span class="text-accent">(antes de la fecha meta)</span>'}.`
        : ` Con tu promedio actual (${sg(b.proyeccion.promedio)} kcal/día) no estás en déficit.`) : ''}
      ${b.diasSinRegistro ? `<span class="text-secondary">${b.diasSinRegistro} ${b.diasSinRegistro === 1 ? 'día' : 'días'} sin comidas registradas (solo cuenta su ejercicio).</span>` : ''}
    </p>

    <div class="table-responsive"><table class="table table-sm align-middle mb-2 balance-table">
      <thead><tr><th>Semana</th><th class="text-end">Alimentación</th><th class="text-end">Ejercicio</th><th class="text-end">Total</th><th style="min-width:110px">vs. meta (${n(b.metaSemanal)})</th></tr></thead>
      <tbody>${b.semanasDet.map(s => s.estado === 'futura'
        ? `<tr class="text-secondary"><td class="text-nowrap">S${s.n} <span class="small">${fmtDate(s.desde)}–${fmtDate(s.hasta)}</span></td><td colspan="4" class="small">pendiente</td></tr>`
        : `<tr class="${s.estado === 'actual' ? 'table-active' : ''}">
          <td class="text-nowrap">S${s.n} <span class="small text-secondary">${fmtDate(s.desde)}–${fmtDate(s.hasta)}</span>${s.estado === 'actual' ? ' <span class="badge bg-accent">actual</span>' : ''}</td>
          <td class="text-end">${sg(s.dieta)}</td><td class="text-end">${n(s.ejercicio)}</td><td class="text-end fw-semibold">${sg(s.total)}</td>
          <td><div class="progress" style="height:6px" title="${n(Math.round(s.total / s.meta * 100))} %">
            <div class="progress-bar ${s.total >= s.meta ? 'bg-accent' : s.estado === 'actual' ? 'bg-info' : 'bg-warning'}" style="width:${pct(s.total, s.meta)}%"></div></div>
            <div class="small text-secondary">${n(Math.round(s.total / s.meta * 100))} %${s.estado === 'actual' ? ` · ${s.dias} de 7 días` : ''}</div></td>
        </tr>`).join('')}</tbody>
    </table></div>

    <p class="small text-secondary mb-0">
      Cómo se calcula: gasto del día = gasto base sin ejercicio (TMB ${n(b.tmb)} × ${String(b.factorBase).replace('.', ',')} = ${n(b.base)} kcal)
      + actividad física registrada; déficit = gasto − lo que comiste. Se usa el gasto base y no el factor de actividad de tu perfil
      para no contar el ejercicio dos veces. Hoy no entra en el acumulado hasta que termine el día.
    </p>
  </div></div>`;
}
