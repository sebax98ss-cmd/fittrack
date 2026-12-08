// Utilidades de interfaz: escape HTML, formatos, mensajes, validación de formularios, fechas, gráficas, fotos.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Escapa texto para insertarlo en HTML (todo dato del usuario pasa por aquí). */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Número en formato colombiano: 1234.5 -> "1.234,5" */
export function n(v, dec = 0) {
  if (v === null || v === undefined || v === '' || Number.isNaN(+v)) return '—';
  return (+v).toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
export const r1 = x => (x === null || x === undefined ? null : Math.round(x * 10) / 10);

// ---------- fechas (YYYY-MM-DD en hora local) ----------
export const today = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};
export const nowIso = () => new Date().toISOString();
export function addDays(iso, days) {
  const safeIso = isIsoDate(iso) ? iso : today();
  const d = new Date(safeIso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const diffDays = (a, b) => {
  const safeA = isIsoDate(a) ? a : today();
  const safeB = isIsoDate(b) ? b : today();
  return Math.round((new Date(safeA + 'T00:00:00Z') - new Date(safeB + 'T00:00:00Z')) / 864e5);
};
export const isIsoDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s));

// ---------- mensajes (sobreviven a la navegación) ----------
let pending = [];
export function flash(msg, type = 'success') { pending.push({ msg, type }); }
export function renderFlashes() {
  const box = $('#flash');
  if (!box) return;
  box.innerHTML = pending.map(f => `
    <div class="alert alert-${f.type} alert-dismissible fade show" role="alert">${esc(f.msg)}
      <button type="button" class="btn-close" data-bs-dismiss="alert"></button></div>`).join('');
  pending = [];
}

// ---------- validación de formularios ----------
export class FormError extends Error {}

export function num(fd, key, label, { required = true, min, max, int = false } = {}) {
  const raw = String(fd.get(key) ?? '').trim().replace(',', '.');
  if (raw === '') {
    if (required) throw new FormError(`Falta ${label}.`);
    return null;
  }
  let v = Number(raw);
  if (Number.isNaN(v)) throw new FormError(`${cap(label)} debe ser un número.`);
  if (int) v = Math.trunc(v);
  if (min !== undefined && v < min) throw new FormError(`${cap(label)} debe ser al menos ${min}.`);
  if (max !== undefined && v > max) throw new FormError(`${cap(label)} no puede ser mayor que ${max}.`);
  return v;
}

export function text(fd, key, label, { required = true, max = 200 } = {}) {
  const v = String(fd.get(key) ?? '').trim();
  if (required && !v) throw new FormError(`Falta ${label}.`);
  if (v.length > max) throw new FormError(`${cap(label)} es demasiado largo (máx. ${max}).`);
  return v;
}

export function date(fd, key, label, def) {
  const v = String(fd.get(key) ?? '').trim();
  if (!v && def) return def;
  if (!isIsoDate(v)) throw new FormError(`${cap(label)} no es válida.`);
  return v;
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/** Deshabilita el botón de submit mientras se guarda en GitHub. */
export async function busy(form, fn, label = 'Guardando…') {
  const btn = form.querySelector('button[type=submit], button:not([type])');
  const old = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spinner-border spinner-border-sm"></span> ${esc(label)}`; }
  try { return await fn(); } finally { if (btn) { btn.disabled = false; btn.innerHTML = old; } }
}

export function showError(e) {
  const box = $('#flash');
  const msg = e instanceof FormError ? e.message : `Error: ${e.message || e}`;
  if (box) {
    box.insertAdjacentHTML('afterbegin', `<div class="alert alert-danger alert-dismissible fade show">${esc(msg)}
      <button type="button" class="btn-close" data-bs-dismiss="alert"></button></div>`);
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  if (!(e instanceof FormError)) console.error(e);
}

export const csvList = (fd, key, valid) => fd.getAll(key).filter(x => x in valid);

// ---------- gráficas (Chart.js) ----------
const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2fd38a';
export const ACCENT = '#2fd38a';
const charts = new Map();

function makeChart(id, config) {
  const el = document.getElementById(id);
  if (!el || typeof Chart === 'undefined') return;
  charts.get(id)?.destroy();
  charts.set(id, new Chart(el, config));
}

const axis = { ticks: { color: '#999' }, grid: { color: '#2b2f35' } };

export function lineChart(id, labels, series, unit = '') {
  makeChart(id, {
    type: 'line',
    data: {
      labels,
      datasets: series.map(s => ({
        label: s.label, data: s.data, borderColor: s.color || accent(), backgroundColor: s.color || accent(),
        borderDash: s.dash ? [6, 4] : [], tension: .25, pointRadius: 3, spanGaps: true,
      })),
    },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#ccc', boxWidth: 12 } },
        tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.parsed.y} ${unit}` } } },
      scales: { x: axis, y: axis },
    },
  });
}

export function barChart(id, labels, data, label) {
  makeChart(id, {
    type: 'bar',
    data: { labels, datasets: [{ label, data, backgroundColor: accent() }] },
    options: { maintainAspectRatio: false, plugins: { legend: { labels: { color: '#ccc' } } },
      scales: { x: { ...axis, grid: { display: false } }, y: axis } },
  });
}

// ---------- fotos: se comprimen antes de subir (repos livianos y subidas rápidas) ----------
export function compressImage(file, maxSide = 1400, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      resolve({ b64: dataUrl.split(',')[1], mime: 'image/jpeg' });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new FormError(`No se pudo leer la imagen ${file.name}.`)); };
    img.src = url;
  });
}

/** Descarga un archivo generado en el navegador (backup JSON). */
export function download(name, content, mime = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- conversiones de unidades ----------
export const KG_TO_LB = 2.2046226218;
export const kgToUnit = (kg, unit = 'kg') => unit === 'lb' ? kg * KG_TO_LB : kg;
export const unitToKg = (value, unit = 'kg') => unit === 'lb' ? value / KG_TO_LB : value;
