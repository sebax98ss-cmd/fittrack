// Agregaciones sobre los datos del usuario (dashboard, vistas y análisis IA).
import { db } from '../core/db.js';
import { addDays, diffDays, kgToUnit, r1 } from '../core/ui.js';
import { computePlan, e1rm, expectedWeight, GRUPOS, LESIONES, OBJETIVOS } from './calc.js';
import { exerciseById } from './routines.js';

// ---------- alimentos ----------
let BASE_FOODS = [];
export async function loadFoods() {
  if (!BASE_FOODS.length) BASE_FOODS = await (await fetch('seed/foods.json')).json();
  return BASE_FOODS;
}
export async function allFoods(uid) {
  const custom = (await db.listItems(uid, 'foods_custom')).map(f => ({ ...f, custom: true }));
  return [...BASE_FOODS, ...custom].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

// ---------- progreso ----------
const byFecha = (a, b) => (a.fecha + (a.creado || '')).localeCompare(b.fecha + (b.creado || ''));
export async function progressSorted(uid) { return (await db.listItems(uid, 'progress')).sort(byFecha); }

function latest(entries, getter) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const v = getter(entries[i]);
    if (v !== null && v !== undefined) return v;
  }
  return null;
}

export async function planFor(user, todayIso) {
  const prog = await progressSorted(user.id);
  const peso = latest(prog, e => e.peso) || user.profile.peso_kg;
  const grasa = latest(prog, e => e.bio?.grasa_pct);
  return computePlan(user.profile, todayIso, peso, grasa);
}

// ---------- nutrición ----------
export function dayTotals(meals) {
  const t = { kcal: 0, proteina: 0, carbos: 0, grasa: 0 };
  meals.forEach(m => Object.keys(t).forEach(k => { t[k] += +m[k] || 0; }));
  Object.keys(t).forEach(k => { t[k] = r1(t[k]); });
  return t;
}

/** Cumple = kcal dentro de ±10 % y proteína ≥ 90 % de la meta. */
export function compliance(t, plan) {
  const kcal_ok = Math.abs(t.kcal - plan.kcal_objetivo) <= 0.10 * plan.kcal_objetivo;
  const proteina_ok = t.proteina >= 0.9 * plan.proteina_g;
  return { kcal_ok, proteina_ok, cumple: kcal_ok && proteina_ok, kcal_restantes: Math.round(plan.kcal_objetivo - t.kcal) };
}

export async function mealsByDate(uid) {
  const out = {};
  (await db.listItems(uid, 'meals')).forEach(m => { (out[m.fecha] ||= []).push(m); });
  return out;
}

export async function nutritionHistory(uid, plan, todayIso, days = 14) {
  const byDate = await mealsByDate(uid);
  return Array.from({ length: days }, (_, i) => {
    const fecha = addDays(todayIso, -i);
    const meals = byDate[fecha] || [];
    const tot = dayTotals(meals);
    return { fecha, registros: meals.length, ...tot, ...(meals.length ? compliance(tot, plan) : { cumple: null }) };
  });
}

// ---------- entrenamiento ----------
export const exerciseKey = ex => ex.ejercicio_id || 'custom:' + ex.nombre.trim().toLowerCase();
export async function workoutsSorted(uid) { return (await db.listItems(uid, 'workouts')).sort(byFecha); }

/** Por ejercicio: sesiones con peso máximo, mejor 1RM estimado y volumen. */
export async function exerciseHistory(uid) {
  const hist = {};
  for (const w of await workoutsSorted(uid)) {
    for (const ex of w.ejercicios) {
      const series = ex.series.filter(s => s.reps);
      if (!series.length) continue;
      const key = exerciseKey(ex);
      const item = (hist[key] ||= { key, nombre: ex.nombre, grupo: ex.grupo || '', sesiones: [] });
      item.sesiones.push({
        fecha: w.fecha,
        max_peso: Math.max(...series.map(s => s.peso || 0)),
        mejor_e1rm: r1(Math.max(...series.map(s => e1rm(s.peso || 0, s.reps)))),
        volumen: Math.round(series.reduce((a, s) => a + (s.peso || 0) * s.reps, 0)),
        series,
      });
    }
  }
  return hist;
}

export async function lastPerformance(uid) {
  const h = await exerciseHistory(uid);
  return Object.fromEntries(Object.entries(h).map(([k, v]) => [k, v.sesiones.at(-1)]));
}

/** Doble progresión: todas las series en el tope de reps -> subir peso. */
/** Los pesos se guardan siempre en kg; `unit` solo afecta a cómo se muestra el consejo. */
export function progressionHint(rex, last, unit = 'kg') {
  if (!last) return null;
  const lib = exerciseById(rex.ejercicio_id);
  const inferior = lib && lib.carga === 'inferior';
  const inc = unit === 'lb' ? (inferior ? 10 : 5) : (inferior ? 5 : 2.5);
  const peso = Math.round(kgToUnit(last.max_peso, unit) * 10) / 10;
  const fmt = v => `${Math.round(v * 10) / 10} ${unit}`;
  if (last.series.length >= rex.series && last.series.every(s => s.reps >= rex.reps_max)) return `Sube a ${fmt(peso + inc)}`;
  if (last.series.some(s => s.reps < rex.reps_min)) return `Mantén ${fmt(peso)} y completa el rango`;
  return `Mantén ${fmt(peso)} y suma 1 rep`;
}

