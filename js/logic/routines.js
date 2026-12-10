// Biblioteca de ejercicios y generador de rutinas sugeridas.
import { normalize } from '../core/autocomplete.js';
import { GRUPOS, LESIONES } from './calc.js';

let LIB = [];
export async function loadLibrary() {
  if (!LIB.length) LIB = await (await fetch('seed/exercises.json')).json();
  return LIB;
}
export const library = () => LIB;
export const exerciseById = id => LIB.find(e => e.id === id) || null;
export const exerciseByName = name => { const k = normalize(name); return LIB.find(e => normalize(e.nombre) === k) || null; };
export const isSafe = (ex, lesiones) => !ex.contra.some(c => lesiones.includes(c));

const C = 'compuesto', A = 'aislamiento';
const DIAS = {
  'Full body A': [['cuadriceps', C], ['pecho', C], ['espalda', C], ['hombros', A], ['biceps', A], ['core', A]],
  'Full body B': [['isquiotibiales', C], ['espalda', C], ['hombros', C], ['gluteos', C], ['triceps', A], ['pantorrillas', A]],
  'Full body C': [['cuadriceps', C], ['pecho', C], ['espalda', C], ['isquiotibiales', A], ['hombros', A], ['core', A]],
  'Torso A': [['pecho', C], ['espalda', C], ['hombros', C], ['espalda', C], ['biceps', A], ['triceps', A]],
  'Torso B': [['espalda', C], ['pecho', C], ['hombros', A], ['pecho', A], ['triceps', A], ['biceps', A]],
  'Pierna A': [['cuadriceps', C], ['isquiotibiales', C], ['gluteos', C], ['cuadriceps', A], ['pantorrillas', A], ['core', A]],
  'Pierna B': [['isquiotibiales', C], ['cuadriceps', C], ['gluteos', A], ['isquiotibiales', A], ['pantorrillas', A], ['core', A]],
  'Empuje': [['pecho', C], ['hombros', C], ['pecho', C], ['hombros', A], ['triceps', A], ['triceps', A]],
  'Tirón': [['espalda', C], ['espalda', C], ['espalda', C], ['hombros', A], ['biceps', A], ['biceps', A]],
  'Pierna': [['cuadriceps', C], ['isquiotibiales', C], ['gluteos', C], ['cuadriceps', A], ['isquiotibiales', A], ['pantorrillas', A]],
};
const SPLITS = {
  2: ['Full body 2 días', ['Full body A', 'Full body B']],
  3: ['Full body 3 días', ['Full body A', 'Full body B', 'Full body C']],
  4: ['Torso / Pierna 4 días', ['Torso A', 'Pierna A', 'Torso B', 'Pierna B']],
  5: ['Torso / Pierna + PPL 5 días', ['Torso A', 'Pierna A', 'Empuje', 'Tirón', 'Pierna']],
  6: ['Push / Pull / Legs 6 días', ['Empuje', 'Tirón', 'Pierna', 'Empuje', 'Tirón', 'Pierna']],
};

function prescription(p, tipo) {
  const series = p.experiencia === 'avanzado' ? 4 : 3;
  const loss = p.objetivo === 'perdida_grasa';
  const reps = loss ? (tipo === C ? [8, 12] : [12, 15]) : (tipo === C ? [6, 10] : [10, 15]);
  const descanso = loss ? (tipo === C ? 90 : 60) : (tipo === C ? 120 : 75);
  return { series, reps_min: reps[0], reps_max: reps[1], descanso_s: descanso };
}

export function generateRoutine(p, fecha) {
  const lesiones = p.lesiones || [];
  const prio = p.grupos_prioritarios || [];
  const [splitName, dayNames] = SPLITS[p.dias_entrenamiento] || SPLITS[3];
  const rotation = {};
  const excluidos = [...new Set(LIB.filter(e => !isSafe(e, lesiones)).map(e => e.nombre))].sort();

  const pick = (grupo, tipo, used) => {
    for (const filtro of [e => e.tipo === tipo, () => true]) {
      const cands = LIB.filter(e => e.grupo === grupo && filtro(e) && isSafe(e, lesiones) && !used.has(e.id));
      if (cands.length) {
        const k = grupo + tipo;
        const idx = (rotation[k] || 0) % cands.length; // varía ejercicios entre días
        rotation[k] = (rotation[k] || 0) + 1;
        return cands[idx];
      }
    }
    return null;
  };

  const dias = dayNames.map(name => {
    const slots = [...DIAS[name]];
    // Grupo prioritario presente en el día -> un aislamiento extra
    prio.forEach(g => { if (slots.some(s => s[0] === g)) slots.push([g, A]); });
    const used = new Set();
    const ejercicios = [];
    for (const [grupo, tipo] of slots.slice(0, 8)) {
      const ex = pick(grupo, tipo, used);
      if (!ex) continue;
      used.add(ex.id);
      const pr = prescription(p, ex.tipo);
      if (prio.includes(grupo)) pr.series += 1;
      ejercicios.push({ ejercicio_id: ex.id, nombre: ex.nombre, grupo: ex.grupo, ...pr });
    }
    return { nombre: name, ejercicios };
  });

  const notas = [];
  notas.push(p.objetivo === 'perdida_grasa'
    ? 'Añade 20-30 min de cardio suave (caminata inclinada, bicicleta) después de entrenar o en días libres, y apunta a 8.000-10.000 pasos diarios.'
    : 'Prioriza la progresión de cargas: cuando completes todas las series en el tope del rango, sube el peso.');
  if (prio.length) notas.push(`Volumen extra (+1 serie y un ejercicio adicional) para: ${prio.map(g => GRUPOS[g]).join(', ')}.`);
  if (lesiones.length) notas.push(`Por tus lesiones (${lesiones.map(l => LESIONES[l]).join(', ')}) se excluyeron: ${excluidos.join(', ')}. Si hay dolor, para y consulta a un fisioterapeuta.`);
  if (p.practica_deporte) notas.push(`Practicas ${p.deporte} ${p.deporte_dias} día(s)/semana: evita pierna pesada el día anterior a tu práctica o partido.`);

  return { nombre: splitName, generada: true, fecha, notas, dias };
}

/** Valida la rutina personalizada del editor. */
export function validateRoutine(data) {
  if (!data || !Array.isArray(data.dias) || !data.dias.length) throw new Error('La rutina debe tener al menos un día.');
  if (data.dias.length > 7) throw new Error('Máximo 7 días.');
  const clamp = (v, lo, hi, def) => { const x = parseInt(v); return Number.isNaN(x) ? def : Math.min(Math.max(x, lo), hi); };
  const dias = data.dias.map((d, i) => ({
    nombre: String(d.nombre || '').trim().slice(0, 60) || `Día ${i + 1}`,
    ejercicios: (d.ejercicios || []).slice(0, 15).map(e => {
      const lib = exerciseById(e.ejercicio_id) || exerciseByName(e.nombre);
      const nombre = lib ? lib.nombre : String(e.nombre || '').trim().slice(0, 80);
      if (!nombre) return null;
      const rmin = clamp(e.reps_min, 1, 50, 8);
      return {
        ejercicio_id: lib ? lib.id : '', nombre, grupo: lib ? lib.grupo : (e.grupo in GRUPOS ? e.grupo : ''),
        series: clamp(e.series, 1, 10, 3), reps_min: rmin, reps_max: clamp(e.reps_max, rmin, 100, 12),
        descanso_s: clamp(e.descanso_s, 0, 600, 90),
      };
    }).filter(Boolean),
  }));
  return { nombre: String(data.nombre || '').trim().slice(0, 80) || 'Rutina personalizada', dias };
}
