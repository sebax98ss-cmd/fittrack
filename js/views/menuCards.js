// Sección de "menús sugeridos" para UNA comida (desayuno, almuerzo, cena o snack).
// - "Sugerir para" elige la comida; el objetivo es su parte proporcional de lo que falta del día.
// - Cada alimento se puede cambiar por otro de su grupo o ajustar sus gramos; los macros se recalculan al instante.
// - En móvil las opciones se muestran como slider.
import { $, $$, esc, n } from '../core/ui.js';
import { completeMenuSuggestions, MEAL_TYPES, mealPlanFor, mealTarget, menuTarget, setMenuItemGrams, suggestedMeal, swapMenuItem } from '../logic/analytics.js';

/**
 * Prepara el estado de la sección. Llamar en render().
 * @param ctx { totals, plan, foods, prefs, options: menuOptions(foods), dayMeals, isToday }
 * @returns el mismo ctx con meal, target, menus y originals; o null si ya no queda nada por comer hoy.
 */
export function menuSectionState(ctx) {
  if (menuTarget(ctx.totals, ctx.plan).kcal < 80) return null;
  ctx.meal = ctx.meal || suggestedMeal(ctx.prefs, ctx.dayMeals, { isToday: ctx.isToday });
  computeMenus(ctx);
  return ctx;
}

function computeMenus(ctx) {
  ctx.target = mealTarget(ctx.totals, ctx.plan, ctx.meal, ctx.prefs, ctx.dayMeals, { isToday: ctx.isToday });
  ctx.menus = completeMenuSuggestions(ctx.totals, ctx.plan, ctx.foods, ctx.prefs, { meal: ctx.meal, target: ctx.target });
  ctx.originals = ctx.menus.map(m => structuredClone(m));
}

/** HTML de la sección (selector de comida + tarjetas). */
export function menuSection(ctx) {
  return `<div data-menu-section>${sectionInner(ctx)}</div>`;
}

function sectionInner(ctx) {
  const plan = mealPlanFor(ctx.prefs), done = new Set((ctx.dayMeals || []).map(m => m.tipo_comida));
  const t = ctx.target;
  return `
    <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
      <div class="input-group input-group-sm" style="max-width:260px">
        <label class="input-group-text" for="menu-meal">Sugerir para</label>
        <select class="form-select" id="menu-meal" data-meal>
          ${MEAL_TYPES.map(m => `<option value="${m}" ${m === ctx.meal ? 'selected' : ''}>${m}${done.has(m) ? ' ✓' : plan.includes(m) ? '' : ' (extra)'}</option>`).join('')}
        </select>
      </div>
      <span class="small text-secondary">Meta de esta comida: <strong class="text-body">${n(t.kcal)} kcal</strong>
        · P ${n(t.proteina)} g · C ${n(t.carbos)} g · G ${n(t.grasa)} g
        <span class="text-nowrap">(${n(t.share * 100)} % de lo que te falta hoy)</span></span>
    </div>
    ${ctx.menus.length ? `<div class="row g-2 menu-slider">${ctx.menus.map((menu, mi) => `
      <div class="col-12 col-lg-4 menu-slide" data-slide="${mi}">${menuCardInner(menu, mi, ctx)}</div>`).join('')}</div>
    ${ctx.menus.length > 1 ? `<div class="menu-dots d-lg-none">${ctx.menus.map((_, i) => `<button type="button" class="${i ? '' : 'active'}" data-dot="${i}" aria-label="Ver opción ${i + 1}"></button>`).join('')}</div>` : ''}`
    : '<p class="small text-secondary mb-0">No queda espacio en tus macros para esta comida.</p>'}`;
}

function itemOptions(item, ctx) {
  const list = ctx.options?.[item.group] || [];
  const liked = new Set(ctx.prefs?.[item.group] || []);
  const opt = f => `<option value="${esc(f.id)}" ${f.id === item.id ? 'selected' : ''}>${esc(f.nombre)}</option>`;
  const current = list.some(f => f.id === item.id) ? '' : `<option value="${esc(item.id)}" selected>${esc(item.nombre)}</option>`;
  if (!liked.size) return current + list.map(opt).join('');
  const mine = list.filter(f => liked.has(f.id)), rest = list.filter(f => !liked.has(f.id));
  return `${current}<optgroup label="Tus gustos">${mine.map(opt).join('')}</optgroup>`
    + (rest.length ? `<optgroup label="Otros">${rest.map(opt).join('')}</optgroup>` : '');
}

