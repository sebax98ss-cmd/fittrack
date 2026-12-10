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

/** Sugiere porciones reales que ayudan a cerrar el déficit restante del día. */
export function mealSuggestions(totals, plan, foods) {
  const r = plan.macros || {
    kcal_ideal: plan.kcal_objetivo,
    proteina_ideal: plan.proteina_g,
    carbos_ideal: plan.carbos_g,
    grasa_ideal: plan.grasa_g,
  };
  const deficits = {
    kcal: Math.max(r.kcal_ideal - totals.kcal, 0),
    proteina: Math.max(r.proteina_ideal - totals.proteina, 0),
    carbos: Math.max(r.carbos_ideal - totals.carbos, 0),
    grasa: Math.max(r.grasa_ideal - totals.grasa, 0),
  };
  if (deficits.kcal < 25 && deficits.proteina < 5 && deficits.carbos < 10 && deficits.grasa < 3) return [];

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const candidates = [];
  const strategies = [
    { label: 'Más proteína', key: 'proteina', weight: 1.8 },
    { label: 'Más carbohidratos', key: 'carbos', weight: 1.5 },
    { label: 'Más grasa', key: 'grasa', weight: 1.3 },
    { label: 'Opción equilibrada', key: 'kcal', weight: 1 },
  ];

  for (const food of foods || []) {
    if (!food.kcal || food.kcal <= 0) continue;
    const per100 = { kcal: food.kcal, proteina: food.proteina || 0, carbos: food.carbos || 0, grasa: food.grasa || 0 };

    for (const strategy of strategies) {
      let grams;
      if (strategy.key === 'kcal') grams = (deficits.kcal / per100.kcal) * 100;
      else grams = ((deficits[strategy.key] / Math.max(per100[strategy.key], 0.1)) * 100);

      const kcalLimit = per100.kcal ? (deficits.kcal / per100.kcal) * 100 : 500;
      grams = clamp(Number.isFinite(grams) ? Math.round(grams / 5) * 5 : 25, 25, 500);
      if (deficits.kcal > 0) grams = Math.min(grams, clamp(kcalLimit * 1.15, 25, 500));

      const kcal = per100.kcal * grams / 100;
      const proteina = per100.proteina * grams / 100;
      const carbos = per100.carbos * grams / 100;
      const grasa = per100.grasa * grams / 100;
      const deviation =
        Math.abs(kcal - deficits.kcal) / Math.max(deficits.kcal, 100) * 0.9 +
        Math.abs(proteina - deficits.proteina) / Math.max(deficits.proteina, 20) * (strategy.key === 'proteina' ? 1.8 : 0.7) +
        Math.abs(carbos - deficits.carbos) / Math.max(deficits.carbos, 30) * (strategy.key === 'carbos' ? 1.8 : 0.7) +
        Math.abs(grasa - deficits.grasa) / Math.max(deficits.grasa, 15) * (strategy.key === 'grasa' ? 1.8 : 0.7);

      candidates.push({
        id: food.id || food.nombre,
        nombre: food.nombre,
        gramos: grams,
        tipo: strategy.label,
        kcal: r1(kcal), proteina: r1(proteina), carbos: r1(carbos), grasa: r1(grasa),
        score: deviation / strategy.weight,
      });
    }
  }

  return candidates
    .sort((a, b) => a.score - b.score)
    .filter((item, index, list) => list.findIndex(x => x.nombre === item.nombre) === index)
    .slice(0, 6);
}

