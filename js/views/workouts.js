// Rutina (sugerida / personalizada), registro de sesiones, historial y progresión por ejercicio.
import { normalize } from '../core/autocomplete.js';
import { db, newId } from '../core/db.js';
import { $, $$, barChart, busy, date, esc, flash, FormError, kgToUnit, unitToKg, lineChart, n, nowIso, num, showError, text, today } from '../core/ui.js';
import { exerciseHistory, exerciseKey, lastPerformance, nextRoutineDay, progressionHint, workoutsSorted } from '../logic/analytics.js';
import { GRUPOS } from '../logic/calc.js';
import { exerciseById, exerciseByName, generateRoutine, isSafe, library, validateRoutine } from '../logic/routines.js';
import { settings } from '../core/settings.js';
import { gymStreak, weeklyGoal } from '../logic/streak.js';
import { streakCard } from './streak.js';
import { techBtn } from './technique.js';
import { activitiesSorted, currentWeight, INTENSIDADES, sportKcal, SPORTS, workoutKcal } from '../logic/activity.js';

// ---------- unidades de peso ----------
// En la base de datos los pesos se guardan SIEMPRE en kg. La unidad elegida (kg/lb)
// solo afecta a cómo se capturan y se muestran. Preferencia por dispositivo; por defecto la del perfil.
const UNITS = ['kg', 'lb'];
const workoutUnit = user => ((settings.get().unidad_entreno || user?.profile?.unidad_peso) === 'lb' ? 'lb' : 'kg');
const toKg = (v, unit) => Math.round(unitToKg(v, unit) * 100) / 100; // 2 decimales: evita deriva al volver a lb
const fromKg = (kg, unit) => Math.round(kgToUnit(kg || 0, unit) * 10) / 10;
const w = (kg, unit, dec = 1) => n(kgToUnit(kg || 0, unit), dec);

const unitToggle = unit => `
  <div class="btn-group btn-group-sm" role="group" aria-label="Unidad de peso">
    ${UNITS.map(u => `<button type="button" class="btn ${u === unit ? 'btn-accent' : 'btn-outline-light'}" data-unit="${u}" aria-pressed="${u === unit}">${u}</button>`).join('')}
  </div>`;

/** Conecta el selector kg/lb. Por defecto vuelve a pintar la vista; `onChange` permite convertir en sitio. */
function bindUnitToggle(ctx, onChange) {
  $$('[data-unit]').forEach(b => b.addEventListener('click', () => {
    const to = b.dataset.unit, from = workoutUnit(ctx.user);
    if (to === from) return;
    settings.set({ unidad_entreno: to });
    $$('[data-unit]').forEach(x => {
      const on = x.dataset.unit === to;
      x.classList.toggle('btn-accent', on);
      x.classList.toggle('btn-outline-light', !on);
      x.setAttribute('aria-pressed', on);
    });
    onChange ? onChange(from, to) : ctx.rerender();
  }));
}

const tabs = (active, unit = 'kg') => `
  <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
    <h2 class="mb-0"><i class="bi bi-trophy"></i> Entrenamiento</h2>
    ${unitToggle(unit)}
  </div>
  <ul class="nav nav-tabs nav-scroll mb-3">
    ${[['rutina', 'Rutina'], ['entreno', 'Registrar'], ['deportes', 'Deportes'], ['historial', 'Historial'], ['progresion', 'Progresión']]
      .map(([k, l]) => `<li class="nav-item"><a class="nav-link ${k === active ? 'active' : ''}" href="#/${k}">${l}</a></li>`).join('')}
  </ul>`;

