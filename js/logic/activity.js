// Calorías quemadas por entrenamiento de gym y deportes, estimadas con METs.
// kcal ≈ MET × peso (kg) × horas. Valores MET aproximados del Compendium of Physical Activities.
import { db } from '../core/db.js';
import { addDays } from '../core/ui.js';
import { progressSorted, workoutsSorted } from './analytics.js';
import { weekStart } from './streak.js';

export const INTENSIDADES = [
  { key: 'amateur', label: 'Amateur', hint: 'Suave, recreativo' },
  { key: 'intermedio', label: 'Intermedio', hint: 'Ritmo constante' },
  { key: 'intenso', label: 'Intenso', hint: 'Competitivo, al máximo' },
];
const IDX = { amateur: 0, intermedio: 1, intenso: 2 };

// MET por intensidad: [amateur, intermedio, intenso]
export const SPORTS = {
  futbol: { nombre: 'Fútbol', icon: 'bi-dribbble', met: [7, 8, 10] },
  microfutbol: { nombre: 'Microfútbol / futsal', icon: 'bi-dribbble', met: [7, 8.5, 10] },
  baloncesto: { nombre: 'Baloncesto', icon: 'bi-dribbble', met: [4.5, 6.5, 8] },
  voleibol: { nombre: 'Voleibol', icon: 'bi-dribbble', met: [3, 4, 6] },
  tenis: { nombre: 'Tenis', icon: 'bi-record-circle', met: [5, 7.3, 8] },
  padel: { nombre: 'Pádel', icon: 'bi-record-circle', met: [5, 6, 7.5] },
  squash: { nombre: 'Squash', icon: 'bi-record-circle', met: [7.3, 10, 12] },
  correr: { nombre: 'Correr / trotar', icon: 'bi-person-walking', met: [7, 9.8, 11.5] },
  caminar: { nombre: 'Caminar', icon: 'bi-person-walking', met: [3, 3.8, 5] },
  senderismo: { nombre: 'Senderismo / caminata', icon: 'bi-tree', met: [5.3, 6, 7.8] },
  ciclismo: { nombre: 'Ciclismo', icon: 'bi-bicycle', met: [6, 8, 10] },
  spinning: { nombre: 'Spinning / bici estática', icon: 'bi-bicycle', met: [5.5, 7, 8.5] },
  natacion: { nombre: 'Natación', icon: 'bi-water', met: [6, 8.3, 10] },
  boxeo: { nombre: 'Boxeo / artes marciales', icon: 'bi-lightning', met: [5.5, 7.8, 10.3] },
  crossfit: { nombre: 'CrossFit / HIIT', icon: 'bi-lightning-charge', met: [6, 8, 10] },
  baile: { nombre: 'Baile / rumba', icon: 'bi-music-note-beamed', met: [4.5, 5.5, 7.8] },
  yoga: { nombre: 'Yoga / pilates', icon: 'bi-flower2', met: [2.5, 3, 4] },
  patinaje: { nombre: 'Patinaje', icon: 'bi-wind', met: [5, 7, 9.8] },
  otro: { nombre: 'Otro deporte', icon: 'bi-activity', met: [4, 6, 8] },
};

// Pesas: MET 3.5 (suave) / 5 (moderado) / 6 (vigoroso). Se usa moderado.
const MET_GYM = 5;
const SET_WORK_MIN = 0.75; // ~45 s por serie
const DEFAULT_REST_S = 90;

export const kcalFromMet = (met, kg, min) => Math.max(0, Math.round(met * kg * (min / 60)));

/** Peso actual: último registro de progreso, o el del perfil. */
export async function currentWeight(user) {
  const prog = await progressSorted(user.id);
  for (let i = prog.length - 1; i >= 0; i--) if (prog[i].peso) return +prog[i].peso;
  return +user.profile?.peso_kg || 70;
}

/**
 * Duración de una sesión de gym: la registrada; si no hay, se estima por series
 * (~45 s de trabajo + el descanso de la rutina, 90 s por defecto) más 5 min de calentamiento.
 */
export function workoutMinutes(w, routine = null) {
  if (+w.duracion_min > 0) return { min: +w.duracion_min, estimado: false };
  const rest = {};
  for (const d of routine?.dias || []) for (const e of d.ejercicios || []) rest[(e.nombre || '').toLowerCase()] = +e.descanso_s || DEFAULT_REST_S;
  const min = (w.ejercicios || []).reduce((a, e) => {
    const r = rest[(e.nombre || '').toLowerCase()] || DEFAULT_REST_S;
    return a + (e.series?.length || 0) * (SET_WORK_MIN + r / 60);
  }, 0);
  return { min: min ? Math.round(min + 5) : 0, estimado: true };
}

export function workoutKcal(w, kg, routine = null) {
  const { min, estimado } = workoutMinutes(w, routine);
  return { min, estimado, kcal: kcalFromMet(MET_GYM, kg, min) };
}

export function sportKcal(a, kg) {
  const s = SPORTS[a.deporte] || SPORTS.otro;
  return kcalFromMet(s.met[IDX[a.intensidad] ?? 1], kg, +a.minutos || 0);
}

export const activitiesSorted = async uid =>
  (await db.listItems(uid, 'activities')).sort((a, b) => (a.fecha + (a.creado || '')).localeCompare(b.fecha + (b.creado || '')));

/** Resumen de actividad física: hoy y semana actual (lunes a domingo). */
export async function activitySummary(user, hoy) {
  const [ws, acts, kg, routine] = await Promise.all([
    workoutsSorted(user.id), activitiesSorted(user.id), currentWeight(user), db.getDoc(user.id, 'routine'),
  ]);
  const items = [
    ...ws.map(w => ({ tipo: 'gym', fecha: w.fecha, nombre: w.dia_nombre || 'Entreno', icon: 'bi-trophy', ...workoutKcal(w, kg, routine) })),
    ...acts.map(a => ({ tipo: 'deporte', fecha: a.fecha, nombre: SPORTS[a.deporte]?.nombre || 'Deporte', icon: SPORTS[a.deporte]?.icon || 'bi-activity',
      intensidad: INTENSIDADES[IDX[a.intensidad] ?? 1].label, min: +a.minutos || 0, estimado: false, kcal: sportKcal(a, kg) })),
  ];
  const from = weekStart(hoy), to = addDays(from, 6);
  const today = items.filter(i => i.fecha === hoy);
  const week = items.filter(i => i.fecha >= from && i.fecha <= to);
  const sumK = l => l.reduce((a, i) => a + i.kcal, 0);
  const sumM = l => l.reduce((a, i) => a + i.min, 0);
  return {
    kg,
    hoy: { kcal: sumK(today), min: sumM(today), items: today },
    semana: { kcal: sumK(week), min: sumM(week), sesiones: week.length, desde: from, hasta: to },
  };
}
