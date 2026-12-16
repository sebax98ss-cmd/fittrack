// Resumen semanal de nutrición (lunes a domingo): días que cumplieron calorías y macros,
// días con excesos (y qué los causó), patrones y sugerencias de ajuste.
import { addDays } from '../core/ui.js';
import { compliance, dayTotals, MEAL_SHARES } from './analytics.js';

const KCAL_POR_KG = 7700;
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MACROS = [
  { k: 'kcal', nombre: 'Calorías', u: 'kcal', peso: 0.4 },
  { k: 'proteina', nombre: 'Proteína', u: 'g', peso: 0.3 },
  { k: 'carbos', nombre: 'Carbohidratos', u: 'g', peso: 0.15 },
  { k: 'grasa', nombre: 'Grasa', u: 'g', peso: 0.15 },
];

const dow = iso => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const dayLabel = iso => `${DIAS[dow(iso)]} ${+iso.slice(8)} ${MESES[+iso.slice(5, 7) - 1]}`;
const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const sum = a => a.reduce((x, y) => x + y, 0);

/** Rango aceptable de cada métrica (mismos criterios que `compliance`). */
function ranges(plan) {
  const r = plan.macros || {};
  return {
    kcal: { min: r.kcal_min || plan.kcal_objetivo * 0.9, ideal: r.kcal_ideal || plan.kcal_objetivo, max: r.kcal_max || plan.kcal_objetivo * 1.1 },
    proteina: { min: r.proteina_min || plan.proteina_g * 0.9, ideal: r.proteina_ideal || plan.proteina_g, max: r.proteina_max || plan.proteina_g * 1.3 },
    carbos: { min: r.carbos_min || 0, ideal: r.carbos_ideal || plan.carbos_g, max: r.carbos_max || plan.carbos_g * 1.4 },
    grasa: { min: r.grasa_min || 0, ideal: r.grasa_ideal || plan.grasa_g, max: r.grasa_max || plan.grasa_g * 1.4 },
  };
}

/**
 * @param byDate  { 'YYYY-MM-DD': [comidas] }
 * @param plan    plan nutricional (computePlan)
 * @param lunes   lunes de la semana
 * @param hoy     fecha actual
 * @param objetivo 'perdida_grasa' | 'aumento_musculo'
 */
