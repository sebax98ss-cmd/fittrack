// Registro nutricional y alimentos personalizados.
import { db, newId } from '../core/db.js';
import { $, $$, busy, esc, flash, FormError, isIsoDate, n, nowIso, num, r1, showError, text, today } from '../core/ui.js';
import { allFoods, compliance, dayTotals, mealsByDate, nutritionHistory, planFor } from '../logic/analytics.js';
import { macroBars } from './dashboard.js';

const TIPOS = ['Desayuno', 'Media mañana', 'Almuerzo', 'Algo', 'Cena', 'Snack'];
let state = {};

export const nutritionView = {
  async render({ user, params }) {
    const uid = user.id;
    const fecha = isIsoDate(params.fecha) ? params.fecha : today();
    const [plan, byDate, foods] = await Promise.all([planFor(user, today()), mealsByDate(uid), allFoods(uid)]);
    const meals = byDate[fecha] || [];
    const totals = dayTotals(meals);
    const comp = compliance(totals, plan);
    const hist = await nutritionHistory(uid, plan, today(), 14);
    state = { fecha, foods };
    const tipoOpts = TIPOS.map(t => `<option>${t}</option>`).join('');

    const groups = TIPOS.map(t => [t, meals.filter(m => m.tipo_comida === t)]).filter(([, l]) => l.length);

    return `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <h2 class="mb-0"><i class="bi bi-egg-fried"></i> Nutrición</h2>
      <div class="d-flex gap-2 flex-grow-1 flex-md-grow-0">
        <input type="date" id="fecha-sel" value="${fecha}" class="form-control">
        <a class="btn btn-outline-secondary text-nowrap" href="#/alimentos"><i class="bi bi-journal-plus"></i><span class="d-none d-sm-inline"> Alimentos</span></a>
      </div>
    </div>

    <div class="card mb-3"><div class="card-body">
      <div class="d-flex justify-content-between align-items-center mb-3 gap-2">
        <h5 class="mb-0">Resumen ${fecha === today() ? 'de hoy' : 'del ' + fecha}</h5>
        ${totals.kcal > 0 ? `<span class="badge ${comp.cumple ? 'bg-success' : 'bg-warning text-dark'}">
          ${comp.cumple ? '✓ Cumple macros' : (!comp.kcal_ok ? 'Calorías fuera de rango' : 'Falta proteína')}</span>` : ''}
      </div>
      <div class="row">${macroBars(totals, plan)}</div>
    </div></div>

    <div class="row g-3">
      <div class="col-lg-5">
        <div class="card"><div class="card-body">
          <h5 class="mb-3">Agregar alimento</h5>
          <ul class="nav nav-pills nav-fill mb-3">
            <li class="nav-item"><button class="nav-link active" data-bs-toggle="pill" data-bs-target="#tab-base" type="button">De la base</button></li>
            <li class="nav-item"><button class="nav-link" data-bs-toggle="pill" data-bs-target="#tab-manual" type="button">Manual</button></li>
          </ul>
          <div class="tab-content">
            <form class="tab-pane fade show active" id="tab-base">
              <select name="tipo_comida" class="form-select mb-2">${tipoOpts}</select>
              <input class="form-control mb-2" list="foods-list" id="food-search" placeholder="Buscar alimento…" autocomplete="off">
              <datalist id="foods-list">${foods.map(f => `<option value="${esc(f.nombre)}"></option>`).join('')}</datalist>
              <div class="input-group mb-2">
                <input type="number" step="1" min="1" inputmode="numeric" name="gramos" id="gramos" class="form-control" placeholder="Gramos">
                <button type="button" class="btn btn-outline-secondary text-truncate" style="max-width:55%" id="btn-porcion" disabled>Porción</button>
              </div>
              <div class="small text-secondary mb-3" id="food-preview">Selecciona un alimento de la lista.</div>
              <button class="btn btn-accent w-100">Agregar</button>
            </form>
            <form class="tab-pane fade" id="tab-manual">
              <select name="tipo_comida" class="form-select mb-2">${tipoOpts}</select>
              <input name="nombre" class="form-control mb-2" placeholder="Ej: Bandeja paisa" maxlength="100">
              <div class="row g-2 mb-2">
                <div class="col-6"><input name="gramos" type="number" inputmode="numeric" class="form-control" placeholder="Gramos (opc.)"></div>
                <div class="col-6"><input name="kcal" type="number" inputmode="numeric" class="form-control" placeholder="Calorías"></div>
                <div class="col-4"><input name="proteina" type="number" step="0.1" inputmode="decimal" class="form-control" placeholder="Prot. g"></div>
                <div class="col-4"><input name="carbos" type="number" step="0.1" inputmode="decimal" class="form-control" placeholder="Carbos g"></div>
                <div class="col-4"><input name="grasa" type="number" step="0.1" inputmode="decimal" class="form-control" placeholder="Grasa g"></div>
              </div>
              <button class="btn btn-accent w-100">Agregar</button>
            </form>
          </div>
          <hr>
          <form id="copy-form" class="d-flex flex-wrap gap-2 align-items-center">
            <span class="small">Copiar comidas de</span>
            <input type="date" name="origen" class="form-control form-control-sm flex-grow-1" style="max-width:180px" required>
            <button class="btn btn-sm btn-outline-secondary">Copiar</button>
          </form>
        </div></div>
      </div>

      <div class="col-lg-7" id="meals">
        ${groups.length ? groups.map(([t, items]) => `
          <div class="card mb-3"><div class="card-body py-2">
            <div class="d-flex justify-content-between pt-1"><h6 class="mb-1">${t}</h6>
              <span class="small text-secondary">${n(items.reduce((a, m) => a + m.kcal, 0))} kcal</span></div>
            ${items.map(m => `
              <div class="meal-row">
                <div class="flex-grow-1 min-w-0">
                  <div class="text-truncate">${esc(m.nombre)}${m.gramos ? ` <span class="text-secondary small">· ${n(m.gramos)} g</span>` : ''}</div>
                  <div class="small text-secondary">P ${n(m.proteina, 1)} · C ${n(m.carbos, 1)} · G ${n(m.grasa, 1)}</div>
                </div>
                <div class="text-nowrap small fw-semibold">${n(m.kcal)} kcal</div>
                <button class="btn btn-sm btn-link text-danger p-1" data-del="${esc(m.id)}" title="Eliminar"><i class="bi bi-x-lg"></i></button>
              </div>`).join('')}
          </div></div>`).join('')
        : '<div class="card"><div class="card-body text-secondary text-center py-5">Sin registros este día.</div></div>'}
      </div>
    </div>

    <div class="card mt-3"><div class="card-body">
      <h5 class="mb-3">Últimos 14 días</h5>
      <div class="table-responsive"><table class="table table-sm align-middle mb-2">
        <thead><tr><th>Fecha</th><th class="text-end">Kcal</th><th class="text-end">Prot.</th>
          <th class="text-end d-none d-sm-table-cell">Carbos</th><th class="text-end d-none d-sm-table-cell">Grasa</th><th class="text-center">✓</th></tr></thead>
        <tbody>${hist.map(d => `<tr>
          <td><a href="#/nutricion?fecha=${d.fecha}">${d.fecha.slice(5)}</a></td>
          ${d.registros ? `<td class="text-end">${n(d.kcal)}</td><td class="text-end">${n(d.proteina)}</td>
            <td class="text-end d-none d-sm-table-cell">${n(d.carbos)}</td><td class="text-end d-none d-sm-table-cell">${n(d.grasa)}</td>
            <td class="text-center">${d.cumple ? '✅' : '❌'}</td>` : '<td colspan="5" class="text-secondary text-center small">sin registro</td>'}
        </tr>`).join('')}</tbody></table></div>
      <p class="small text-secondary mb-0">✓ = calorías dentro de ±10 % de ${n(plan.kcal_objetivo)} kcal y proteína ≥ 90 % de ${plan.proteina_g} g.</p>
    </div></div>`;
  },

  mount(ctx) {
    const uid = ctx.user.id, { fecha, foods } = state;
    $('#fecha-sel').addEventListener('change', e => ctx.go(`/nutricion?fecha=${e.target.value}`));

    // --- buscador con vista previa ---
    const byName = Object.fromEntries(foods.map(f => [f.nombre.toLowerCase(), f]));
    const search = $('#food-search'), grams = $('#gramos'), btnP = $('#btn-porcion'), prev = $('#food-preview');
    let current = null;
    const preview = () => {
      if (!current) { prev.textContent = 'Selecciona un alimento de la lista.'; return; }
      const k = (+grams.value || 0) / 100;
      prev.innerHTML = `<strong>${Math.round(current.kcal * k)} kcal</strong> · P ${(current.proteina * k).toFixed(1)} g · ` +
        `C ${(current.carbos * k).toFixed(1)} g · G ${(current.grasa * k).toFixed(1)} g<br><span class="text-secondary">Por 100 g: ${current.kcal} kcal</span>`;
    };
    search.addEventListener('input', () => {
      current = byName[search.value.trim().toLowerCase()] || null;
      btnP.disabled = !current;
      btnP.textContent = current ? `${current.porcion_desc || 'Porción'} (${current.porcion_g} g)` : 'Porción';
      if (current && !grams.value) grams.value = current.porcion_g;
      preview();
    });
    grams.addEventListener('input', preview);
    btnP.addEventListener('click', () => { if (current) { grams.value = current.porcion_g; preview(); } });

    const save = (form, buildEntry) => form.addEventListener('submit', e => {
      e.preventDefault();
      busy(form, async () => {
        try {
          const fd = new FormData(form);
          const entry = buildEntry(fd);
          await db.addItem(uid, 'meals', { fecha, tipo_comida: fd.get('tipo_comida'), ...entry, creado: nowIso() });
          flash(`Agregado: ${entry.nombre} (${Math.round(entry.kcal)} kcal).`);
          ctx.rerender();
        } catch (err) { showError(err); }
      });
    });

    save($('#tab-base'), fd => {
      if (!current) throw new FormError('Selecciona un alimento de la lista (o usa la entrada manual).');
      const g = num(fd, 'gramos', 'los gramos', { min: 1, max: 5000 });
      const k = g / 100;
      return { nombre: current.nombre, gramos: g, food_id: current.id, kcal: r1(current.kcal * k),
        proteina: r1(current.proteina * k), carbos: r1(current.carbos * k), grasa: r1(current.grasa * k) };
    });

    save($('#tab-manual'), fd => ({
      nombre: text(fd, 'nombre', 'el nombre del alimento', { max: 100 }),
      gramos: num(fd, 'gramos', 'los gramos', { required: false, min: 0, max: 5000 }),
      kcal: num(fd, 'kcal', 'las calorías', { min: 0, max: 10000 }),
      proteina: num(fd, 'proteina', 'la proteína', { required: false, min: 0, max: 1000 }) || 0,
      carbos: num(fd, 'carbos', 'los carbohidratos', { required: false, min: 0, max: 1000 }) || 0,
      grasa: num(fd, 'grasa', 'la grasa', { required: false, min: 0, max: 1000 }) || 0,
      food_id: null,
    }));

    $('#copy-form').addEventListener('submit', e => {
      e.preventDefault();
      busy(e.target, async () => {
        try {
          const origen = new FormData(e.target).get('origen');
          const src = (await mealsByDate(uid))[origen] || [];
          if (!src.length) throw new FormError(`No hay comidas registradas el ${origen}.`);
          await db.addMany(uid, 'meals', src.map(({ id, ...m }) => ({ ...m, fecha, creado: nowIso() })));
          flash(`Se copiaron ${src.length} registros del ${origen}.`);
          ctx.rerender();
        } catch (err) { showError(err); }
      });
    });

    $$('[data-del]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await db.deleteItem(uid, 'meals', b.dataset.del); ctx.rerender(); } catch (err) { showError(err); b.disabled = false; }
    }));
  },
};

