// Tarjeta de racha de gym: calendario de la semana actual + últimas semanas.
import { esc } from '../core/ui.js';

const LETRAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

export function streakCard(s) {
  const estado = s.cumplida
    ? `<span class="text-accent">¡Semana cumplida! Sigue así.</span>`
    : s.enRiesgo
      ? `<span class="text-warning">Ya no alcanzas la meta esta semana: la racha se reinicia el lunes.</span>`
      : `Te ${s.faltan === 1 ? 'falta 1 día' : `faltan ${s.faltan} días`} esta semana · quedan ${s.restantes} ${s.restantes === 1 ? 'día' : 'días'}.`;

  return `<div class="card h-100"><div class="card-body">
    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
      <h5 class="mb-0"><i class="bi bi-fire"></i> Racha de gym</h5>
      <div class="text-end">
        <div class="streak-num ${s.racha ? 'text-accent' : 'text-secondary'}">${s.racha} <small>${s.racha === 1 ? 'semana' : 'semanas'}</small></div>
        <div class="small text-secondary">Mejor: ${s.mejor}</div>
      </div>
    </div>

    <div class="d-flex justify-content-between small mb-1">
      <span>Esta semana</span><strong>${s.actual} / ${s.meta} días</strong>
    </div>
    <div class="progress mb-3" style="height:6px"><div class="progress-bar bg-accent" style="width:${Math.min(s.actual / s.meta * 100, 100)}%"></div></div>

    <div class="week-cal mb-2">${s.dias.map((d, i) => `
      <div class="week-day ${d.sesiones.length ? 'done' : ''} ${d.hoy ? 'today' : ''} ${d.futuro ? 'future' : ''}"
        title="${esc(d.fecha)}${d.sesiones.length ? ': ' + esc(d.sesiones.join(', ')) : ''}">
        <span class="wd-letter">${LETRAS[i]}</span>
        <span class="wd-num">${+d.fecha.slice(8)}</span>
        <i class="bi ${d.sesiones.length ? 'bi-check-circle-fill' : d.futuro ? 'bi-circle' : 'bi-dash-circle'}"></i>
      </div>`).join('')}
    </div>
    <p class="small mb-3">${estado}</p>

    <div class="small text-secondary mb-1">Últimas semanas</div>
    <div class="week-hist">${s.historial.map(h => `
      <span class="wh ${h.antes ? 'empty' : h.ok ? 'ok' : 'miss'}" title="Semana del ${esc(h.inicio)}: ${h.dias}/${s.meta} días">${h.antes ? '' : h.dias}</span>`).join('')}
      <span class="wh ${s.cumplida ? 'ok' : 'current'}" title="Semana actual: ${s.actual}/${s.meta} días">${s.actual}</span>
    </div>
  </div></div>`;
}