// ---------- menús completos: proteína + carbohidrato + grasa ----------
// Grupos de alimentos "reales" para armar un plato. Rango de gramos por alimento: [mín, máx, paso].
const MENU_GROUPS = {
  proteina: {
    huevo: [50, 200, 50], huevo_cocido: [50, 200, 50], clara: [33, 198, 33],
    pechuga: [75, 300, 25], muslo_pollo: [75, 250, 25], res_magra: [75, 250, 25], carne_molida: [75, 250, 25],
    cerdo_lomo: [75, 250, 25], tilapia: [100, 300, 25], salmon: [75, 250, 25], atun_agua: [60, 240, 30],
    camarones: [75, 250, 25], whey: [15, 60, 5],
    yogur_griego: [100, 300, 50], queso_cottage: [50, 200, 50], jamon_pavo: [30, 120, 30],
    pietran_jamon_pavo: [30, 120, 30], pietran_pechuga_pavo: [30, 120, 30], pietran_jamon_cerdo: [30, 120, 30],
    pietran_jamon_pollo: [30, 120, 30], jamon_zenu_pavo: [30, 120, 30],
    pechuga_plancha: [75, 300, 25], pechuga_desmechada: [50, 250, 25], pollo_asado_sin_piel: [75, 250, 25],
    lomo_fino_asado: [75, 250, 25], carne_desmechada: [75, 250, 25], bistec_encebollado: [75, 250, 25],
    lomo_cerdo_horno: [75, 250, 25], trucha_plancha: [75, 250, 25], atun_plancha: [75, 250, 25],
    robalo_plancha: [75, 250, 25], salmon_horno: [75, 250, 25], pescado_sudado: [100, 350, 50],
    camarones_ajillo: [75, 250, 25], pavo_asado: [75, 250, 25], cabro_asado: [75, 250, 25], tofu_salteado: [100, 300, 50],
  },
  carbohidrato: {
    arroz_blanco: [50, 350, 25], arroz_integral: [50, 350, 25], papa: [75, 400, 25], papa_criolla: [75, 350, 25],
    yuca: [50, 300, 25], platano_cocido: [60, 300, 30], batata: [75, 400, 25], arepa_maiz: [40, 240, 40],
    pasta: [50, 350, 25], quinoa: [50, 300, 25], avena_hojuelas: [20, 90, 10], pan_integral: [30, 120, 30],
    mazorca: [100, 300, 50], tortilla_maiz: [30, 150, 30], frijoles: [75, 300, 25], lentejas: [75, 300, 25],
    garbanzos: [75, 300, 25],
  },
  grasa: {
    aguacate: [25, 150, 25], mani: [10, 50, 5], almendras: [10, 50, 5], mantequilla_mani: [8, 48, 8],
    aceite_oliva: [5, 15, 5], nueces: [10, 40, 5], maranon: [10, 50, 5], pistachos: [10, 50, 5],
    macadamia: [10, 30, 5], avellanas: [10, 40, 5], semillas_chia: [6, 24, 6], linaza: [5, 20, 5],
    semillas_girasol: [10, 30, 5], mantequilla_almendras: [8, 48, 8],
  },
  // Fruta: componente opcional, solo con las frutas que la persona marque en sus gustos.
  frutas: {
    banano: [60, 180, 60], banano_bocadillo: [40, 120, 40], manzana: [90, 180, 90], pera: [85, 170, 85],
    mango: [100, 200, 50], papaya: [75, 300, 75], pina: [75, 225, 75], fresas: [75, 225, 75], naranja: [75, 300, 75],
    mandarina: [90, 180, 90], guayaba: [50, 200, 50], uvas: [50, 150, 50], sandia: [75, 300, 75], melon: [80, 320, 80],
    kiwi: [75, 150, 75], mora: [50, 150, 50], arandanos: [40, 120, 40], durazno: [75, 150, 75],
    granadilla: [85, 170, 85], maracuya: [50, 100, 50], lulo: [80, 160, 80], uchuvas: [35, 105, 35],
  },
  // Ensaladas y verduras: mínimo 100 g para que sea una porción real en el plato.
  verduras: {
    ensalada_verde: [100, 300, 50], ensalada_mixta: [100, 300, 50], ensalada_rugula: [100, 200, 50],
    ensalada_repollo: [100, 250, 50], pico_gallo: [60, 180, 60], verduras_vapor: [100, 300, 50],
    verduras_salteadas: [100, 250, 50], vegetales_asados: [100, 250, 50], brocoli: [100, 250, 50],
    coliflor: [100, 250, 50], habichuela: [100, 250, 50], calabacin: [100, 250, 50], esparragos: [90, 270, 90],
    espinaca_cocida: [90, 180, 90], ahuyama: [100, 300, 50], champinones: [100, 200, 50],
  },
};
const MENU_LABEL = { proteina: 'Proteína', carbohidrato: 'Carbohidrato', verduras: 'Verduras', grasa: 'Grasa', frutas: 'Fruta' };

