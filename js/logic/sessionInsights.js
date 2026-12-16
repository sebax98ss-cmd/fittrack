// Análisis breve de cada sesión registrada: progresión por ejercicio, si subir o no el peso,
// qué ejercicio priorizar y cuántas series ajustar según los grupos musculares prioritarios.
// Todo se calcula en el navegador con el historial; no usa IA ni la red.
import { kgToUnit } from '../core/ui.js';
import { e1rm, GRUPOS } from './calc.js';
import { exerciseKey } from './analytics.js';
import { exerciseById } from './routines.js';

const DEFAULT_TARGET = { series: 3, reps_min: 8, reps_max: 12 };
// Series semanales orientativas por grupo (rangos habituales en hipertrofia).
const VOL_PRIO = [12, 20];
const VOL_NORMAL = [8, 16];
const DAY = 86400000;

const r1 = v => Math.round(v * 10) / 10;
const ms = iso => Date.parse(`${iso}T00:00:00`);

/** Rendimiento de un ejercicio en una sesión (solo series con reps). */
function perf(ex) {
  const series = (ex.series || []).filter(s => s.reps > 0);
  if (!series.length) return null;
  const max = Math.max(...series.map(s => s.peso || 0));
  return {
    series,
    max_peso: max,
    top: series.filter(s => (s.peso || 0) === max), // series de trabajo (al peso más alto)
    e1rm: r1(Math.max(...series.map(s => e1rm(s.peso || 0, s.reps)))),
  };
}

/** Objetivo (series y rango de reps) del ejercicio según la rutina; si se reemplazó, el del original. */
function targetFor(ex, routine, diaIndex) {
  const dias = routine?.dias || [];
  const keys = [exerciseKey(ex), ex.reemplaza && exerciseKey(ex.reemplaza)].filter(Boolean);
  const ordered = dias[diaIndex] ? [dias[diaIndex], ...dias] : dias;
  for (const k of keys) for (const d of ordered) {
    const r = (d.ejercicios || []).find(e => exerciseKey(e) === k);
    if (r) return { series: +r.series || 3, reps_min: +r.reps_min || 8, reps_max: +r.reps_max || +r.reps_min || 12 };
  }
  return DEFAULT_TARGET;
}

/** Recomendación de carga para la próxima vez (doble progresión). */
function loadAdvice(ex, p, t, unit) {
  const lib = exerciseById(ex.ejercicio_id);
  const inferior = lib?.carga === 'inferior';
  const inc = unit === 'lb' ? (inferior ? 10 : 5) : (inferior ? 5 : 2.5);
  const step = unit === 'lb' ? 1 : 0.5;
  const peso = kgToUnit(p.max_peso, unit);
  const fmt = v => `${r1(Math.round(v / step) * step)} ${unit}`;
  const reps = p.top.map(s => s.reps);
  const minReps = Math.min(...reps);

  if (!p.max_peso) {
    return reps.every(r => r >= t.reps_max)
      ? { accion: 'up', texto: 'Dominas el rango: añade lastre o pasa a una variante más difícil.' }
      : { accion: 'hold', texto: `Suma repeticiones hasta llegar a ${t.reps_max} en todas las series.` };
  }
  if (p.top.length >= t.series && reps.every(r => r >= t.reps_max)) {
    return { accion: 'up', texto: `Sube a ${fmt(peso + inc)}: completaste ${t.reps_max} reps en todas las series.` };
  }
  // Bajar solo si la mayoría de series quedó claramente por debajo (una última serie floja no basta).
  const bajo = reps.filter(r => r < t.reps_min).length;
  if (bajo > reps.length / 2 && minReps < t.reps_min - 2) {
    return { accion: 'down', texto: `Baja a ~${fmt(peso * 0.9)}: el peso te sacó del rango (${minReps} reps vs ${t.reps_min}-${t.reps_max}).` };
  }
  if (minReps < t.reps_min) {
    return { accion: 'hold', texto: `Mantén ${fmt(peso)} hasta hacer al menos ${t.reps_min} reps en cada serie.` };
  }
  return { accion: 'hold', texto: `Mantén ${fmt(peso)} y suma 1 rep por serie hasta llegar a ${t.reps_max}.` };
}

/**
 * Calcula el análisis de todas las sesiones de una vez (el historial previo se va acumulando).
 * @param workouts sesiones ordenadas de la más antigua a la más reciente
 * @returns Map id -> análisis
 */