export async function nextRoutineDay(routine, uid) {
  if (!routine?.dias?.length) return 0;
  const ws = (await workoutsSorted(uid)).filter(w => w.dia_index !== null && w.dia_index !== undefined);
  return ws.length ? (ws.at(-1).dia_index + 1) % routine.dias.length : 0;
}

// ---------- resumen completo para la IA ----------
export async function buildSummary(user, todayIso) {
  const uid = user.id, p = user.profile;
  const plan = await planFor(user, todayIso);

  // nutrición 14 días
  const hist = await nutritionHistory(uid, plan, todayIso, 14);
  const logged = hist.filter(d => d.registros);
  const nutr = { dias_registrados_de_14: logged.length };
  if (logged.length) {
    const avg = k => Math.round(logged.reduce((a, d) => a + d[k], 0) / logged.length);
    Object.assign(nutr, {
      promedio_kcal: avg('kcal'), promedio_proteina_g: avg('proteina'), promedio_carbos_g: avg('carbos'),
      promedio_grasa_g: avg('grasa'), dias_que_cumplen: logged.filter(d => d.cumple).length,
      dias_proteina_ok: logged.filter(d => d.proteina_ok).length,
    });
    const desde = addDays(todayIso, -14), freq = {};
    (await db.listItems(uid, 'meals')).filter(m => m.fecha >= desde).forEach(m => { freq[m.nombre] = (freq[m.nombre] || 0) + 1; });
    nutr.alimentos_frecuentes = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]);
  }

  // composición corporal
  const prog = await progressSorted(uid);
  const corp = { registros: prog.length };
  const pesos = prog.filter(e => e.peso);
  if (pesos.length) {
    corp.peso_inicial = pesos[0].peso;
    corp.peso_actual = pesos.at(-1).peso;
    corp.peso_esperado_hoy_segun_plan = r1(expectedWeight(p, todayIso));
    const ult = pesos.filter(e => e.fecha >= addDays(todayIso, -30));
    if (ult.length >= 2) {
      const dias = diffDays(ult.at(-1).fecha, ult[0].fecha) || 1;
      corp.ritmo_ultimos_30d_kg_semana = Math.round((ult.at(-1).peso - ult[0].peso) / dias * 7 * 100) / 100;
    }
  }
  for (const k of ['medidas', 'bio']) {
    const con = prog.filter(e => e[k] && Object.keys(e[k]).length);
    if (con.length) { corp[`${k}_inicial`] = con[0][k]; corp[`${k}_actual`] = con.at(-1)[k]; }
  }

  // entrenamiento 4 semanas
  const desde = addDays(todayIso, -28);
  const ws = (await workoutsSorted(uid)).filter(w => w.fecha >= desde);
  const seriesGrupo = {};
  ws.forEach(w => w.ejercicios.forEach(ex => {
    const g = GRUPOS[ex.grupo] || 'Otro';
    seriesGrupo[g] = (seriesGrupo[g] || 0) + ex.series.filter(s => s.reps).length;
  }));
  const ejercicios = Object.values(await exerciseHistory(uid)).map(it => {
    const s = it.sesiones;
    const e = { ejercicio: it.nombre, sesiones: s.length, e1rm_inicial: s[0].mejor_e1rm, e1rm_actual: s.at(-1).mejor_e1rm,
      peso_max_actual: s.at(-1).max_peso, ultima_fecha: s.at(-1).fecha };
    if (s.length >= 4) e.estancado = Math.max(...s.slice(-3).map(x => x.mejor_e1rm)) <= s.at(-4).mejor_e1rm;
    return e;
  }).slice(0, 30);

  return {
    fecha_analisis: todayIso,
    perfil: {
      sexo: p.sexo, edad: plan.edad, estatura_cm: p.estatura_cm, objetivo: OBJETIVOS[p.objetivo],
      peso_inicio_plan: p.peso_kg, peso_deseado: p.peso_deseado_kg, semanas_objetivo: p.semanas_objetivo,
      fecha_inicio: p.fecha_inicio, nivel_actividad: p.nivel_actividad, experiencia: p.experiencia,
      lesiones: (p.lesiones || []).map(l => LESIONES[l]), detalle_lesiones: p.lesiones_detalle || '',
      grupos_prioritarios: (p.grupos_prioritarios || []).map(g => GRUPOS[g]),
      deporte: p.practica_deporte ? `${p.deporte} (${p.deporte_dias} d/sem)` : 'No',
    },
    plan: Object.fromEntries(['tmb', 'tdee', 'ajuste_diario', 'kcal_objetivo', 'proteina_g', 'carbos_g', 'grasa_g',
      'ritmo_kg_semana', 'advertencias', 'imc'].map(k => [k, plan[k]])),
    nutricion_14_dias: nutr,
    composicion_corporal: corp,
    entrenamiento: {
      sesiones_ultimas_4_semanas: ws.length, frecuencia_planeada_semana: p.dias_entrenamiento,
      series_por_grupo_ultimas_4_semanas: seriesGrupo, ejercicios,
    },
  };
}