// ---------- comidas del día ----------
// Cada comida se lleva una parte del día. Los pesos se reparten solo entre las comidas que la persona hace.
export const MEAL_TYPES = ['Desayuno', 'Media mañana', 'Almuerzo', 'Algo', 'Cena', 'Snack'];
export const MEAL_SHARES = { Desayuno: 25, 'Media mañana': 10, Almuerzo: 35, Algo: 10, Cena: 25, Snack: 8 };
export const DEFAULT_MEALS = ['Desayuno', 'Almuerzo', 'Cena'];
const MEAL_END_HOUR = { Desayuno: 10, 'Media mañana': 11.5, Almuerzo: 15, Algo: 18, Cena: 22, Snack: 24 };
const MEAL_KIND = { Desayuno: 'desayuno', 'Media mañana': 'snack', Almuerzo: 'principal', Algo: 'snack', Cena: 'principal', Snack: 'snack' };

// Qué alimentos tienen sentido en cada tipo de comida (los personalizados se permiten en todas).
const ids = s => new Set(s.split(' '));
const MEAL_FOODS = {
  principal: {
    proteina: ids('huevo huevo_cocido pechuga muslo_pollo res_magra carne_molida cerdo_lomo tilapia salmon atun_agua camarones ' +
      'pechuga_plancha pechuga_desmechada pollo_asado_sin_piel lomo_fino_asado carne_desmechada bistec_encebollado lomo_cerdo_horno ' +
      'trucha_plancha atun_plancha robalo_plancha salmon_horno pescado_sudado camarones_ajillo pavo_asado cabro_asado tofu_salteado'),
    carbohidrato: null, verduras: null, grasa: ids('aguacate aceite_oliva mani almendras nueces maranon semillas_chia linaza semillas_girasol'), frutas: null,
  },
  desayuno: {
    proteina: ids('huevo huevo_cocido clara whey yogur_griego queso_cottage pechuga_desmechada carne_desmechada jamon_pavo pietran_jamon_pavo pietran_pechuga_pavo pietran_jamon_cerdo pietran_jamon_pollo jamon_zenu_pavo'),
    carbohidrato: ids('arepa_maiz pan_integral avena_hojuelas tortilla_maiz platano_cocido'),
    verduras: ids(''), grasa: ids('aguacate mantequilla_mani mantequilla_almendras mani almendras nueces semillas_chia linaza'), frutas: null,
  },
  snack: {
    proteina: ids('whey yogur_griego queso_cottage huevo_cocido jamon_pavo pietran_jamon_pavo pietran_pechuga_pavo jamon_zenu_pavo'),
    carbohidrato: ids('avena_hojuelas pan_integral tortilla_maiz'), // + frutas (ver completeMenuSuggestions)
    verduras: ids(''), grasa: ids('mani almendras nueces maranon pistachos avellanas macadamia mantequilla_mani mantequilla_almendras semillas_chia'), frutas: null,
  },
};

/** Comidas que la persona hace en el día, en orden. */
export function mealPlanFor(prefs) {
  const set = new Set(prefs?.comidas?.length ? prefs.comidas : DEFAULT_MEALS);
  return MEAL_TYPES.filter(t => set.has(t));
}

/**
 * Comidas aún pendientes: no registradas y (si la fecha es hoy) cuyo horario no ha pasado.
 * Una comida que se saltó no se "cobra" en las siguientes.
 */
function pendingMeals(prefs, dayMeals, { isToday = true, now = new Date() } = {}) {
  const done = new Set((dayMeals || []).map(m => m.tipo_comida));
  const hour = now.getHours() + now.getMinutes() / 60;
  return mealPlanFor(prefs).filter(t => !done.has(t) && (!isToday || MEAL_END_HOUR[t] > hour));
}