const itemMacros = item => `${item.porcion ? `${esc(item.porcion)} · ` : ''}P ${n(item.proteina, 1)} · C ${n(item.carbos, 1)} · G ${n(item.grasa, 1)} · ${n(item.kcal)} kcal`;

/** Diferencia entre el menú y la meta de la comida: verde si queda cerca, amarillo si se aleja. */
function vsTarget(menu, target, meal) {
  if (!target) return '';
  const parts = [['kcal', 'kcal', '', 0, 40], ['proteina', 'P', ' g', 1, 5], ['carbos', 'C', ' g', 1, 10], ['grasa', 'G', ' g', 1, 4]]
    .map(([k, l, u, dec, tol]) => {
      const d = (menu[k] || 0) - (target[k] || 0);
      const ok = Math.abs(d) <= Math.max(tol, (target[k] || 0) * 0.1);
      return `<span class="${ok ? 'text-accent' : 'text-warning'}">${l} ${d > 0 ? '+' : d < 0 ? '−' : '±'}${n(Math.abs(d), dec)}${u}</span>`;
    });
  return `<div class="small text-secondary">Frente a la meta de ${esc(meal)}: ${parts.join(' · ')}</div>`;
}

function menuCardInner(menu, mi, ctx) {
  const editable = !!ctx.options;
  return `<div class="suggestion-item h-100 d-flex flex-column">
    <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
      <strong>Opción ${mi + 1} <span class="badge text-bg-secondary fw-normal ${menu.editado ? '' : 'd-none'}" data-edited>editado</span></strong>
      <strong class="text-accent" data-menu-kcal>${n(menu.kcal)} kcal</strong>
    </div>
    ${menu.items.map((item, ii) => `<div class="border-bottom border-secondary border-opacity-25 py-2">
      <div class="small text-uppercase text-secondary menu-group">${esc(item.grupo || '')}</div>
      ${editable ? `<div class="d-flex gap-2 align-items-center">
          <select class="form-select form-select-sm flex-grow-1 min-w-0" data-swap="${mi}:${ii}" aria-label="Cambiar ${esc(item.grupo || 'alimento')}">${itemOptions(item, ctx)}</select>
          <div class="input-group input-group-sm menu-grams">
            <input type="number" min="0" max="2000" step="5" inputmode="numeric" class="form-control" value="${item.gramos}" data-grams="${mi}:${ii}" aria-label="Gramos de ${esc(item.nombre)}">
            <span class="input-group-text">g</span>
          </div>
        </div>`
        : `<div class="d-flex justify-content-between gap-2"><span>${esc(item.nombre)}</span><strong class="text-nowrap">${n(item.gramos)} g</strong></div>`}
      <div class="small text-secondary mt-1" data-item-macros="${ii}">${itemMacros(item)}</div>
    </div>`).join('')}
    <div class="mt-2 mb-3">
      <div class="small" data-menu-total>Total: <strong>${n(menu.kcal)} kcal</strong> · P ${n(menu.proteina, 1)} g · C ${n(menu.carbos, 1)} g · G ${n(menu.grasa, 1)} g</div>
      <div data-menu-vs>${vsTarget(menu, ctx.target, ctx.meal)}</div>
    </div>
    <div class="d-flex gap-2 mt-auto">
      <button type="button" class="btn btn-sm btn-outline-secondary ${menu.editado ? '' : 'd-none'}" data-reset="${mi}" title="Volver a la sugerencia original" aria-label="Restaurar sugerencia original"><i class="bi bi-arrow-counterclockwise"></i></button>
      <button type="button" class="btn btn-sm btn-outline-light flex-grow-1" data-menu="${mi}"><i class="bi bi-plus-lg"></i> Agregar como ${esc(ctx.meal)}</button>
    </div>
  </div>`;
}

/**
 * Activa la sección: cambio de comida, edición de alimentos/gramos, restaurar y agregar.
 * @param ctx el estado de menuSectionState + onAdd(menu, tipo): guarda el menú (sin alimentos en 0 g).
 */
