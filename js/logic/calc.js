// Cálculos: edad, TMB, gasto total, déficit/superávit y macros.
// Déficit diario = ((peso_actual − peso_deseado) × 7700 / semanas) / 7
import { addDays, diffDays, FormError, num, text, date, csvList, today, isIsoDate, unitToKg } from '../core/ui.js';

export const KCAL_POR_KG = 7700;

export const OBJETIVOS = { perdida_grasa: 'Pérdida de grasa', aumento_musculo: 'Aumento de músculo' };
export const SEXOS = { M: 'Masculino', F: 'Femenino' };
export const ACTIVIDAD = {
  sedentario: [1.2, 'Sedentario: oficina, casi sin ejercicio'],
  ligero: [1.375, 'Ligero: 1-3 días de ejercicio/semana'],
  moderado: [1.55, 'Moderado: 3-5 días de ejercicio/semana'],
  alto: [1.725, 'Alto: 6-7 días de ejercicio/semana'],
  muy_alto: [1.9, 'Muy alto: doble sesión o trabajo físico pesado'],
};
export const EXPERIENCIA = {
  principiante: 'Principiante (< 1 año)', intermedio: 'Intermedio (1-3 años)', avanzado: 'Avanzado (> 3 años)',
};
export const LESIONES = {
  hombro: 'Hombro', codo: 'Codo', muneca: 'Muñeca', cuello: 'Cuello / cervical',
  espalda_baja: 'Espalda baja / lumbar', cadera: 'Cadera', rodilla: 'Rodilla', tobillo: 'Tobillo',
};
export const GRUPOS = {
  pecho: 'Pecho', espalda: 'Espalda', hombros: 'Hombros', biceps: 'Bíceps', triceps: 'Tríceps',
  cuadriceps: 'Cuádriceps', isquiotibiales: 'Isquiotibiales', gluteos: 'Glúteos',
  pantorrillas: 'Pantorrillas', core: 'Abdomen / core',
};

export function calcAge(birthIso, onIso) {
  const birthValid = /^\d{4}-\d{2}-\d{2}$/.test(birthIso || '');
  const onValid = /^\d{4}-\d{2}-\d{2}$/.test(onIso || '');
  if (!birthValid || !onValid) return null;
  const [by, bm, bd] = birthIso.split('-').map(Number);
  const [ty, tm, td] = onIso.split('-').map(Number);
  if ([by, bm, bd, ty, tm, td].some(Number.isNaN)) return null;
  return ty - by - ((tm < bm || (tm === bm && td < bd)) ? 1 : 0);
}

export const bmi = (peso, est) => peso / (est / 100) ** 2;

/** Mifflin-St Jeor */
export const bmrMifflin = (sexo, peso, est, edad) => 10 * peso + 6.25 * est - 5 * edad + (sexo === 'M' ? 5 : -161);

/** Katch-McArdle (con % de grasa de bioimpedancia) */
export const bmrKatch = (peso, grasaPct) => 370 + 21.6 * peso * (1 - grasaPct / 100);

/** Déficit (negativo) o superávit (positivo) diario según la fórmula del plan. */
export function dailyAdjustment(p) {
  const diff = p.peso_kg - p.peso_deseado_kg;
  const semanas = Math.max(parseInt(p.semanas_objetivo), 1);
  const diario = (Math.abs(diff) * KCAL_POR_KG / semanas) / 7;
  if (p.objetivo === 'perdida_grasa') return -diario;
  // Aumento de músculo: superávit acotado a 150-500 kcal (el músculo no se gana a 7700 kcal/kg)
  if (diff >= 0) return 250;
  return Math.min(Math.max(diario, 150), 500);
}