/** Próxima comida a sugerir: la primera pendiente; si no queda ninguna, la que corresponde a la hora. */
export function suggestedMeal(prefs, dayMeals, opts = {}) {
  const pend = pendingMeals(prefs, dayMeals, opts);
  if (pend.length) return pend[0];
  const hour = (opts.now || new Date()).getHours();
  return MEAL_TYPES.find(t => MEAL_END_HOUR[t] > hour) || 'Snack';
}

/**
 * Objetivo para UNA comida: lo que falta del día repartido entre las comidas pendientes según su peso.
 * Ej.: día nuevo con Desayuno/Almuerzo/Cena -> desayuno ≈ 29 %, almuerzo ≈ 41 %, cena ≈ 29 % del día.
 */
export function mealTarget(totals, plan, meal, prefs, dayMeals, opts = {}) {
  const left = menuTarget(totals, plan);
  let pend = pendingMeals(prefs, dayMeals, opts);
  if (!pend.includes(meal)) pend = [...pend, meal];
  const share = MEAL_SHARES[meal] / pend.reduce((a, t) => a + MEAL_SHARES[t], 0);
  // Tope: la porción normal de esta comida en el día + 15 %. Así una comida no registrada
  // (o saltada) no convierte el almuerzo en una comida de 1.300 kcal.
  const mealsInPlan = mealPlanFor(prefs).includes(meal) ? mealPlanFor(prefs) : [...mealPlanFor(prefs), meal];
  const normal = MEAL_SHARES[meal] / mealsInPlan.reduce((a, t) => a + MEAL_SHARES[t], 0);
  const day = menuTarget({ kcal: 0, proteina: 0, carbos: 0, grasa: 0 }, plan);
  const k = Math.min(share, (day.kcal * normal * 1.15) / Math.max(left.kcal, 1));
  return { kcal: left.kcal * k, proteina: left.proteina * k, carbos: left.carbos * k, grasa: left.grasa * k, share: k };
}

/** Categorías que la persona puede configurar en "Mis gustos". */
export const PREF_CATEGORIES = [
  { key: 'proteina', label: 'Proteínas', icon: 'bi-egg-fried', hint: 'Huevo, carnes, pollo, cerdo, pescado, proteína en polvo, yogur griego…' },
  { key: 'carbohidrato', label: 'Carbohidratos', icon: 'bi-basket', hint: 'Arroz, papa, yuca, plátano, arepa, pasta, granos…' },
  { key: 'verduras', label: 'Verduras y ensaladas', icon: 'bi-flower1', hint: 'Ensaladas, verduras al vapor, salteadas o asadas.' },
  { key: 'grasa', label: 'Grasas y frutos secos', icon: 'bi-droplet', hint: 'Aguacate, maní, almendras, nueces, semillas, aceite de oliva.' },
  { key: 'frutas', label: 'Frutas', icon: 'bi-apple', hint: 'Opcional: si marcas frutas, se pueden sumar al menú cuando los macros lo permiten.' },
];

/** Alimentos disponibles por categoría (base + personalizados reconocidos por nombre). */
export function menuOptions(foods) {
  return Object.fromEntries(PREF_CATEGORIES.map(({ key }) => [key, (foods || [])
    .filter(f => f?.kcal > 0 && menuGroup(f, key))
    .map(f => ({ id: f.id, nombre: f.nombre, custom: !!f.custom }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))]));
}