export function nutritionWeek({ byDate, plan, lunes, hoy, objetivo }) {
  const R = ranges(plan);
  const enCurso = hoy >= lunes && hoy <= addDays(lunes, 6);

  const dias = Array.from({ length: 7 }, (_, i) => {
    const fecha = addDays(lunes, i);
    const meals = byDate[fecha] || [];
    const t = dayTotals(meals);
    const futuro = fecha > hoy;
    const base = { fecha, label: dayLabel(fecha), futuro, hoy: fecha === hoy, registros: meals.length, ...t };
    if (!meals.length) return { ...base, estado: futuro ? 'futuro' : 'sin' };
    const c = compliance(t, plan);
    const porTipo = {};
    meals.forEach(m => { porTipo[m.tipo_comida || 'Otro'] = (porTipo[m.tipo_comida || 'Otro'] || 0) + (+m.kcal || 0); });
    return {
      ...base, ...c,
      estado: c.cumple ? 'ok' : 'no',
      exceso: Math.round(t.kcal - R.kcal.max),      // > 0 = se pasó del máximo
      deficitExtra: Math.round(R.kcal.min - t.kcal), // > 0 = se quedó por debajo del mínimo
      top: [...meals].sort((a, b) => (+b.kcal || 0) - (+a.kcal || 0)).slice(0, 3).map(m => ({ nombre: m.nombre, kcal: Math.round(+m.kcal || 0), tipo: m.tipo_comida })),
      porTipo,
      incompleto: fecha === hoy, // hoy aún puede cambiar
    };
  });

  // Días evaluables: con registros y que ya terminaron (hoy cuenta si ya pasa del máximo)
  const reg = dias.filter(d => d.registros && (!d.incompleto || d.exceso > 0));
  const transcurridos = dias.filter(d => !d.futuro && !(d.hoy && !d.registros)).length;

  // ---- cumplimiento por métrica ----
  const metricas = MACROS.map(m => {
    const ok = reg.filter(d => d[`${m.k}_ok`]).length;
    const altos = reg.filter(d => d[m.k] > R[m.k].max).length;
    const bajos = reg.filter(d => d[m.k] < R[m.k].min).length;
    return { ...m, ok, altos, bajos, total: reg.length, promedio: Math.round(avg(reg.map(d => d[m.k]))), rango: R[m.k] };
  });
  const cumplidos = reg.filter(d => d.cumple).length;

  // ---- balance de la semana ----
  const balance = Math.round(sum(reg.map(d => d.kcal - R.kcal.ideal))); // + = por encima del objetivo
  const kgEq = Math.round((balance / KCAL_POR_KG) * 100) / 100;

  // ---- excesos y patrones ----
  const excesos = reg.filter(d => d.exceso > 0).sort((a, b) => b.exceso - a.exceso);
  const bajos = reg.filter(d => d.deficitExtra > 0);
  const finde = reg.filter(d => [0, 6].includes(dow(d.fecha)));
  const entre = reg.filter(d => ![0, 6].includes(dow(d.fecha)));
  const difFinde = finde.length && entre.length ? Math.round(avg(finde.map(d => d.kcal)) - avg(entre.map(d => d.kcal))) : 0;

  const tipoTot = {};
  reg.forEach(d => Object.entries(d.porTipo).forEach(([t, k]) => { tipoTot[t] = (tipoTot[t] || 0) + k; }));
  const kcalTot = sum(Object.values(tipoTot)) || 1;
  const distribucion = Object.entries(tipoTot)
    .map(([tipo, k]) => ({ tipo, pct: Math.round((100 * k) / kcalTot), ideal: MEAL_SHARES[tipo] || null }))
    .sort((a, b) => b.pct - a.pct);

  // Alimentos que más calorías aportaron en la semana
  const foodTot = {};
  for (const d of reg) for (const m of byDate[d.fecha] || []) {
    const k = (m.nombre || '').trim();
    if (!k) continue;
    const f = (foodTot[k] ||= { nombre: k, kcal: 0, grasa: 0, veces: 0 });
    f.kcal += +m.kcal || 0; f.grasa += +m.grasa || 0; f.veces++;
  }
  const topFoods = Object.values(foodTot).sort((a, b) => b.kcal - a.kcal).slice(0, 5).map(f => ({ ...f, kcal: Math.round(f.kcal), grasa: Math.round(f.grasa) }));
  const topGrasa = Object.values(foodTot).sort((a, b) => b.grasa - a.grasa).slice(0, 3).filter(f => f.grasa >= 10).map(f => f.nombre);

  // ---- calificación ----
  const regScore = transcurridos ? Math.min(1, reg.length / transcurridos) : 0;
  const metScore = reg.length ? sum(metricas.map(m => m.peso * (m.ok / reg.length))) : 0;
  const score = Math.round(100 * (0.8 * metScore + 0.2 * regScore));
  const veredicto = !reg.length ? { txt: enCurso ? 'Aún sin registros esta semana' : 'Semana sin registros', cls: 'text-secondary', icon: 'bi-dash-circle' }
    : score >= 85 ? { txt: 'Excelente semana', cls: 'text-accent', icon: 'bi-trophy-fill' }
    : score >= 70 ? { txt: 'Buena semana', cls: 'text-accent', icon: 'bi-hand-thumbs-up-fill' }
    : score >= 50 ? { txt: 'Semana regular', cls: 'text-warning', icon: 'bi-exclamation-circle-fill' }
    : { txt: 'Semana floja', cls: 'text-danger', icon: 'bi-arrow-down-circle-fill' };

  // ---- sugerencias ----
  const sug = [];
  const M = Object.fromEntries(metricas.map(m => [m.k, m]));
  const perdida = objetivo === 'perdida_grasa';
  const sinReg = transcurridos - dias.filter(d => d.registros && !d.futuro).length;
  if (reg.length && sinReg > 0) sug.push({ tipo: 'info', txt: `${sinReg} ${sinReg === 1 ? 'día quedó' : 'días quedaron'} sin registrar: sin esos datos el análisis es parcial. Registrar todo, incluso los días "malos", es lo que más ayuda.` });
  if (reg.length && cumplidos === reg.length) sug.push({ tipo: 'ok', txt: `Cumpliste calorías y macros los ${reg.length} días registrados. ¡Sigue así!` });

  if (excesos.length) {
    const peor = excesos[0];
    sug.push({ tipo: 'warn', txt: `Te pasaste de calorías ${excesos.length} ${excesos.length === 1 ? 'día' : 'días'}. El mayor fue el ${peor.label} (+${peor.exceso} kcal sobre el máximo), sobre todo por ${peor.top.slice(0, 2).map(f => `${f.nombre} (${f.kcal} kcal)`).join(' y ')}.` });
  }
  if (difFinde > 300) sug.push({ tipo: 'warn', txt: `El fin de semana comes en promedio ${difFinde} kcal más que entre semana. Planifica esas comidas con anticipación o guarda ~${Math.round((difFinde * 2) / 5 / 50) * 50} kcal por día entre semana para compensar.` });
  if (M.kcal.bajos >= 2) {
    sug.push({ tipo: perdida ? 'info' : 'warn', txt: perdida
      ? `${M.kcal.bajos} días quedaste por debajo del mínimo de calorías (${Math.round(M.kcal.rango.min)}). Comer muy poco aumenta el hambre y los atracones después; acércate al objetivo.`
      : `${M.kcal.bajos} días no llegaste al mínimo de calorías (${Math.round(M.kcal.rango.min)}). Para ganar músculo necesitas el superávit: suma un snack con carbohidrato y proteína.` });
  }
  if (M.proteina.total && M.proteina.ok < M.proteina.total * 0.7) {
    const falta = Math.round(M.proteina.rango.min - M.proteina.promedio);
    sug.push({ tipo: 'warn', txt: falta > 0
      ? `Proteína baja: promedias ${M.proteina.promedio} g y tu mínimo es ${Math.round(M.proteina.rango.min)} g (faltan ~${falta} g/día). Agrega una porción en cada comida: huevo, pollo, atún, yogur griego o queso bajo en grasa.`
      : `La proteína se salió del rango ${M.proteina.total - M.proteina.ok} días. Repártela en 3–4 comidas de 30–40 g.` });
  }
  if (M.grasa.altos >= 2) sug.push({ tipo: 'warn', txt: `Grasa por encima del máximo (${Math.round(M.grasa.rango.max)} g) ${M.grasa.altos} días.${topGrasa.length ? ` Lo que más aportó: ${topGrasa.join(', ')}.` : ''} Revisa frituras, embutidos, salsas y aceite al cocinar.` });
  if (M.carbos.altos >= 2) sug.push({ tipo: 'info', txt: `Carbohidratos por encima del máximo ${M.carbos.altos} días: reduce porciones de arroz, pan, arepa o bebidas azucaradas, o cambia una por verduras.` });
  if (M.carbos.bajos >= 2 && !perdida) sug.push({ tipo: 'info', txt: `Carbohidratos bajos ${M.carbos.bajos} días: son tu combustible para entrenar; agrega avena, arroz, papa o fruta antes del gym.` });

  const desbalance = distribucion.find(x => x.ideal && x.pct > x.ideal + 15);
  if (desbalance) sug.push({ tipo: 'info', txt: `${desbalance.tipo} concentra el ${desbalance.pct}% de tus calorías (lo recomendado es ~${desbalance.ideal}%). Pasa parte a las comidas anteriores para llegar con menos hambre.` });

  if (reg.length >= 3 && Math.abs(balance) > 1000) {
    sug.push({ tipo: (balance > 0) === perdida ? 'warn' : 'info', txt: balance > 0
      ? `En la semana comiste ${balance.toLocaleString('es')} kcal por encima de tu objetivo (≈ ${kgEq} kg de diferencia en tu plan).`
      : `En la semana comiste ${Math.abs(balance).toLocaleString('es')} kcal por debajo de tu objetivo (≈ ${Math.abs(kgEq)} kg).${perdida ? ' Va a favor del déficit, pero no lo exageres.' : ' Te frena la ganancia de músculo.'}` });
  }

  return {
    lunes, enCurso, dias, registrados: reg.length, transcurridos, cumplidos,
    metricas, balance, kgEq, excesos, bajos, difFinde, distribucion, topFoods,
    score, veredicto, sugerencias: sug.slice(0, 8), rangos: R,
  };
}