export function analyzeSessions(workouts, routine, profile = {}, unit = 'kg') {
  const prio = new Set(profile?.grupos_prioritarios || []);
  const past = {}; // key -> [{fecha, e1rm}]
  const out = new Map();

  workouts.forEach((w, wi) => {
    const ejercicios = [];
    let mejoraron = 0, bajaron = 0, records = 0;

    for (const ex of w.ejercicios || []) {
      const p = perf(ex);
      if (!p) continue;
      const key = exerciseKey(ex);
      const prev = past[key] || [];
      const last = prev.at(-1);
      const t = targetFor(ex, routine, w.dia_index);
      let trend = 'new', pct = 0;
      if (last?.e1rm) {
        pct = r1(((p.e1rm - last.e1rm) / last.e1rm) * 100);
        trend = pct >= 1 ? 'up' : pct <= -1 ? 'down' : 'same';
      }
      const pr = prev.length > 0 && p.e1rm > Math.max(...prev.map(x => x.e1rm));
      // Estancado: las 3 últimas sesiones (incluida esta) no superan la de hace 3.
      const hist = [...prev, { e1rm: p.e1rm }];
      const estancado = hist.length >= 4 && Math.max(...hist.slice(-3).map(x => x.e1rm)) <= hist.at(-4).e1rm;
      const adv = loadAdvice(ex, p, t, unit);
      const faltaron = p.series.length < t.series ? `Hiciste ${p.series.length} de ${t.series} series.` : '';

      if (trend === 'up') mejoraron++;
      if (trend === 'down') bajaron++;
      if (pr) records++;
      ejercicios.push({
        key, nombre: ex.nombre, grupo: ex.grupo || '', prioritario: prio.has(ex.grupo),
        trend, pct, pr, estancado, ...adv,
        nota: [faltaron, estancado ? 'Sin progreso en 3 sesiones: cambia el rango de reps o la variante, o revisa descanso y sueño.' : ''].filter(Boolean).join(' '),
      });
    }

    // ---- ejercicio a priorizar ----
    const cands = ejercicios.map(e => ({
      nombre: e.nombre,
      score: (e.prioritario ? 3 : 0) + (e.estancado ? 2 : 0) + (e.trend === 'down' ? 2 : 0),
      motivo: e.estancado ? 'está estancado' : e.trend === 'down' ? 'bajó su rendimiento' : 'es de un grupo prioritario',
      prioritario: e.prioritario,
    }));
    for (const o of w.omitidos || []) {
      if (prio.has(o.grupo)) cands.push({ nombre: o.nombre, score: 6, motivo: 'es de un grupo prioritario y hoy no lo hiciste', prioritario: true });
    }
    const best = cands.filter(c => c.score >= 2).sort((a, b) => b.score - a.score)[0];
    const prioridad = best
      ? { nombre: best.nombre, texto: `Prioriza ${best.nombre}: ${best.motivo}. Hazlo al inicio de la sesión, cuando estás más fresco.` }
      : null;

    // ---- volumen semanal por grupo (7 días que terminan en esta sesión) ----
    const end = ms(w.fecha), semana = {};
    for (let k = wi; k >= 0; k--) {
      const d = ms(workouts[k].fecha);
      if (end - d >= 7 * DAY) break;
      if (d > end) continue;
      for (const ex of workouts[k].ejercicios || []) {
        const n = (ex.series || []).filter(s => s.reps > 0).length;
        if (ex.grupo && n) semana[ex.grupo] = (semana[ex.grupo] || 0) + n;
      }
    }
    // sesiones posteriores del mismo día (si las hay) no se cuentan: el análisis es "hasta esta sesión"
    const series = [];
    const semanaCompleta = end - ms(workouts[0].fecha) >= 6 * DAY;
    // Solo se opina de los músculos que trabaja ESTA sesión (hechos o marcados como no realizados):
    // un día de pecho/tríceps/hombro no debe sugerir bíceps o cuádriceps, que van en otros días.
    const delDia = new Set([...(w.ejercicios || []), ...(w.omitidos || [])].map(e => e.grupo).filter(Boolean));
    const exOf = g => ejercicios.find(e => e.grupo === g)?.nombre || (w.omitidos || []).find(e => e.grupo === g)?.nombre;
    if (semanaCompleta) for (const g of prio) {
      if (!delDia.has(g)) continue;
      const n = semana[g] || 0;
      const ej = exOf(g);
      if (n < VOL_PRIO[0]) {
        const faltan = VOL_PRIO[0] - n;
        series.push({ tipo: 'add', texto: `${GRUPOS[g]} (prioritario): llevas ${n} series en 7 días (objetivo ${VOL_PRIO[0]}–${VOL_PRIO[1]}). `
          + (ej ? `Añade ${faltan > 2 ? '1–2 series' : '1 serie'} a ${ej}${faltan > 6 ? ` o suma otro ejercicio de ${GRUPOS[g].toLowerCase()}` : ''}.` : `Agrega un ejercicio de ${GRUPOS[g].toLowerCase()} a tu rutina.`) });
      } else if (n > VOL_PRIO[1]) {
        series.push({ tipo: 'ok', texto: `${GRUPOS[g]} (prioritario): ${n} series en 7 días, ya es volumen alto; no añadas más, enfócate en subir carga.` });
      }
    }
    const prioLow = [...prio].filter(g => delDia.has(g) && (semana[g] || 0) < VOL_PRIO[0]);
    if (semanaCompleta) for (const [g, n] of Object.entries(semana)) {
      if (!delDia.has(g) || prio.has(g) || n <= VOL_NORMAL[1]) continue;
      series.push({ tipo: 'cut', texto: `${GRUPOS[g] || g}: ${n} series en 7 días (más de ${VOL_NORMAL[1]}). `
        + (prioLow.length ? `Podrías quitar 2–3 y pasarlas a ${prioLow.map(x => GRUPOS[x].toLowerCase()).join(' o ')}.` : 'Podrías recortar 2–3 si notas fatiga.') });
    }

    out.set(w.id, {
      resumen: { mejoraron, bajaron, records, total: ejercicios.length, subir: ejercicios.filter(e => e.accion === 'up').length },
      ejercicios, prioridad, series: series.slice(0, 3), semana,
    });

    // acumula el historial para las sesiones siguientes
    for (const ex of w.ejercicios || []) {
      const p = perf(ex);
      if (p) (past[exerciseKey(ex)] ||= []).push({ fecha: w.fecha, e1rm: p.e1rm });
    }
  });
  return out;
}