// Alimentos personalizados: se clasifican por nombre.
const KEYWORDS = {
  proteina: /\b(huevo|clara|pollo|pechuga|muslo|res|carne|cerdo|lomo|pescado|tilapia|salm[oó]n|at[uú]n|camar[oó]n|whey|prote[ií]na|yogur|cottage)/,
  carbohidrato: /\b(arroz|papa|yuca|pl[aá]tano|batata|arepa|pasta|quinoa|quinua|avena|pan|mazorca|tortilla|fr[ií]jol|lenteja|garbanzo)/,
  grasa: /\b(aguacate|man[ií]|almendra|nuez|nueces|aceite)/,
  frutas: /\b(fruta|banano|manzana|pera|mango|papaya|pi[ñn]a|fresa|naranja|mandarina|guayaba|uva|sand[ií]a|mel[oó]n|kiwi|mora|ar[aá]ndano|durazno|granadilla|maracuy[aá]|lulo|uchuva)/,
  verduras: /\b(verdura|vegetal|ensalada|lechuga|br[oó]coli|coliflor|espinaca|calabac[ií]n|zucchini|zuchini|piment[oó]n|pepino|tomate|habichuela|esp[aá]rrago|repollo|r[uú]gula|kale|berenjena|champi[ñn]on|ahuyama)/,
};
const NOT_MENU = /(frit|salchi|chorizo|tocineta|empanada|perro|hamburguesa|pizza|dulce|torta|galleta|paquete|gaseosa|jugo)/;

function menuGroup(food, group) {
  if (!food.custom) return MENU_GROUPS[group][food.id] || null;
  const name = (food.nombre || '').toLowerCase();
  if (!KEYWORDS[group].test(name) || NOT_MENU.test(name)) return null;
  const p = Math.max(+food.porcion_g || 100, 5);
  const step = Math.max(5, Math.round(p / 4 / 5) * 5);
  return [step, Math.round(p * 2.5 / step) * step, step];
}

// "1 taza" -> "≈ 1,5 × taza"; "1/4 aguacate" -> "≈ 0,5 × aguacate"; "6 espárragos" -> "≈ 12 espárragos".
const portionText = (food, g) => {
  const p = +food.porcion_g, m = String(food.porcion_desc || '').match(/^(\d+)(?:\/(\d+))?\s+([^+]+)$/);
  if (!p || !m) return '';
  const qty = +m[1] / (+m[2] || 1), name = m[3].trim(), units = g / p * qty;
  const fmt = x => String(Math.round(x * 10) / 10).replace('.', ',');
  if (qty > 1 && Number.isInteger(qty)) return `≈ ${Math.max(1, Math.round(units))} ${name}`; // conteo: tajadas, espárragos…
  return `≈ ${fmt(units)} × ${name}`;
};

// ---- utilidades de cálculo compartidas por la generación y la edición de menús ----
const grid = r => {
  if (!Array.isArray(r)) return r.values; // lista explícita de gramos (fruta opcional, incluye 0)
  const [min, max, step] = r, g = [];
  for (let x = min; x <= max + 1e-9; x += step) g.push(Math.round(x));
  return g;
};
const sum = (items, grams) => items.reduce((t, it, i) => {
  const k = grams[i] / 100;
  t.kcal += it.food.kcal * k; t.proteina += (it.food.proteina || 0) * k;
  t.carbos += (it.food.carbos || 0) * k; t.grasa += (it.food.grasa || 0) * k;
  return t;
}, { kcal: 0, proteina: 0, carbos: 0, grasa: 0 });
const scoreFor = goal => (m, items, grams) => {
  let s = Math.abs(m.kcal - goal.kcal) / Math.max(goal.kcal, 200) * 2
    + Math.abs(m.proteina - goal.proteina) / Math.max(goal.proteina, 15) * 1.4
    + Math.abs(m.carbos - goal.carbos) / Math.max(goal.carbos, 20)
    + Math.abs(m.grasa - goal.grasa) / Math.max(goal.grasa, 8);
  if (m.kcal > goal.kcal * 1.1) s += (m.kcal - goal.kcal * 1.1) / Math.max(goal.kcal, 200) * 3; // pasarse pesa más
  // Preferencia suave por ~200 g de verduras (fibra, saciedad) si los macros lo permiten.
  const v = items.findIndex(it => it.group === 'verduras');
  if (v >= 0) s += Math.abs(grams[v] - 200) / 200 * 0.25;
  return s;
};

