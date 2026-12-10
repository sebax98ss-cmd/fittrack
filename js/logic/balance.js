// Balance energético del plan de pérdida de grasa: cuánto déficit pide la meta y cuánto se ha logrado,
// separando el déficit por alimentación y las calorías quemadas con actividad física registrada.
//
// Gasto de un día = gasto base sin ejercicio (TMB × 1,2) + ejercicio registrado (gym + deportes).
// Déficit del día = gasto − calorías consumidas.
// Se usa TMB × 1,2 y no el gasto con factor de actividad del perfil para no contar el ejercicio dos veces.
import { db } from '../core/db.js';
import { addDays, diffDays } from '../core/ui.js';
import { mealsByDate, workoutsSorted } from './analytics.js';
import { KCAL_POR_KG } from './calc.js';
import { activitiesSorted, currentWeight, sportKcal, workoutKcal } from './activity.js';

const BASE_FACTOR = 1.2;

export async function planBalance(user, plan, hoy) {
  const p = user.profile;
  if (p.objetivo !== 'perdida_grasa') return { motivo: 'Tu objetivo actual no es pérdida de grasa, así que no hay un déficit que acumular.' };
  const kgMeta = (+p.peso_kg || 0) - (+p.peso_deseado_kg || 0);
  const semanas = Math.max(parseInt(p.semanas_objetivo, 10) || 1, 1);
  if (kgMeta <= 0) return { motivo: 'Tu peso deseado no es menor que tu peso inicial. Revísalo en tu perfil.' };
  // Perfiles antiguos sin fecha de inicio: se usa la fecha de creación de la cuenta.
  const fechaInicio = /^\d{4}-\d{2}-\d{2}$/.test(p.fecha_inicio || '') ? p.fecha_inicio
    : (user.created_at || '').slice(0, 10) || hoy;
  if (!plan?.tmb) return { motivo: 'No se pudo calcular tu TMB. Completa tu perfil.' };

  const [byDate, ws, acts, kg, routine] = await Promise.all([
    mealsByDate(user.id), workoutsSorted(user.id), activitiesSorted(user.id), currentWeight(user), db.getDoc(user.id, 'routine'),
  ]);

  // Ejercicio por día
  const ex = {};
  ws.forEach(w => { ex[w.fecha] = (ex[w.fecha] || 0) + workoutKcal(w, kg, routine).kcal; });
  acts.forEach(a => { ex[a.fecha] = (ex[a.fecha] || 0) + sportKcal(a, kg); });

  const base = Math.round(plan.tmb * BASE_FACTOR);
  const metaTotal = Math.round(kgMeta * KCAL_POR_KG);
  const dias = semanas * 7;
  const metaDiaria = metaTotal / dias;
  const inicio = fechaInicio, fin = addDays(inicio, dias);

  const day = fecha => {
    const meals = byDate[fecha] || [];
    const consumido = meals.reduce((a, m) => a + (+m.kcal || 0), 0);
    const ejercicio = ex[fecha] || 0;
    const registrado = meals.length > 0;
    // Sin comidas registradas no se puede saber el déficit por alimentación: solo cuenta el ejercicio.
    const dieta = registrado ? base - consumido : 0;
    return { fecha, consumido: Math.round(consumido), ejercicio, dieta: Math.round(dieta), total: Math.round(dieta + ejercicio), registrado };
  };

  // Días cerrados del plan (desde el inicio hasta ayer). Hoy va aparte porque está en curso.
  const transcurridos = Math.min(Math.max(diffDays(hoy, inicio), 0), dias);
  const cerrados = Array.from({ length: transcurridos }, (_, i) => day(addDays(inicio, i)));
  const acum = cerrados.reduce((a, d) => ({ dieta: a.dieta + d.dieta, ejercicio: a.ejercicio + d.ejercicio }), { dieta: 0, ejercicio: 0 });
  acum.total = acum.dieta + acum.ejercicio;
  const conRegistro = cerrados.filter(d => d.registrado);
  const esperado = Math.round(metaDiaria * transcurridos);

  // Semanas del plan (bloques de 7 días desde la fecha de inicio)
  const semanasDet = Array.from({ length: semanas }, (_, i) => {
    const desde = addDays(inicio, i * 7), hasta = addDays(desde, 6);
    const ds = cerrados.filter(d => d.fecha >= desde && d.fecha <= hasta);
    const t = ds.reduce((a, d) => ({ dieta: a.dieta + d.dieta, ejercicio: a.ejercicio + d.ejercicio }), { dieta: 0, ejercicio: 0 });
    const estado = hasta < hoy ? 'cerrada' : desde <= hoy ? 'actual' : 'futura';
    return { n: i + 1, desde, hasta, ...t, total: t.dieta + t.ejercicio, meta: Math.round(metaDiaria * 7), dias: ds.length, conRegistro: ds.filter(d => d.registrado).length, estado };
  });

  // Proyección con el promedio de los días con comidas registradas
  const promedio = conRegistro.length ? conRegistro.reduce((a, d) => a + d.total, 0) / conRegistro.length : null;
  const faltante = Math.max(metaTotal - acum.total, 0);
  const diasRestantes = Math.max(dias - transcurridos, 0);
  const proyeccion = promedio && promedio > 0 ? {
    promedio: Math.round(promedio),
    diasParaMeta: Math.ceil(faltante / promedio),
    fecha: addDays(hoy, Math.ceil(faltante / promedio)),
  } : (promedio !== null ? { promedio: Math.round(promedio), diasParaMeta: null, fecha: null } : null);

  return {
    kgMeta, semanas, dias, inicio, fin, base, factorBase: BASE_FACTOR, tmb: plan.tmb,
    metaTotal, metaDiaria: Math.round(metaDiaria), metaSemanal: Math.round(metaDiaria * 7),
    hoy: day(hoy), transcurridos, diasRestantes, acum, esperado,
    kgLogrados: Math.round(acum.total / KCAL_POR_KG * 10) / 10,
    faltante, necesarioDiario: diasRestantes ? Math.round(faltante / diasRestantes) : null,
    diasSinRegistro: cerrados.length - conRegistro.length,
    semanasDet, proyeccion,
  };
}
