// Resumen semanal de entrenamiento (lunes a domingo): cumplimiento, series por músculo
// hechas vs. planeadas, progresión, calificación de la semana y sugerencias.
import { addDays, diffDays } from '../core/ui.js';
import { workoutKcal } from './activity.js';
import { GRUPOS } from './calc.js';
import { weekStart, weeklyGoal } from './streak.js';

const VOL = { prio: [12, 20], normal: [8, 16] };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const dm = iso => { const [, m, d] = iso.split('-'); return `${+d} ${MESES[+m - 1]}`; };
const setsOf = ex => (ex.series || []).filter(s => s.reps > 0);

/** "15–21 dic" / "29 dic – 4 ene" */
export function weekRangeLabel(lunes) {
  const dom = addDays(lunes, 6);
  return lunes.slice(5, 7) === dom.slice(5, 7) ? `${+lunes.slice(8)}–${dm(dom)}` : `${dm(lunes)} – ${dm(dom)}`;
}

/** Semanas desde la actual hasta la del primer registro (más reciente primero). */
export function weekOptions(workouts, hoy) {
  const cur = weekStart(hoy);
  const first = workouts.length ? weekStart(workouts[0].fecha) : cur;
  const out = [];
  for (let ws = cur, i = 0; ws >= first || i === 0; ws = addDays(ws, -7), i++) {
    out.push({ lunes: ws, label: i === 0 ? `Esta semana · ${weekRangeLabel(ws)}` : i === 1 ? `Semana pasada · ${weekRangeLabel(ws)}` : weekRangeLabel(ws) });
    if (out.length > 104) break; // tope de 2 años
  }
  return out;
}

export const inWeek = (workouts, lunes) => workouts.filter(w => w.fecha >= lunes && w.fecha <= addDays(lunes, 6));

/** Series semanales planeadas por grupo según la rutina, escaladas a la meta de días. */
function plannedSets(routine, goal) {
  const dias = routine?.dias || [];
  if (!dias.length) return {};
  const per = {};
  for (const d of dias) for (const e of d.ejercicios || []) {
    if (e.grupo) per[e.grupo] = (per[e.grupo] || 0) + (+e.series || 0);
  }
  const f = goal / dias.length;
  return Object.fromEntries(Object.entries(per).map(([g, n]) => [g, Math.round(n * f)]));
}

function totals(ws, kg, routine) {
  let series = 0, volumen = 0, min = 0, kcal = 0;
  const porGrupo = {};
  for (const w of ws) {
    const b = workoutKcal(w, kg, routine);
    min += b.min; kcal += b.kcal;
    for (const ex of w.ejercicios || []) {
      const ss = setsOf(ex);
      series += ss.length;
      volumen += ss.reduce((a, s) => a + (s.peso || 0) * s.reps, 0);
      if (ex.grupo && ss.length) porGrupo[ex.grupo] = (porGrupo[ex.grupo] || 0) + ss.length;
    }
  }
  return { sesiones: ws.length, dias: new Set(ws.map(w => w.fecha)).size, series, volumen: Math.round(volumen), min, kcal: Math.round(kcal), porGrupo };
}

const pctChange = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);

/**
 * @param all       todas las sesiones (orden ascendente)
 * @param insights  Map id -> análisis por sesión (analyzeSessions)
 */