/** Calorías y macros que faltan para el ideal del día. */
export function menuTarget(totals, plan) {
  const r = plan.macros || {
    kcal_ideal: plan.kcal_objetivo, proteina_ideal: plan.proteina_g,
    carbos_ideal: plan.carbos_g, grasa_ideal: plan.grasa_g,
  };
  return {
    kcal: Math.max(r.kcal_ideal - totals.kcal, 0),
    proteina: Math.max(r.proteina_ideal - totals.proteina, 0),
    carbos: Math.max(r.carbos_ideal - totals.carbos, 0),
    grasa: Math.max(r.grasa_ideal - totals.grasa, 0),
  };
}

/** Un alimento del menú con sus macros para `grams`; guarda los valores por 100 g para poder editarlo. */
function menuItem(food, group, grams) {
  const base = { kcal: +food.kcal || 0, proteina: +food.proteina || 0, carbos: +food.carbos || 0, grasa: +food.grasa || 0,
    porcion_g: food.porcion_g, porcion_desc: food.porcion_desc };
  return {
    id: food.id || food.nombre, group, grupo: MENU_LABEL[group], nombre: food.nombre, gramos: grams,
    porcion: portionText(food, grams), base,
    kcal: r1(base.kcal * grams / 100), proteina: r1(base.proteina * grams / 100),
    carbos: r1(base.carbos * grams / 100), grasa: r1(base.grasa * grams / 100),
  };
}
function withTotals(items, extra = {}) {
  const t = items.reduce((a, it) => ({
    kcal: a.kcal + it.base.kcal * it.gramos / 100, proteina: a.proteina + it.base.proteina * it.gramos / 100,
    carbos: a.carbos + it.base.carbos * it.gramos / 100, grasa: a.grasa + it.base.grasa * it.gramos / 100,
  }), { kcal: 0, proteina: 0, carbos: 0, grasa: 0 });
  return { title: 'Menú completo sugerido', ...extra, items,
    kcal: r1(t.kcal), proteina: r1(t.proteina), carbos: r1(t.carbos), grasa: r1(t.grasa) };
}

/**
 * Cambia el alimento `index` del menú por `food` (mismo grupo) y elige sus gramos para que el menú
 * quede lo más cerca posible de `target`, sin tocar los demás alimentos.
 */
export function swapMenuItem(menu, index, food, target) {
  const old = menu.items[index], group = old.group;
  const range = MENU_GROUPS[group]?.[food.id] || (food.custom && menuGroup(food, group)) || [10, 400, 10];
  const others = menu.items.filter((_, i) => i !== index)
    .map(it => ({ food: it.base, group: it.group, g: it.gramos }));
  const score = scoreFor(target);
  let best = null;
  for (const g of grid(range)) {
    if (g <= 0) continue;
    const items = [...others, { food, group }], grams = [...others.map(o => o.g), g];
    const s = score(sum(items, grams), items, grams);
    if (!best || s < best.s) best = { g, s };
  }
  const items = menu.items.map((it, i) => (i === index ? menuItem(food, group, best?.g || old.gramos) : it));
  return withTotals(items, { editado: true });
}

/** Cambia los gramos del alimento `index` y recalcula macros y totales. */
export function setMenuItemGrams(menu, index, grams) {
  const items = menu.items.map((it, i) => {
    if (i !== index) return it;
    const g = Math.max(0, Math.round(+grams || 0));
    return { ...it, gramos: g, porcion: portionText(it.base, g),
      kcal: r1(it.base.kcal * g / 100), proteina: r1(it.base.proteina * g / 100),
      carbos: r1(it.base.carbos * g / 100), grasa: r1(it.base.grasa * g / 100) };
  });
  return withTotals(items, { editado: true });
}

/**
 * Menús para UNA comida, cuyos gramos se ajustan a `opts.target` (ver mealTarget).
 * - Almuerzo/Cena: proteína + carbohidrato + verduras + grasa (+ fruta si está en los gustos).
 * - Desayuno: proteína + carbohidrato + grasa (+ fruta), con alimentos de desayuno.
 * - Snacks: proteína + fruta o carbohidrato ligero + frutos secos.
 * Sin `opts.target` se usa todo lo que falta del día.
 */
