// Racha de gym: semanas consecutivas (lunes a domingo) en las que se cumple la meta de días.
import { addDays, diffDays } from '../core/ui.js';

/** Lunes de la semana de una fecha YYYY-MM-DD. */
export const weekStart = iso => addDays(iso, -((new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7));

/** Meta semanal: días de la rutina; si no hay rutina, los días de entrenamiento del perfil. */
export function weeklyGoal(routine, profile) {
  const g = routine?.dias?.length || +profile?.dias_entrenamiento || 3;
  return Math.min(Math.max(g, 1), 7);
}

/**
 * @param workouts sesiones registradas ({ fecha, dia_nombre })
 * @param goal     días por semana a cumplir
 * @param hoy      fecha actual YYYY-MM-DD
 */
export function gymStreak(workouts, goal, hoy) {
  const byDay = {};
  for (const w of workouts) {
    if (!w?.fecha) continue;
    (byDay[w.fecha] ||= []).push(w.dia_nombre || 'Entreno');
  }
  const countWeek = ws => Array.from({ length: 7 }, (_, i) => addDays(ws, i)).filter(d => byDay[d]).length;

  const cur = weekStart(hoy);
  const fechas = Object.keys(byDay).filter(d => d <= hoy).sort();
  const first = fechas.length ? weekStart(fechas[0]) : null;

  // Semana actual: cuenta si ya se cumplió; si no, aún está en curso y no rompe la racha.
  const actual = countWeek(cur);
  let racha = actual >= goal ? 1 : 0;
  for (let ws = addDays(cur, -7); first && ws >= first && countWeek(ws) >= goal; ws = addDays(ws, -7)) racha++;

  let mejor = 0, run = 0;
  for (let ws = first; ws && ws <= cur; ws = addDays(ws, 7)) {
    if (countWeek(ws) >= goal) mejor = Math.max(mejor, ++run);
    else if (ws !== cur) run = 0;
  }

  const restantes = 7 - diffDays(hoy, cur);            // días que quedan incluyendo hoy
  const disponibles = restantes - (byDay[hoy] ? 1 : 0); // días donde aún se puede sumar
  const faltan = Math.max(goal - actual, 0);

  return {
    meta: goal, actual, racha, mejor, faltan,
    cumplida: faltan === 0,
    enRiesgo: faltan > 0 && faltan > disponibles,
    restantes,
    dias: Array.from({ length: 7 }, (_, i) => {
      const fecha = addDays(cur, i);
      return { fecha, sesiones: byDay[fecha] || [], hoy: fecha === hoy, futuro: fecha > hoy };
    }),
    historial: Array.from({ length: 8 }, (_, i) => { // 8 semanas anteriores a la actual
      const inicio = addDays(cur, -7 * (8 - i));
      const c = countWeek(inicio);
      return { inicio, dias: c, ok: c >= goal, antes: !first || inicio < first };
    }),
  };
}