export function computePlan(p, onIso, pesoActual = null, grasaPct = null) {
  const peso = pesoActual || p.peso_kg;
  const edad = calcAge(p.fecha_nacimiento, onIso);
  const est = p.estatura_cm;

  const tmb = grasaPct ? bmrKatch(peso, grasaPct) : bmrMifflin(p.sexo, peso, est, edad);
  const metodo = grasaPct ? 'Katch-McArdle (con % de grasa)' : 'Mifflin-St Jeor';
  const factor = ACTIVIDAD[p.nivel_actividad][0];
  const tdee = tmb * factor;
  const ajuste = dailyAdjustment(p);
  const kcalCalc = tdee + ajuste;
  const adv = [];

  // --- límites de seguridad ---
  const piso = Math.max(tmb, p.sexo === 'M' ? 1500 : 1200);
  let kcal = kcalCalc;
  if (p.objetivo === 'perdida_grasa' && kcalCalc < piso) {
    kcal = piso;
    adv.push(`El déficit de la fórmula (${Math.round(-ajuste)} kcal/día) te dejaría en ${Math.round(kcalCalc)} kcal, ` +
      `por debajo de tu mínimo seguro (${Math.round(piso)}). Se limitó a ${Math.round(piso)} kcal. ` +
      'Considera ampliar las semanas del objetivo.');
  }
  if (p.objetivo === 'perdida_grasa' && -ajuste > 0.25 * tdee) {
    adv.push('El déficit supera el 25 % de tu gasto diario: es agresivo y aumenta el riesgo de perder músculo. Lo ideal es 15-25 %.');
  }
  const ritmo = ajuste * 7 / KCAL_POR_KG;
  if (p.objetivo === 'perdida_grasa' && Math.abs(ritmo) > 0.01 * peso) {
    adv.push(`El ritmo planeado (${Math.abs(ritmo).toFixed(2)} kg/semana) supera el 1 % de tu peso por semana.`);
  }

  // --- macros: mínimo aceptable, ideal y máximo aceptable ---
  const imc = bmi(peso, est);
  const pesoRef = imc >= 30 ? p.peso_deseado_kg : peso;

  const objetivoPerdida = p.objetivo === 'perdida_grasa';
  const proteinaIdeal = (objetivoPerdida ? 2.2 : 2.0) * pesoRef;
  const proteinaMin = 1.6 * pesoRef;
  const proteinaMax = (objetivoPerdida ? 2.6 : 2.2) * pesoRef;

  const grasaIdeal = Math.max(0.8 * pesoRef, 0.20 * kcal / 9);
  const grasaMin = 0.6 * pesoRef;
  const grasaMax = Math.min(1.2 * pesoRef, 0.35 * kcal / 9);

  const proteina = proteinaIdeal;
  const grasa = Math.min(grasaIdeal, grasaMax);
  const carbos = Math.max((kcal - proteina * 4 - grasa * 9) / 4, 0);
  const carbosMin = Math.max(1.5 * pesoRef, 0.25 * kcal / 4);
  const carbosMax = Math.min(0.65 * kcal / 4, (kcal - proteinaMin * 4 - grasaMin * 9) / 4);

  const kcalMin = Math.round(kcal * (objetivoPerdida ? 0.90 : 0.95));
  const kcalMax = Math.round(kcal * (objetivoPerdida ? 1.05 : 1.10));

  const macros = {
    kcal_min: kcalMin, kcal_ideal: Math.round(kcal), kcal_max: kcalMax,
    proteina_min: Math.round(proteinaMin), proteina_ideal: Math.round(proteina), proteina_max: Math.round(proteinaMax),
    grasa_min: Math.round(grasaMin), grasa_ideal: Math.round(grasa), grasa_max: Math.round(grasaMax),
    carbos_min: Math.round(carbosMin), carbos_ideal: Math.round(carbos),
    carbos_max: Math.max(Math.round(carbosMin), Math.round(carbosMax)),
  };

  return {
    edad, peso_usado: Math.round(peso * 10) / 10, imc: Math.round(imc * 10) / 10, metodo_tmb: metodo,
    tmb: Math.round(tmb), factor_actividad: factor, tdee: Math.round(tdee),
    ajuste_diario: Math.round(ajuste), kcal_calculadas: Math.round(kcalCalc), kcal_objetivo: Math.round(kcal),
    proteina_g: Math.round(proteina), grasa_g: Math.round(grasa), carbos_g: Math.round(carbos),
    ritmo_kg_semana: Math.round(ritmo * 100) / 100,
    fecha_inicio: p.fecha_inicio, fecha_objetivo: addDays(p.fecha_inicio, parseInt(p.semanas_objetivo) * 7),
    advertencias: adv, macros,
  };
}