export function completeMenuSuggestions(totals, plan, foods, prefs = null, opts = {}) {
  const meal = opts.meal || 'Almuerzo';
  const kind = MEAL_KIND[meal] || 'principal';
  const target = opts.target || menuTarget(totals, plan);
  if (target.kcal < 80) return []; // no queda espacio para esta comida

  // Gustos: si la persona marcó alimentos en un grupo, solo se usan esos.
  // Grupo sin marcar = todos (excepto frutas: sin marcar = el menú no lleva fruta).
  // Además, cada tipo de comida limita a alimentos que tienen sentido en ella (MEAL_FOODS).
  const pick = (group, { fruitsDefaultAll = false } = {}) => {
    const allowed = MEAL_FOODS[kind][group];
    const all = (foods || [])
      .filter(f => f?.kcal > 0 && (f.custom || !allowed || allowed.has(f.id)))
      .map(f => ({ food: f, range: menuGroup(f, group), group }))
      .filter(x => x.range);
    const liked = new Set(prefs?.[group] || []);
    if (!liked.size) return group === 'frutas' && !fruitsDefaultAll ? [] : all;
    const mine = all.filter(x => liked.has(x.food.id));
    return mine.length || (group === 'frutas' && !fruitsDefaultAll) ? mine : all; // si lo marcado no aplica, no dejar el grupo vacío
  };
  const P = pick('proteina'), F = pick('grasa');
  const V = kind === 'principal' ? pick('verduras') : [];
  // En snacks la fruta hace de carbohidrato (todas si no marcó ninguna); en el resto es un extra opcional.
  const C = kind === 'snack' ? [...pick('frutas', { fruitsDefaultAll: true }), ...pick('carbohidrato')] : pick('carbohidrato');
  const FR = kind === 'snack' ? [] : pick('frutas');
  if (!P.length || !C.length || !F.length) return [];

  // Descenso por coordenadas: ajusta los gramos de cada alimento por turnos.
  const optimize = (items, score, start) => {
    const grids = items.map(x => grid(x.range));
    const grams = start ? [...start] : grids.map(g => g[0]);
    let best = score(sum(items, grams), items, grams);
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (let i = 0; i < items.length; i++) {
        for (const g of grids[i]) {
          if (g === grams[i]) continue;
          const old = grams[i]; grams[i] = g;
          const s = score(sum(items, grams), items, grams);
          if (s < best - 1e-9) { best = s; changed = true; } else grams[i] = old;
        }
      }
      if (!changed) break;
    }
    return { grams, best };
  };

  // Etapa 1: proteína + carbohidrato + grasa, dejando espacio para una porción típica de verduras.
  const vegAvg = { kcal: 60, proteina: 4, carbos: 12, grasa: 1 };
  const goal3 = Object.fromEntries(Object.entries(target).map(([k, v]) => [k, Math.max(v - (V.length ? vegAvg[k] : 0), 0)]));
  const triples = [];
  for (const p of P) for (const c of C) for (const f of F) {
    const items = [p, c, f], r = optimize(items, scoreFor(goal3));
    triples.push({ items, grams: r.grams, best: r.best });
  }
  triples.sort((a, b) => a.best - b.best);
  // Los 4 mejores tríos de cada proteína (así la variedad final no depende de 1-2 proteínas).
  const perProtein = {};
  const shortlist = triples.filter(t => ((perProtein[t.items[0].food.nombre] = (perProtein[t.items[0].food.nombre] || 0) + 1) <= 4));

  // Etapa 2: a esos tríos se les suma cada verdura/ensalada y se reajustan las 4 porciones.
  const full = scoreFor(target);
  const raw = [];
  for (const t of shortlist) {
    if (!V.length) { raw.push({ items: t.items, grams: t.grams, best: t.best }); continue; }
    for (const v of V) {
      const items = [t.items[0], t.items[1], v, t.items[2]];
      const r = optimize(items, full, [t.grams[0], t.grams[1], grid(v.range).reduce((a, g) => (Math.abs(g - 200) < Math.abs(a - 200) ? g : a)), t.grams[2]]);
      raw.push({ items, grams: r.grams, best: r.best });
    }
  }

  // Etapa 3 (opcional): si la persona marcó frutas, se prueba sumar una a los mejores menús.
  // La fruta puede quedar en 0 g (no se agrega) si no cabe en los macros.
  if (FR.length) {
    raw.sort((a, b) => a.best - b.best);
    for (const base of raw.slice(0, 60)) {
      for (const fr of FR) {
        const fruit = { ...fr, range: { values: [0, ...grid(fr.range)] } };
        const items = [...base.items, fruit];
        // Arranca con una porción de fruta para que el ajuste pueda reducir otros carbohidratos a cambio.
        const r = optimize(items, full, [...base.grams, grid(fr.range)[0]]);
        if (r.grams.at(-1) > 0) raw.push({ items, grams: r.grams, best: r.best - 0.08 }); // leve preferencia: es un gusto marcado
      }
    }
  }

  const candidates = raw.map(({ items, grams, best }) =>
    withTotals(items.map((it, i) => menuItem(it.food, it.group, grams[i])), { score: best }));
  candidates.sort((a, b) => a.score - b.score);

  // Variedad, de más a menos exigente:
  // 1) proteína, carbohidrato y verdura distintos; 2) proteína distinta; 3) solo que no sea el mismo menú
  // (el 3 importa cuando la persona marcó muy pocos alimentos en sus gustos).
  const out = [];
  const idOf = (m, grupo) => m.items.find(x => x.grupo === grupo)?.id;
  const used = grupo => new Set(out.map(m => idOf(m, grupo)));
  const sig = m => m.items.map(x => x.id).sort().join('|');
  for (const level of [1, 2, 3]) {
    for (const m of candidates) {
      if (out.length >= 3) break;
      if (out.includes(m) || out.some(o => sig(o) === sig(m))) continue;
      if (level <= 2 && used('Proteína').has(idOf(m, 'Proteína'))) continue;
      if (level === 1 && (used('Carbohidrato').has(idOf(m, 'Carbohidrato')) || (V.length && used('Verduras').has(idOf(m, 'Verduras'))))) continue;
      out.push(m);
    }
  }
  return out.map(({ score, ...m }) => m);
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