// ================= Rutina =================
let rState = {};
export const routineView = {
  async render({ user }) {
    const uid = user.id;
    const [routine, last] = await Promise.all([db.getDoc(uid, 'routine'), lastPerformance(uid)]);
    const nextIdx = await nextRoutineDay(routine, uid);
    rState = { hasRoutine: !!routine };
    const unit = workoutUnit(user);
    return `${tabs('rutina', unit)}
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <div><h4 class="mb-0">${esc(routine?.nombre || 'Sin rutina')}</h4>
        ${routine ? `<span class="small text-secondary">${routine.generada ? 'Sugerida' : 'Personalizada'} · ${routine.fecha}</span>` : ''}</div>
      <div class="d-flex gap-2 w-sm-100">
        <button class="btn btn-outline-light flex-fill" id="btn-gen"><i class="bi bi-magic"></i> Generar sugerida</button>
        <a class="btn btn-accent flex-fill" href="#/rutina/editar"><i class="bi bi-pencil"></i> Personalizar</a>
      </div>
    </div>
    ${routine ? `
      ${routine.notas?.length ? `<div class="alert alert-info small"><ul class="mb-0 ps-3">${routine.notas.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      <div class="row g-3">${routine.dias.map((d, i) => `
        <div class="col-lg-6"><div class="card h-100 ${i === nextIdx ? 'border-accent' : ''}"><div class="card-body">
          <div class="d-flex justify-content-between align-items-center mb-2 gap-2">
            <h5 class="mb-0">${esc(d.nombre)} ${i === nextIdx ? '<span class="badge bg-accent ms-1">Siguiente</span>' : ''}</h5>
            <a class="btn btn-sm btn-accent" href="#/entreno?dia=${i}">Entrenar</a>
          </div>
          ${d.ejercicios.map(e => {
            const l = last[exerciseKey(e)], hint = progressionHint(e, l, unit);
            return `<div class="ex-row">
              <div class="flex-grow-1 min-w-0"><div>${esc(e.nombre)} ${techBtn(e, 'ms-1')}</div>
                <div class="small text-secondary">${esc(GRUPOS[e.grupo] || '')} · ${e.series} × ${e.reps_min}-${e.reps_max} · desc. ${e.descanso_s} s</div></div>
              <div class="small text-end text-nowrap">${l ? `${w(l.max_peso, unit)} ${unit} × ${l.series.map(s => s.reps).join('/')}<br><span class="text-accent">${esc(hint)}</span>` : '<span class="text-secondary">—</span>'}</div>
            </div>`;
          }).join('')}
        </div></div></div>`).join('')}
      </div>` : '<div class="card"><div class="card-body text-center py-5 text-secondary">Genera una rutina sugerida o crea la tuya.</div></div>'}`;
  },
  mount(ctx) {
    bindUnitToggle(ctx);
    $('#btn-gen').addEventListener('click', async e => {
      if (rState.hasRoutine && !confirm('Esto reemplaza tu rutina actual. ¿Continuar?')) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await db.setDoc(ctx.user.id, 'routine', generateRoutine(ctx.user.profile, today()));
        flash('Rutina sugerida generada según tu objetivo, lesiones y grupos prioritarios.');
        ctx.rerender();
      } catch (err) { showError(err); btn.disabled = false; }
    });
  },
};

// ================= Editor de rutina =================
let edState = null;
export const editRoutineView = {
  async render({ user }) {
    const routine = (await db.getDoc(user.id, 'routine')) || { nombre: 'Mi rutina', dias: [{ nombre: 'Día 1', ejercicios: [] }] };
    const les = user.profile.lesiones || [];
    edState = { routine, lib: library().map(e => ({ ...e, seguro: isSafe(e, les) })) };
    return `${tabs('rutina', workoutUnit(user))}
    <form id="routine-form">
      <div class="d-flex flex-wrap gap-2 align-items-center mb-2">
        <input class="form-control flex-grow-1" style="max-width:360px" id="routine-name" value="${esc(routine.nombre)}" placeholder="Nombre de la rutina">
        <button type="button" class="btn btn-outline-light" id="add-day"><i class="bi bi-plus"></i> Día</button>
        <button class="btn btn-accent ms-md-auto"><i class="bi bi-save"></i> Guardar</button>
      </div>
      <p class="small text-secondary">⚠️ = no recomendado por tus lesiones. Puedes escribir ejercicios que no estén en la lista.</p>
      <div id="days" class="row g-3"></div>
    </form>
    <datalist id="exercise-list">${edState.lib.map(e => `<option value="${esc(e.nombre)}">${esc(GRUPOS[e.grupo])}${e.seguro ? '' : ' ⚠️'}</option>`).join('')}</datalist>`;
  },
  mount(ctx) {
    bindUnitToggle(ctx, () => {}); // el editor no muestra pesos: solo guarda la preferencia
    const state = structuredClone(edState.routine.dias);
    const byName = Object.fromEntries(edState.lib.map(e => [normalize(e.nombre), e]));
    const box = $('#days');
    const blank = () => ({ ejercicio_id: '', nombre: '', grupo: '', series: 3, reps_min: 8, reps_max: 12, descanso_s: 90 });

    const draw = () => {
      box.innerHTML = state.map((d, di) => `
        <div class="col-lg-6"><div class="card h-100"><div class="card-body">
          <div class="d-flex gap-2 mb-2">
            <input class="form-control fw-semibold" data-day="${di}" data-f="day" value="${esc(d.nombre)}">
            <button type="button" class="btn btn-outline-danger" data-a="del-day" data-day="${di}"><i class="bi bi-trash"></i></button>
          </div>
          ${d.ejercicios.map((e, ei) => {
            const lib = byName[normalize(e.nombre)];
            return `<div class="border rounded p-2 mb-2">
              <div class="d-flex gap-1 mb-1 align-items-center">
                ${lib && !lib.seguro ? '<span title="No recomendado por tu lesión">⚠️</span>' : ''}
                <input class="form-control form-control-sm" list="exercise-list" placeholder="Ejercicio" value="${esc(e.nombre)}" data-day="${di}" data-ex="${ei}" data-f="nombre">
                <button type="button" class="btn btn-sm btn-outline-secondary" data-a="up" data-day="${di}" data-ex="${ei}"><i class="bi bi-arrow-up"></i></button>
                <button type="button" class="btn btn-sm btn-outline-danger" data-a="del-ex" data-day="${di}" data-ex="${ei}"><i class="bi bi-x"></i></button>
              </div>
              <div class="row g-1 small">${[['series', 'Series'], ['reps_min', 'Reps mín'], ['reps_max', 'Reps máx'], ['descanso_s', 'Desc. s']].map(([f, l]) => `
                <div class="col-3"><label class="text-secondary text-truncate d-block">${l}</label>
                  <input type="number" inputmode="numeric" class="form-control form-control-sm" value="${e[f]}" data-day="${di}" data-ex="${ei}" data-f="${f}"></div>`).join('')}</div>
              <div class="small text-secondary mt-1">${lib ? esc(GRUPOS[lib.grupo]) : (e.nombre ? 'Ejercicio personalizado' : '')}
                ${e.nombre ? techBtn({ ejercicio_id: lib?.id || '', nombre: e.nombre }, 'ms-2') + ' <span class="small">técnica</span>' : ''}</div>
            </div>`;
          }).join('')}
          <button type="button" class="btn btn-sm btn-outline-light" data-a="add-ex" data-day="${di}"><i class="bi bi-plus"></i> Ejercicio</button>
        </div></div></div>`).join('');
    };

    box.addEventListener('input', e => {
      const t = e.target, di = +t.dataset.day, ei = +t.dataset.ex, f = t.dataset.f;
      if (!f) return;
      if (f === 'day') { state[di].nombre = t.value; return; }
      const ex = state[di].ejercicios[ei];
      if (f === 'nombre') {
        ex.nombre = t.value;
        const lib = byName[normalize(t.value)];
        ex.ejercicio_id = lib ? lib.id : '';
        ex.grupo = lib ? lib.grupo : '';
      } else ex[f] = parseInt(t.value) || 0;
    });
    box.addEventListener('change', e => { if (e.target.dataset.f === 'nombre') draw(); });
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const di = +b.dataset.day, ei = +b.dataset.ex, exs = state[di].ejercicios;
      if (b.dataset.a === 'add-ex') exs.push(blank());
      if (b.dataset.a === 'del-ex') exs.splice(ei, 1);
      if (b.dataset.a === 'up' && ei > 0) [exs[ei - 1], exs[ei]] = [exs[ei], exs[ei - 1]];
      if (b.dataset.a === 'del-day' && confirm('¿Eliminar este día?')) state.splice(di, 1);
      draw();
    });
    $('#add-day').addEventListener('click', () => { state.push({ nombre: `Día ${state.length + 1}`, ejercicios: [blank()] }); draw(); });

    $('#routine-form').addEventListener('submit', e => {
      e.preventDefault();
      busy(e.target, async () => {
        try {
          const data = validateRoutine({ nombre: $('#routine-name').value, dias: state });
          await db.setDoc(ctx.user.id, 'routine', { ...data, generada: false, fecha: today(), notas: edState.routine.notas || [] });
          flash('Rutina guardada.');
          ctx.go('/rutina');
        } catch (err) { showError(err.message ? new FormError(err.message) : err); }
      });
    });
    draw();
  },
};

// ================= Registrar sesión =================
let logState = {};
export const logView = {
  async render({ user, params }) {
    const uid = user.id;
    const routine = await db.getDoc(uid, 'routine');
    const unit = workoutUnit(user);
    if (!routine?.dias?.length) {
      logState = {};
      return `${tabs('entreno', unit)}<div class="card"><div class="card-body text-center py-5">
        <p class="text-secondary">Primero genera o crea tu rutina.</p><a class="btn btn-accent" href="#/rutina">Ir a rutina</a></div></div>`;
    }
    let idx = params.dia !== undefined ? parseInt(params.dia) : await nextRoutineDay(routine, uid);
    if (!(idx >= 0 && idx < routine.dias.length)) idx = 0;
    const last = await lastPerformance(uid);
    const dia = routine.dias[idx];
    logState = { routine, idx, count: dia.ejercicios.length, draft: null, last };

    const setRow = (i, s, prev) => `
      <div class="input-group input-group-sm mb-1 set-row" data-set-index="${s}">
        <span class="input-group-text set-label">${s + 1}</span>
        <input type="number" step="any" min="0" inputmode="decimal" name="peso_${i}" class="form-control" placeholder="${prev ? fromKg(prev.peso, unit) : unit}" value="${prev ? fromKg(prev.peso, unit) : ''}">
        <span class="input-group-text unit-lbl">${unit}</span>
        <input type="number" step="1" min="0" inputmode="numeric" name="reps_${i}" class="form-control" placeholder="${prev ? prev.reps : 'reps'}" value="${prev ? prev.reps : ''}">
        <span class="input-group-text">reps</span>
        <button type="button" class="btn btn-outline-success save-set" title="Guardar esta serie"><i class="bi bi-check-lg"></i></button>
      </div>`;

    return `${tabs('entreno', unit)}
    <form id="log-form">
      <div class="row g-2 mb-3 align-items-end">
        <div class="col-12 col-md-4"><label class="form-label small">Día de la rutina</label>
          <select class="form-select" id="dia-sel">${routine.dias.map((d, i) => `<option value="${i}" ${i === idx ? 'selected' : ''}>${esc(d.nombre)}</option>`).join('')}</select></div>
        <div class="col-7 col-md-3"><label class="form-label small">Fecha</label><input type="date" name="fecha" value="${today()}" class="form-control"></div>
        <div class="col-5 col-md-2"><label class="form-label small">Minutos</label><input type="number" inputmode="numeric" name="duracion_min" class="form-control" min="0"></div>
      </div>
      <div id="exercises">${dia.ejercicios.map((e, i) => {
        const l = last[exerciseKey(e)], hint = progressionHint(e, l, unit);
        return `<div class="card mb-2 exercise-card"><div class="card-body p-3">
          <input type="hidden" name="ejercicio_id_${i}" value="${esc(e.ejercicio_id)}">
          <input type="hidden" name="nombre_${i}" value="${esc(e.nombre)}">
          <input type="hidden" name="grupo_${i}" value="${esc(e.grupo)}">
          <div class="mb-2"><strong>${esc(e.nombre)}</strong> ${techBtn(e, 'ms-1 tech-btn-lg')}
            <div class="small text-secondary">${e.series} × ${e.reps_min}-${e.reps_max} · desc. ${e.descanso_s} s</div>
            ${l ? `<div class="small">Última (${l.fecha}): <span class="last-w" data-kgs="${l.series.map(s => s.peso).join('|')}">${l.series.map(s => w(s.peso, unit)).join('/')}</span> <span class="unit-lbl">${unit}</span> × ${l.series.map(s => s.reps).join('/')} · <span class="text-accent hint" data-i="${i}">${esc(hint)}</span></div>` : ''}
          </div>
          <div class="sets">${Array.from({ length: e.series }, (_, s) => setRow(i, s, l?.series[s])).join('')}</div>
          <button type="button" class="btn btn-sm btn-link px-0 add-set">+ serie</button>
        </div></div>`;
      }).join('')}</div>

      <div class="card mb-3"><div class="card-body p-3 d-flex flex-wrap gap-2">
        <input class="form-control flex-grow-1" style="min-width:180px" id="extra-name" placeholder="Agregar ejercicio extra…" list="exercise-list">
        <select class="form-select" style="max-width:170px" id="extra-group"><option value="">Grupo</option>
          ${Object.entries(GRUPOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <button type="button" class="btn btn-outline-light" id="add-extra">Agregar</button>
      </div></div>
      <datalist id="exercise-list">${library().map(e => `<option value="${esc(e.nombre)}">${esc(GRUPOS[e.grupo] || '')}</option>`).join('')}</datalist>

      <textarea name="notas" class="form-control mb-2" rows="2" maxlength="500" placeholder="Notas: energía, molestias, sensaciones…"></textarea>
      <p class="small text-secondary">El peso se precarga con la sesión anterior; llena las repeticiones. Series sin reps no se guardan.</p>
      <button class="btn btn-accent btn-lg w-100 sticky-save"><i class="bi bi-check2-circle"></i> Guardar sesión</button>
    </form>`;
  },

  mount(ctx) {
    const form = $('#log-form');
    if (!form) { bindUnitToggle(ctx); return; }
    let unit = workoutUnit(ctx.user);
    const parseNum = v => Number(String(v).replace(',', '.'));

    // Cambiar kg/lb convierte en sitio lo ya escrito (sin perder la sesión en curso).
    bindUnitToggle(ctx, (from, to) => {
      const conv = v => String(fromKg(unitToKg(parseNum(v), from), to));
      $$('input[name^="peso_"]', form).forEach(inp => {
        if (inp.value.trim() && !Number.isNaN(parseNum(inp.value))) inp.value = conv(inp.value);
        if (inp.placeholder === from) inp.placeholder = to;
        else if (inp.placeholder && !Number.isNaN(parseNum(inp.placeholder))) inp.placeholder = conv(inp.placeholder);
      });
      $$('.unit-lbl', form).forEach(x => { x.textContent = to; });
      $$('.last-w', form).forEach(x => { x.textContent = x.dataset.kgs.split('|').map(k => w(+k, to)).join('/'); });
      const dia = logState.routine.dias[logState.idx];
      $$('.hint', form).forEach(x => {
        const ex = dia.ejercicios[+x.dataset.i];
        x.textContent = progressionHint(ex, logState.last[exerciseKey(ex)], to) || '';
      });
      unit = to;
    });

    $('#dia-sel').addEventListener('change', e => ctx.go(`/entreno?dia=${e.target.value}`));

    // + serie: clona la última fila
    $('#exercises').addEventListener('click', async e => {
      const save = e.target.closest('.save-set');
      if (save) {
        const row = save.closest('.set-row');
        const card = save.closest('.exercise-card');
        const pesoInput = $('input[name^="peso_"]', row);
        const repsInput = $('input[name^="reps_"]', row);
        const pesoRaw = parseNum(pesoInput.value);
        const reps = parseInt(repsInput.value);
        if (!pesoInput.value.trim() || !repsInput.value.trim() || Number.isNaN(pesoRaw) || pesoRaw < 0 || Number.isNaN(reps) || reps <= 0) {
          showError(new FormError('Ingresa peso y repeticiones antes de guardar la serie.'));
          return;
        }

        const exerciseIdInput = $('input[name^="ejercicio_id_"]', card);
        const nameInput = $('input[name^="nombre_"]', card);
        const groupInput = $('input[name^="grupo_"]', card);
        const exerciseName = nameInput.value.trim();
        const exerciseId = exerciseIdInput.value;
        const setIndex = Array.from(row.parentElement.querySelectorAll('.set-row')).indexOf(row);
        const lib = exerciseById(exerciseId) || exerciseByName(exerciseName);

        if (!logState.draft) {
          logState.draft = await db.addItem(ctx.user.id, 'workouts', {
            fecha: form.elements.fecha.value || today(),
            dia_index: logState.idx,
            dia_nombre: logState.routine.dias[logState.idx].nombre,
            duracion_min: 0,
            notas: '',
            ejercicios: [],
            creado: nowIso(),
          });
        }

        const workout = structuredClone(logState.draft);
        const exerciseKeyName = exerciseId || `custom:${exerciseName.toLowerCase()}`;
        let exercise = workout.ejercicios.find(x => (x.ejercicio_id || `custom:${x.nombre.toLowerCase()}`) === exerciseKeyName);
        if (!exercise) {
          exercise = { ejercicio_id: lib?.id || '', nombre: lib?.nombre || exerciseName, grupo: lib?.grupo || groupInput.value, series: [] };
          workout.ejercicios.push(exercise);
        }
        exercise.series[setIndex] = { peso: toKg(pesoRaw, unit), reps }; // siempre en kg
        exercise.series = exercise.series.filter(Boolean);

        save.disabled = true;
        try {
          await db.updateItem(ctx.user.id, 'workouts', workout.id, workout);
          logState.draft = workout;
          save.classList.remove('btn-outline-success');
          save.classList.add('btn-success');
          flash(`Serie ${setIndex + 1} de ${exerciseName} guardada.`, 'success');
        } catch (err) {
          showError(err);
        } finally {
          save.disabled = false;
        }
        return;
      }

      // + serie: clona la última fila
      if (!e.target.classList.contains('add-set')) return;
      const sets = $('.sets', e.target.closest('.exercise-card'));
      const clone = $$('.set-row', sets).at(-1).cloneNode(true);
      $$('input', clone).forEach(i => { if (i.name.startsWith('reps_')) i.value = ''; });
      $$('.save-set', clone).forEach(b => { b.classList.remove('btn-success'); b.classList.add('btn-outline-success'); });
      $('.set-label', clone).textContent = $$('.set-row', sets).length + 1;
      sets.appendChild(clone);
    });

    // Ejercicio extra
    $('#add-extra').addEventListener('click', () => {
      const name = $('#extra-name').value.trim();
      if (!name) return;
      const i = logState.count++;
      const lib = exerciseByName(name);
      const grupo = lib ? lib.grupo : $('#extra-group').value;
      const row = s => `<div class="input-group input-group-sm mb-1 set-row"><span class="input-group-text set-label">${s}</span>
        <input type="number" step="any" min="0" inputmode="decimal" name="peso_${i}" class="form-control" placeholder="${unit}"><span class="input-group-text unit-lbl">${unit}</span>
        <input type="number" step="1" min="0" inputmode="numeric" name="reps_${i}" class="form-control" placeholder="reps"><span class="input-group-text">reps</span>
        <button type="button" class="btn btn-outline-success save-set" title="Guardar esta serie"><i class="bi bi-check-lg"></i></button></div>`;
      $('#exercises').insertAdjacentHTML('beforeend', `
        <div class="card mb-2 exercise-card"><div class="card-body p-3">
          <input type="hidden" name="ejercicio_id_${i}" value="${esc(lib?.id || '')}">
          <input type="hidden" name="nombre_${i}" value="${esc(lib?.nombre || name)}">
          <input type="hidden" name="grupo_${i}" value="${esc(grupo)}">
          <strong>${esc(lib?.nombre || name)}</strong> ${techBtn({ ejercicio_id: lib?.id || '', nombre: lib?.nombre || name }, 'ms-1 tech-btn-lg')} <span class="badge text-bg-secondary">extra</span>
          <div class="sets mt-2">${row(1)}${row(2)}${row(3)}</div>
          <button type="button" class="btn btn-sm btn-link px-0 add-set">+ serie</button>
        </div></div>`);
      $('#extra-name').value = '';
    });

    form.addEventListener('submit', e => {
      e.preventDefault();
      busy(form, async () => {
        try {
          const fd = new FormData(form);
          const ejercicios = [];
          for (let i = 0; i < logState.count; i++) {
            const nombre = String(fd.get(`nombre_${i}`) || '').trim().slice(0, 80);
            if (!nombre) continue;
            const pesos = fd.getAll(`peso_${i}`), reps = fd.getAll(`reps_${i}`);
            const series = [];
            pesos.forEach((pRaw, k) => {
              const rRaw = String(reps[k] || '').trim();
              if (!rRaw) return; // serie no realizada
              const pesoUnit = String(pRaw).trim() ? parseNum(pRaw) : 0;
              const rep = parseInt(rRaw);
              const peso = toKg(pesoUnit, unit); // se guarda siempre en kg
              if (Number.isNaN(peso) || Number.isNaN(rep) || peso < 0 || peso > 1000 || rep <= 0 || rep > 200) {
                throw new FormError(`Valores inválidos en ${nombre}.`);
              }
              series.push({ peso, reps: rep });
            });
            if (!series.length) continue;
            const lib = exerciseById(fd.get(`ejercicio_id_${i}`)) || exerciseByName(nombre);
            const g = fd.get(`grupo_${i}`);
            ejercicios.push({ ejercicio_id: lib?.id || '', nombre, grupo: lib ? lib.grupo : (g in GRUPOS ? g : ''), series });
          }
          if (!ejercicios.length) throw new FormError('Registra al menos una serie con repeticiones.');
          const { routine, idx } = logState;
          const session = {
            fecha: date(fd, 'fecha', 'la fecha', today()), dia_index: idx, dia_nombre: routine.dias[idx].nombre,
            duracion_min: num(fd, 'duracion_min', 'la duración', { required: false, min: 0, max: 600, int: true }),
            notas: text(fd, 'notas', 'las notas', { required: false, max: 500 }), ejercicios, creado: nowIso(),
          };
          if (logState.draft) {
            await db.updateItem(ctx.user.id, 'workouts', logState.draft.id, { ...session, id: logState.draft.id, creado: logState.draft.creado });
          } else {
            await db.addItem(ctx.user.id, 'workouts', session);
          }
          const total = ejercicios.reduce((a, x) => a + x.series.length, 0);
          const burn = workoutKcal(session, await currentWeight(ctx.user), routine);
          flash(`Sesión guardada: ${ejercicios.length} ejercicios, ${total} series · ≈ ${n(burn.kcal)} kcal quemadas${burn.estimado ? ` (≈ ${burn.min} min estimados)` : ''}. 💪`);
          ctx.go('/historial');
        } catch (err) { showError(err); }
      });
    });
  },
};

// ================= Historial =================
export const historyView = {
  async render({ user }) {
    const [all, routine, kg] = await Promise.all([workoutsSorted(user.id), db.getDoc(user.id, 'routine'), currentWeight(user)]);
    const ws = [...all].reverse();
    const unit = workoutUnit(user);
    const streak = gymStreak(all, weeklyGoal(routine, user.profile), today());
    return `${tabs('historial', unit)}
    <div class="mb-3">${streakCard(streak)}</div>
    ${ws.length ? ws.map(wk => {
      const vol = wk.ejercicios.reduce((a, e) => a + e.series.reduce((b, s) => b + (s.peso || 0) * s.reps, 0), 0);
      const burn = workoutKcal(wk, kg, routine);
      return `<div class="card mb-2"><div class="card-body p-3">
        <div class="d-flex justify-content-between align-items-start">
          <div><h6 class="mb-0">${esc(wk.dia_nombre)}</h6>
            <span class="small text-secondary">${wk.fecha} · ${burn.estimado ? '≈ ' : ''}${burn.min} min · volumen ${w(vol, unit, 0)} ${unit}</span>
            <div class="small text-warning"><i class="bi bi-fire"></i> ≈ ${n(burn.kcal)} kcal quemadas</div></div>
          <button class="btn btn-sm btn-link text-danger" data-del="${esc(wk.id)}"><i class="bi bi-trash"></i></button>
        </div>
        ${wk.ejercicios.map(e => `<div class="small mt-2"><div>${esc(e.nombre)}</div>
          ${e.series.map(s => `<span class="badge text-bg-secondary me-1">${w(s.peso, unit)} ${unit}×${s.reps}</span>`).join('')}</div>`).join('')}
        ${wk.notas ? `<p class="small text-secondary mt-2 mb-0"><i class="bi bi-chat-left-text"></i> ${esc(wk.notas)}</p>` : ''}
      </div></div>`;
    }).join('') : '<div class="card"><div class="card-body text-center text-secondary py-5">Aún no registras sesiones.</div></div>'}`;
  },
  mount(ctx) {
    bindUnitToggle(ctx);
    $$('[data-del]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('¿Eliminar esta sesión?')) return;
      try { await db.deleteItem(ctx.user.id, 'workouts', b.dataset.del); flash('Sesión eliminada.', 'info'); ctx.rerender(); }
      catch (err) { showError(err); }
    }));
  },
};

// ================= Progresión =================
let progSel = null;
export const progressionView = {
  async render({ user, params }) {
    const hist = await exerciseHistory(user.id);
    const ops = Object.values(hist).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    progSel = hist[params.ejercicio] || ops[0] || null;
    const unit = workoutUnit(user);
    if (!progSel) return `${tabs('progresion', unit)}<div class="card"><div class="card-body text-center text-secondary py-5">Registra sesiones para ver tu progresión por ejercicio.</div></div>`;
    const s = progSel.sesiones, d = kgToUnit(s.at(-1).mejor_e1rm - s[0].mejor_e1rm, unit);
    return `${tabs('progresion', unit)}
    <select class="form-select mb-3" id="ex-sel" style="max-width:420px" data-search="Buscar ejercicio…">
      ${ops.map(o => `<option value="${esc(o.key)}" data-hint="${o.sesiones.length} ${o.sesiones.length === 1 ? 'sesión' : 'sesiones'}" ${o.key === progSel.key ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}
    </select>
    <div class="row g-2 g-md-3 mb-3">
      ${[['Sesiones', s.length, ''], ['Peso máx. actual', `${w(s.at(-1).max_peso, unit)} ${unit}`, ''], ['1RM estimado', `${w(s.at(-1).mejor_e1rm, unit)} ${unit}`, ''],
        ['Cambio 1RM', `${d >= 0 ? '+' : ''}${d.toFixed(1)} ${unit}`, d > 0 ? 'text-success' : d < 0 ? 'text-danger' : '']]
        .map(([l, v, c]) => `<div class="col-6 col-md-3"><div class="card"><div class="card-body"><div class="stat-label">${l}</div><div class="stat-value ${c}">${v}</div></div></div></div>`).join('')}
    </div>
    <div class="row g-3">
      <div class="col-lg-7"><div class="card"><div class="card-body"><div class="chart-box"><canvas id="strengthChart"></canvas></div></div></div></div>
      <div class="col-lg-5"><div class="card"><div class="card-body"><div class="chart-box"><canvas id="volumeChart"></canvas></div></div></div></div>
    </div>
    <div class="card mt-3"><div class="card-body"><div class="table-responsive"><table class="table table-sm mb-0">
      <thead><tr><th>Fecha</th><th>Series (${unit})</th><th class="text-end">1RM (${unit})</th><th class="text-end">Vol. (${unit})</th></tr></thead>
      <tbody>${[...s].reverse().map(x => `<tr><td class="text-nowrap">${x.fecha}</td><td class="small">${x.series.map(st => `${w(st.peso, unit)}×${st.reps}`).join(', ')}</td>
        <td class="text-end">${w(x.mejor_e1rm, unit)}</td><td class="text-end">${w(x.volumen, unit, 0)}</td></tr>`).join('')}</tbody>
    </table></div></div></div>`;
  },
  mount(ctx) {
    bindUnitToggle(ctx);
    if (!progSel) return;
    $('#ex-sel').addEventListener('change', e => ctx.go(`/progresion?ejercicio=${encodeURIComponent(e.target.value)}`));
    const unit = workoutUnit(ctx.user);
    const s = progSel.sesiones, labels = s.map(x => x.fecha);
    lineChart('strengthChart', labels, [
      { label: 'Peso máximo', data: s.map(x => fromKg(x.max_peso, unit)) },
      { label: '1RM estimado', data: s.map(x => fromKg(x.mejor_e1rm, unit)), color: '#4dabf7' },
    ], unit);
    barChart('volumeChart', labels, s.map(x => Math.round(kgToUnit(x.volumen, unit))), `Volumen (${unit} × reps)`);
  },
};

// ================= Deportes =================
// Actividades fuera del gym (fútbol, correr, natación…): tiempo + intensidad -> kcal estimadas con METs.
let sportState = {};
export const sportsView = {
  async render({ user }) {
    const [acts, kg] = await Promise.all([activitiesSorted(user.id), currentWeight(user)]);
    sportState = { kg };
    const recent = [...acts].reverse().slice(0, 30);
    return `${tabs('deportes', workoutUnit(user))}
    <div class="row g-3">
      <div class="col-lg-5">
        <form class="card" id="sport-form"><div class="card-body">
          <h5 class="mb-3"><i class="bi bi-dribbble"></i> Registrar deporte</h5>
          <label class="form-label small" for="sp-deporte">Deporte</label>
          <select class="form-select mb-2" name="deporte" id="sp-deporte" data-search="Buscar deporte…">
            ${Object.entries(SPORTS).map(([k, s]) => `<option value="${k}">${esc(s.nombre)}</option>`).join('')}
          </select>
          <div class="row g-2 mb-2">
            <div class="col-6"><label class="form-label small" for="sp-fecha">Fecha</label>
              <input type="date" class="form-control" name="fecha" id="sp-fecha" value="${today()}"></div>
            <div class="col-6"><label class="form-label small" for="sp-min">Tiempo de juego (min)</label>
              <input type="number" class="form-control" name="minutos" id="sp-min" min="1" max="600" step="1" inputmode="numeric" placeholder="60"></div>
          </div>
          <label class="form-label small d-block">Intensidad</label>
          <div class="btn-group w-100 mb-1" role="group" aria-label="Intensidad">
            ${INTENSIDADES.map((it, i) => `
              <input type="radio" class="btn-check" name="intensidad" id="sp-int-${it.key}" value="${it.key}" ${i === 1 ? 'checked' : ''} autocomplete="off">
              <label class="btn btn-outline-light" for="sp-int-${it.key}">${it.label}</label>`).join('')}
          </div>
          <div class="small text-secondary mb-3" id="sp-int-hint">${INTENSIDADES[1].hint}</div>
          <div class="alert alert-secondary py-2 small mb-3" id="sp-estimate">Ingresa el tiempo para ver las calorías estimadas.</div>
          <input class="form-control mb-3" name="notas" maxlength="200" placeholder="Notas (opcional)">
          <button class="btn btn-accent w-100"><i class="bi bi-check2-circle"></i> Guardar actividad</button>
          <p class="small text-secondary mt-2 mb-0">Estimación con valores MET y tu peso actual (${n(kg, 1)} kg). Es aproximada.</p>
        </div></form>
      </div>
      <div class="col-lg-7"><div class="card"><div class="card-body">
        <h5 class="mb-3">Actividades recientes</h5>
        ${recent.length ? recent.map(a => `
          <div class="meal-row">
            <i class="bi ${SPORTS[a.deporte]?.icon || 'bi-activity'} fs-5 text-accent"></i>
            <div class="flex-grow-1 min-w-0">
              <div>${esc(SPORTS[a.deporte]?.nombre || 'Deporte')} <span class="badge text-bg-secondary">${esc(INTENSIDADES.find(i => i.key === a.intensidad)?.label || '')}</span></div>
              <div class="small text-secondary">${a.fecha} · ${a.minutos} min${a.notas ? ` · ${esc(a.notas)}` : ''}</div>
            </div>
            <div class="text-end text-nowrap"><strong class="text-warning">≈ ${n(sportKcal(a, kg))}</strong><div class="small text-secondary">kcal</div></div>
            <button class="btn btn-sm btn-link text-danger" data-del="${esc(a.id)}" aria-label="Eliminar actividad"><i class="bi bi-trash"></i></button>
          </div>`).join('')
        : '<p class="text-secondary text-center py-4 mb-0">Aún no registras deportes.</p>'}
      </div></div></div>
    </div>`;
  },

  mount(ctx) {
    bindUnitToggle(ctx, () => {}); // esta vista no muestra pesos de carga
    const form = $('#sport-form'), { kg } = sportState;
    const estimate = () => {
      const fd = new FormData(form);
      const a = { deporte: fd.get('deporte'), intensidad: fd.get('intensidad'), minutos: +fd.get('minutos') || 0 };
      $('#sp-int-hint').textContent = INTENSIDADES.find(i => i.key === a.intensidad)?.hint || '';
      $('#sp-estimate').innerHTML = a.minutos > 0
        ? `<i class="bi bi-fire text-warning"></i> ≈ <strong>${n(sportKcal(a, kg))} kcal</strong> quemadas en ${a.minutos} min de ${esc(SPORTS[a.deporte]?.nombre || 'deporte')}`
        : 'Ingresa el tiempo para ver las calorías estimadas.';
    };
    form.addEventListener('input', estimate);
    form.addEventListener('change', estimate);

    form.addEventListener('submit', e => {
      e.preventDefault();
      busy(form, async () => {
        try {
          const fd = new FormData(form);
          const deporte = String(fd.get('deporte'));
          const intensidad = String(fd.get('intensidad'));
          if (!SPORTS[deporte]) throw new FormError('Elige un deporte.');
          if (!INTENSIDADES.some(i => i.key === intensidad)) throw new FormError('Elige la intensidad.');
          const item = {
            fecha: date(fd, 'fecha', 'la fecha', today()), deporte, intensidad,
            minutos: num(fd, 'minutos', 'el tiempo de juego', { min: 1, max: 600, int: true }),
            notas: text(fd, 'notas', 'las notas', { required: false, max: 200 }), creado: nowIso(),
          };
          await db.addItem(ctx.user.id, 'activities', item);
          flash(`${SPORTS[deporte].nombre} registrado: ≈ ${n(sportKcal(item, kg))} kcal quemadas. 🔥`);
          ctx.rerender();
        } catch (err) { showError(err); }
      });
    });

    $$('[data-del]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('¿Eliminar esta actividad?')) return;
      try { await db.deleteItem(ctx.user.id, 'activities', b.dataset.del); flash('Actividad eliminada.', 'info'); ctx.rerender(); }
      catch (err) { showError(err); }
    }));
  },
};