export function bindMenuSection(ctx) {
  const section = $('[data-menu-section]');
  if (!section || !ctx) return;
  const byId = Object.fromEntries((ctx.foods || []).map(f => [String(f.id), f]));
  const slideOf = mi => $(`[data-slide="${mi}"]`, section);
  const redraw = mi => { slideOf(mi).innerHTML = menuCardInner(ctx.menus[mi], mi, ctx); };
  const redrawAll = () => { section.innerHTML = sectionInner(ctx); bindMenuSlider(section); };

  section.addEventListener('change', e => {
    const ml = e.target.closest('[data-meal]');
    if (ml) {
      ctx.meal = ml.value;
      computeMenus(ctx);
      redrawAll();
      $('[data-meal]', section)?.focus();
      return;
    }
    const sw = e.target.closest('[data-swap]');
    if (!sw) return;
    const [mi, ii] = sw.dataset.swap.split(':').map(Number);
    const food = byId[sw.value];
    if (!food) return;
    ctx.menus[mi] = swapMenuItem(ctx.menus[mi], ii, food, ctx.target);
    redraw(mi);
    $(`[data-swap="${mi}:${ii}"]`, section)?.focus();
  });

  // Gramos: actualiza los textos sin repintar (para no perder el foco mientras se escribe).
  section.addEventListener('input', e => {
    const gi = e.target.closest('[data-grams]');
    if (!gi) return;
    const [mi, ii] = gi.dataset.grams.split(':').map(Number);
    const g = Math.min(Math.max(parseInt(gi.value, 10) || 0, 0), 2000);
    ctx.menus[mi] = setMenuItemGrams(ctx.menus[mi], ii, g);
    const card = slideOf(mi), m = ctx.menus[mi];
    $(`[data-item-macros="${ii}"]`, card).innerHTML = itemMacros(m.items[ii]);
    $('[data-menu-kcal]', card).textContent = `${n(m.kcal)} kcal`;
    $('[data-menu-total]', card).innerHTML = `Total: <strong>${n(m.kcal)} kcal</strong> · P ${n(m.proteina, 1)} g · C ${n(m.carbos, 1)} g · G ${n(m.grasa, 1)} g`;
    $('[data-menu-vs]', card).innerHTML = vsTarget(m, ctx.target, ctx.meal);
    $('[data-edited]', card).classList.remove('d-none');
    $('[data-reset]', card).classList.remove('d-none');
  });

  // Clics delegados: los botones se repintan al editar, así que no se enlazan uno por uno.
  section.addEventListener('click', async e => {
    const rs = e.target.closest('[data-reset]');
    if (rs) {
      const mi = +rs.dataset.reset;
      ctx.menus[mi] = structuredClone(ctx.originals[mi]);
      redraw(mi);
      return;
    }
    const add = e.target.closest('[data-menu]');
    if (add && ctx.onAdd) {
      const menu = ctx.menus[+add.dataset.menu];
      if (!menu) return;
      const items = menu.items.filter(it => it.gramos > 0);
      if (!items.length) return;
      add.disabled = true;
      try { await ctx.onAdd({ ...menu, items }, ctx.meal); } finally { add.disabled = false; }
    }
  });

  bindMenuSlider(section);
}

/** Sincroniza los puntos del slider con el scroll horizontal (solo tiene efecto en móvil). */
export function bindMenuSlider(root = document) {
  const slider = $('.menu-slider', root), dots = $$('.menu-dots [data-dot]', root);
  if (!slider || !dots.length) return;
  const slides = $$('.menu-slide', slider);
  const pos = s => s.offsetLeft - slider.offsetLeft;
  slider.addEventListener('scroll', () => {
    const left = slider.scrollLeft;
    const i = slides.reduce((best, s, j) => (Math.abs(pos(s) - left) < Math.abs(pos(slides[best]) - left) ? j : best), 0);
    dots.forEach((d, j) => d.classList.toggle('active', i === j));
  }, { passive: true });
  dots.forEach(d => d.addEventListener('click', () => slider.scrollTo({ left: pos(slides[+d.dataset.dot]), behavior: 'smooth' })));
}