/** Cumple cuando calorías y macros están dentro de sus rangos aceptables. */
export function compliance(t, plan) {
  const r = plan.macros || {};
  const kcal_ok = t.kcal >= (r.kcal_min || plan.kcal_objetivo * 0.90) && t.kcal <= (r.kcal_max || plan.kcal_objetivo * 1.10);
  const proteina_ok = t.proteina >= (r.proteina_min || 0.9 * plan.proteina_g) && t.proteina <= (r.proteina_max || plan.proteina_g * 1.30);
  const grasa_ok = t.grasa >= (r.grasa_min || 0) && t.grasa <= (r.grasa_max || plan.grasa_g * 1.40);
  const carbos_ok = t.carbos >= (r.carbos_min || 0) && t.carbos <= (r.carbos_max || plan.carbos_g * 1.40);
  return {
    kcal_ok, proteina_ok, grasa_ok, carbos_ok,
    cumple: kcal_ok && proteina_ok && grasa_ok && carbos_ok,
    kcal_restantes: Math.round((r.kcal_ideal || plan.kcal_objetivo) - t.kcal),
  };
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
      'ritmo_kg_semana', 'advertencias', 'imc', 'macros'].map(k => [k, plan[k]])),
    nutricion_14_dias: nutr,
    composicion_corporal: corp,
    entrenamiento: {
      sesiones_ultimas_4_semanas: ws.length, frecuencia_planeada_semana: p.dias_entrenamiento,
      series_por_grupo_ultimas_4_semanas: seriesGrupo, ejercicios,
    },
  };
}