export const foodsView = {
  async render({ user }) {
    const foods = await allFoods(user.id);
    const custom = foods.filter(f => f.custom), base = foods.filter(f => !f.custom);
    return `
    <a href="#/nutricion" class="small">&larr; Volver a nutrición</a>
    <h2 class="my-3">Alimentos</h2>
    <div class="row g-3">
      <div class="col-lg-5">
        <form class="card" id="food-form"><div class="card-body">
          <h5 class="mb-2">Nuevo alimento personalizado</h5>
          <p class="small text-secondary">Valores por <strong>100 g</strong> (tabla nutricional del empaque).</p>
          <input name="nombre" class="form-control mb-2" placeholder="Nombre" maxlength="100">
          <div class="row g-2 mb-2">
            <div class="col-6"><input name="kcal" type="number" step="0.1" inputmode="decimal" class="form-control" placeholder="Kcal / 100 g"></div>
            <div class="col-6"><input name="proteina" type="number" step="0.1" inputmode="decimal" class="form-control" placeholder="Proteína g"></div>
            <div class="col-6"><input name="carbos" type="number" step="0.1" inputmode="decimal" class="form-control" placeholder="Carbos g"></div>
            <div class="col-6"><input name="grasa" type="number" step="0.1" inputmode="decimal" class="form-control" placeholder="Grasa g"></div>
            <div class="col-6"><input name="porcion_g" type="number" inputmode="numeric" class="form-control" placeholder="Porción (g)"></div>
            <div class="col-6"><input name="porcion_desc" class="form-control" placeholder="Ej: 1 barra" maxlength="60"></div>
          </div>
          <button class="btn btn-accent w-100">Guardar</button>
        </div></form>
        ${custom.length ? `<div class="card mt-3"><div class="card-body">
          <h6>Mis alimentos</h6>
          ${custom.map(f => `<div class="meal-row"><div class="flex-grow-1">${esc(f.nombre)}<div class="small text-secondary">${n(f.kcal)} kcal · P${n(f.proteina, 1)} C${n(f.carbos, 1)} G${n(f.grasa, 1)}</div></div>
            <button class="btn btn-sm btn-link text-danger" data-del="${esc(f.id)}"><i class="bi bi-trash"></i></button></div>`).join('')}
        </div></div>` : ''}
      </div>
      <div class="col-lg-7"><div class="card"><div class="card-body">
        <h5>Base local (${base.length})</h5>
        <p class="small text-secondary">Valores aproximados por 100 g. Amplíala editando <code>seed/foods.json</code>.</p>
        <input class="form-control form-control-sm mb-2" placeholder="Filtrar…" id="filter">
        <div class="table-responsive" style="max-height:520px"><table class="table table-sm" id="base-table">
          <thead class="sticky-top"><tr><th>Alimento</th><th class="text-end">Kcal</th><th class="text-end">P</th><th class="text-end">C</th><th class="text-end">G</th></tr></thead>
          <tbody>${base.map(f => `<tr><td>${esc(f.nombre)}<div class="small text-secondary">${esc(f.porcion_desc)} (${f.porcion_g} g)</div></td>
            <td class="text-end">${n(f.kcal)}</td><td class="text-end">${n(f.proteina, 1)}</td><td class="text-end">${n(f.carbos, 1)}</td><td class="text-end">${n(f.grasa, 1)}</td></tr>`).join('')}</tbody>
        </table></div>
      </div></div></div>
    </div>`;
  },

  mount(ctx) {
    const uid = ctx.user.id;
    $('#filter').addEventListener('input', e => {
      const q = e.target.value.toLowerCase();
      $$('#base-table tbody tr').forEach(tr => { tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none'; });
    });
    $('#food-form').addEventListener('submit', e => {
      e.preventDefault();
      busy(e.target, async () => {
        try {
          const fd = new FormData(e.target);
          const item = {
            id: 'c_' + newId(), // prefijo c_ para no chocar con los ids de la base
            nombre: text(fd, 'nombre', 'el nombre', { max: 100 }),
            kcal: num(fd, 'kcal', 'las calorías por 100 g', { min: 0, max: 950 }),
            proteina: num(fd, 'proteina', 'la proteína', { min: 0, max: 100 }),
            carbos: num(fd, 'carbos', 'los carbohidratos', { min: 0, max: 100 }),
            grasa: num(fd, 'grasa', 'la grasa', { min: 0, max: 100 }),
            porcion_g: num(fd, 'porcion_g', 'la porción', { required: false, min: 1, max: 2000 }) || 100,
            porcion_desc: text(fd, 'porcion_desc', 'la porción', { required: false, max: 60 }),
          };
          await db.addItem(uid, 'foods_custom', item);
          flash(`Alimento '${item.nombre}' guardado.`);
          ctx.rerender();
        } catch (err) { showError(err); }
      });
    });
    $$('[data-del]').forEach(b => b.addEventListener('click', async () => {
      try { await db.deleteItem(uid, 'foods_custom', b.dataset.del); ctx.rerender(); } catch (err) { showError(err); }
    }));
  },
};