/** Peso esperado en una fecha si se sigue el plan linealmente. */
export function expectedWeight(p, onIso) {
  const semanas = Math.max(parseInt(p.semanas_objetivo), 1);
  const avance = Math.min(Math.max(diffDays(onIso, p.fecha_inicio) / (semanas * 7), 0), 1);
  return p.peso_kg + (p.peso_deseado_kg - p.peso_kg) * avance;
}

/** 1RM estimado (Epley). */
export const e1rm = (peso, reps) => (!peso || !reps ? 0 : reps === 1 ? peso : peso * (1 + reps / 30));

/** Valida el formulario de perfil (registro y edición). */
export function profileFromForm(fd, existing = null) {
  const p = {};
  p.nombre = text(fd, 'nombre', 'el nombre', { max: 80 });
  p.sexo = fd.get('sexo');
  if (!(p.sexo in SEXOS)) throw new FormError('Selecciona el sexo (se usa para la tasa metabólica).');
  p.fecha_nacimiento = date(fd, 'fecha_nacimiento', 'fecha de nacimiento');
  const edad = calcAge(p.fecha_nacimiento, today());
  if (edad < 16 || edad > 100) throw new FormError('La app está pensada para personas entre 16 y 100 años.');
  p.estatura_cm = num(fd, 'estatura_cm', 'la estatura (cm)', { min: 120, max: 230 });
  p.unidad_peso = fd.get('unidad_peso') === 'lb' ? 'lb' : 'kg';
  const pesoInput = num(fd, 'peso_kg', `el peso (${p.unidad_peso})`, { min: p.unidad_peso === 'lb' ? 77 : 35, max: p.unidad_peso === 'lb' ? 661 : 300 });
  const pesoDeseadoInput = num(fd, 'peso_deseado_kg', `el peso deseado (${p.unidad_peso})`, { min: p.unidad_peso === 'lb' ? 77 : 35, max: p.unidad_peso === 'lb' ? 661 : 300 });
  p.peso_kg = Math.round(unitToKg(pesoInput, p.unidad_peso) * 10) / 10;
  p.peso_deseado_kg = Math.round(unitToKg(pesoDeseadoInput, p.unidad_peso) * 10) / 10;
  p.objetivo = fd.get('objetivo');
  if (!(p.objetivo in OBJETIVOS)) throw new FormError('Selecciona un objetivo.');
  if (p.objetivo === 'perdida_grasa' && p.peso_deseado_kg >= p.peso_kg) throw new FormError('Para pérdida de grasa el peso deseado debe ser menor al actual.');
  if (p.objetivo === 'aumento_musculo' && p.peso_deseado_kg < p.peso_kg) throw new FormError('Para aumento de músculo el peso deseado debe ser igual o mayor al actual.');
  p.semanas_objetivo = num(fd, 'semanas_objetivo', 'las semanas para lograr el objetivo', { min: 2, max: 104, int: true });
  p.nivel_actividad = fd.get('nivel_actividad');
  if (!(p.nivel_actividad in ACTIVIDAD)) throw new FormError('Selecciona tu nivel de actividad.');
  p.experiencia = fd.get('experiencia') in EXPERIENCIA ? fd.get('experiencia') : 'principiante';
  p.dias_entrenamiento = num(fd, 'dias_entrenamiento', 'los días de entrenamiento', { min: 2, max: 6, int: true });
  p.lesiones = csvList(fd, 'lesiones', LESIONES);
  p.lesiones_detalle = text(fd, 'lesiones_detalle', 'el detalle de lesiones', { required: false, max: 500 });
  p.grupos_prioritarios = csvList(fd, 'grupos_prioritarios', GRUPOS);
  if (p.grupos_prioritarios.length > 4) throw new FormError('Elige máximo 4 grupos prioritarios.');
  p.practica_deporte = fd.get('practica_deporte') === 'si';
  if (p.practica_deporte) {
    p.deporte = text(fd, 'deporte', 'qué deporte practicas', { max: 80 });
    p.deporte_dias = num(fd, 'deporte_dias', 'los días de deporte', { min: 1, max: 7, int: true });
  } else { p.deporte = ''; p.deporte_dias = 0; }
  p.fecha_inicio = existing && fd.get('reiniciar_plan') !== 'si' && isIsoDate(existing.fecha_inicio)
    ? existing.fecha_inicio
    : today();
  return p;
}