export function weekSummary({ all, routine, profile, lunes, hoy, kg, insights }) {
  const goal = weeklyGoal(routine, profile);
  const prio = new Set(profile?.grupos_prioritarios || []);
  const ws = inWeek(all, lunes);
  const prev = inWeek(all, addDays(lunes, -7));
  const t = totals(ws, kg, routine);
  const tp = totals(prev, kg, routine);
  const enCurso = hoy >= lunes && hoy <= addDays(lunes, 6);
  const quedan = enCurso ? 6 - diffDays(hoy, lunes) : 0; // días que quedan después de hoy

  // ---- series por músculo: hechas vs. planeadas ----
  const plan = plannedSets(routine, goal);
  const grupos = new Set([...Object.keys(plan), ...Object.keys(t.porGrupo), ...prio]);
  const musculos = [...grupos].filter(g => GRUPOS[g]).map(g => {
    const hechas = t.porGrupo[g] || 0;
    const esperadas = plan[g] || 0;
    const rango = prio.has(g) ? VOL.prio : VOL.normal;
    let estado = 'ok';
    if (esperadas && hechas < esperadas * 0.7) estado = 'bajo';
    else if (esperadas && hechas < esperadas * 0.9) estado = 'casi';
    else if (!esperadas && !hechas) estado = 'sin';
    else if (hechas > Math.max(esperadas * 1.3, rango[1])) estado = 'alto';
    return { grupo: g, nombre: GRUPOS[g], hechas, esperadas, rango, prio: prio.has(g), estado };
  }).sort((a, b) => (b.prio - a.prio) || (b.esperadas - a.esperadas) || (b.hechas - a.hechas));

  // ---- cumplimiento de la rutina (ejercicios hechos vs. planificados) ----
  let planificados = 0, omitidos = 0;
  const motivos = {};
  for (const w of ws) {
    if (w.planificados) { planificados += w.planificados; omitidos += (w.omitidos || []).length; }
    for (const o of w.omitidos || []) motivos[o.motivo || 'otro'] = (motivos[o.motivo || 'otro'] || 0) + 1;
  }

  // ---- progresión (de los análisis por sesión) ----
  let mejoraron = 0, bajaron = 0, records = 0;
  const estancados = new Set(), bajaronN = new Set(), subir = new Set();
  for (const w of ws) {
    const an = insights?.get(w.id);
    if (!an) continue;
    mejoraron += an.resumen.mejoraron; bajaron += an.resumen.bajaron; records += an.resumen.records;
    for (const e of an.ejercicios) {
      if (e.estancado) estancados.add(e.nombre);
      if (e.trend === 'down') bajaronN.add(e.nombre);
      if (e.accion === 'up') subir.add(e.nombre);
    }
  }

  // ---- calificación (0-100) ----
  const espTot = musculos.reduce((a, m) => a + m.esperadas, 0);
  const pSes = Math.min(1, t.dias / goal);
  const pSer = espTot ? musculos.reduce((a, m) => a + Math.min(m.hechas, m.esperadas), 0) / espTot : pSes;
  const pEj = planificados ? (planificados - omitidos) / planificados : 1;
  const score = Math.round(100 * (0.4 * pSes + 0.35 * pSer + 0.25 * pEj));
  const veredicto = !ws.length ? { txt: enCurso ? 'Aún sin entrenar esta semana' : 'Semana sin entrenamientos', cls: 'text-secondary', icon: 'bi-dash-circle' }
    : score >= 85 ? { txt: 'Excelente semana', cls: 'text-accent', icon: 'bi-trophy-fill' }
    : score >= 70 ? { txt: 'Buena semana', cls: 'text-accent', icon: 'bi-hand-thumbs-up-fill' }
    : score >= 50 ? { txt: 'Semana regular', cls: 'text-warning', icon: 'bi-exclamation-circle-fill' }
    : { txt: 'Semana floja', cls: 'text-danger', icon: 'bi-arrow-down-circle-fill' };

  // ---- sugerencias ----
  const sug = [];
  const faltanDias = Math.max(0, goal - t.dias);
  if (faltanDias) {
    const libres = quedan + (ws.some(w => w.fecha === hoy) ? 0 : 1); // días disponibles (hoy cuenta si aún no entrenas)
    sug.push(enCurso
      ? { tipo: faltanDias > libres ? 'warn' : 'info', txt: `${faltanDias === 1 ? 'Te falta 1 sesión' : `Te faltan ${faltanDias} sesiones`} para tu meta de ${goal} días; ${libres === 1 ? 'queda 1 día' : `quedan ${libres} días`} en la semana.` }
      : { tipo: 'warn', txt: `Entrenaste ${t.dias} de ${goal} días. Agenda tus sesiones con día y hora fijos; si la semana viene apretada, una rutina de ${Math.max(goal - 1, 2)} días bien hecha rinde más que una incompleta.` });
  } else if (ws.length) sug.push({ tipo: 'ok', txt: `Cumpliste tu meta de ${goal} días. ¡Así se construye la racha!` });

  const bajosPrio = musculos.filter(m => m.prio && (m.estado === 'bajo' || m.estado === 'casi'));
  const bajosOtros = musculos.filter(m => !m.prio && m.estado === 'bajo');
  if (!enCurso || quedan <= 1) {
    for (const m of bajosPrio) sug.push({ tipo: 'warn', txt: `${m.nombre} (prioritario): ${m.hechas} de ${m.esperadas} series planeadas. Ponlo al inicio de su sesión para no saltarlo.` });
    if (bajosOtros.length) sug.push({ tipo: 'info', txt: `Quedaron cortos: ${bajosOtros.map(m => `${m.nombre.toLowerCase()} (${m.hechas}/${m.esperadas})`).join(', ')}.` });
  }
  for (const m of musculos.filter(m => m.prio && !m.esperadas)) {
    sug.push({ tipo: 'warn', txt: `${m.nombre} es prioritario pero tu rutina no lo incluye. Agrega 2–3 ejercicios (${m.rango[0]}–${m.rango[1]} series por semana).` });
  }
  for (const m of musculos.filter(m => m.prio && m.esperadas && m.esperadas < m.rango[0])) {
    const faltan = m.rango[0] - m.esperadas;
    sug.push({ tipo: 'info', txt: `Tu rutina planea ${m.esperadas} series de ${m.nombre.toLowerCase()} por semana y es prioritario (recomendado ${m.rango[0]}–${m.rango[1]}). `
      + (faltan > 4 ? `Añade otro ejercicio de ${m.nombre.toLowerCase()} o entrénalo en 2 días distintos (+${faltan} series).` : `Súmale ${faltan} ${faltan === 1 ? 'serie' : 'series'} repartidas en sus sesiones.`) });
  }
  const alto = musculos.filter(m => m.estado === 'alto');
  if (alto.length) sug.push({ tipo: 'info', txt: `Volumen alto en ${alto.map(m => `${m.nombre.toLowerCase()} (${m.hechas})`).join(', ')}: si notas fatiga o dolor articular, recorta 2–3 series.` });

  if ((motivos.tiempo || 0) >= 2) sug.push({ tipo: 'info', txt: `${motivos.tiempo} ejercicios quedaron por falta de tiempo: usa el cronómetro de descanso, prueba superseries en accesorios o empieza por los compuestos.` });
  if (motivos.molestia) sug.push({ tipo: 'warn', txt: `Marcaste ${motivos.molestia} ${motivos.molestia === 1 ? 'ejercicio' : 'ejercicios'} por molestia o dolor: baja la carga o cambia la variante; si persiste, consulta a un profesional.` });
  if (motivos.equipo >= 2) sug.push({ tipo: 'info', txt: 'Varias veces la máquina estaba ocupada: ten una alternativa con mancuernas para cada ejercicio (botón Reemplazar).' });
  if (estancados.size) sug.push({ tipo: 'info', txt: `Estancados: ${[...estancados].join(', ')}. Cambia el rango de reps o la variante unas semanas, y revisa sueño y proteína.` });
  if (bajaronN.size >= 3) sug.push({ tipo: 'warn', txt: `Bajó el rendimiento en ${bajaronN.size} ejercicios: puede ser fatiga acumulada; considera una semana de descarga (−30 % de series).` });
  if (subir.size) sug.push({ tipo: 'ok', txt: `Para la próxima semana sube peso en: ${[...subir].join(', ')}.` });
  if (records) sug.push({ tipo: 'ok', txt: `Lograste ${records} ${records === 1 ? 'récord' : 'récords'} de fuerza 🏆.` });

  return {
    lunes, label: weekRangeLabel(lunes), enCurso, quedan, goal, ...t,
    previa: { ...tp, dVol: pctChange(t.volumen, tp.volumen), dSeries: pctChange(t.series, tp.series) },
    musculos, planificados, omitidos, motivos,
    progreso: { mejoraron, bajaron, records },
    score, veredicto, sugerencias: sug.slice(0, 8),
  };
}
