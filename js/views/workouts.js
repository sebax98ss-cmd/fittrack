// Rutina (sugerida / personalizada), registro de sesiones, historial y progresión por ejercicio.
import { normalize } from '../core/autocomplete.js';
import { db, newId } from '../core/db.js';
import { $, $$, barChart, busy, date, esc, flash, FormError, kgToUnit, unitToKg, lineChart, n, nowIso, num, showError, text, today } from '../core/ui.js';
import { exerciseHistory, exerciseKey, lastPerformance, nextRoutineDay, progressionHint, workoutsSorted } from '../logic/analytics.js';
import { GRUPOS } from '../logic/calc.js';
import { exerciseById, exerciseByName, generateRoutine, isSafe, library, validateRoutine } from '../logic/routines.js';
import { settings } from '../core/settings.js';
import { gymStreak, weekStart, weeklyGoal } from '../logic/streak.js';
import { inWeek, weekOptions, weekSummary } from '../logic/weekSummary.js';
import { streakCard } from './streak.js';
import { techBtn } from './technique.js';
import { activeWorkout, elapsedMin, finishWorkout, notifySupport, requestNotifications, startRest, startWorkout, unlockAudio } from '../core/workoutTimer.js';
import { analyzeSessions } from '../logic/sessionInsights.js';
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

// ---------- ejercicios no realizados / reemplazados ----------
// Una sesión guarda `omitidos: [{ejercicio_id, nombre, grupo, motivo}]` y, en cada ejercicio
// hecho en lugar de otro, `reemplaza: {ejercicio_id, nombre}`. `planificados` = ejercicios del día.
export const MOTIVOS = {
  tiempo: 'Falta de tiempo',
  molestia: 'Molestia o dolor',
  equipo: 'Máquina ocupada / sin equipo',
  energia: 'Cansancio',
  otro: 'Otro motivo',
  sin_registrar: 'Sin registrar',
};
const motivoLabel = k => MOTIVOS[k] || MOTIVOS.otro;

/** Fila de una serie (peso + reps). `prev` = serie de la sesión anterior para precargar. */
const setRow = (i, s, prev, unit) => `
  <div class="input-group input-group-sm mb-1 set-row" data-set-index="${s}">
    <span class="input-group-text set-label">${s + 1}</span>
    <input type="number" step="any" min="0" inputmode="decimal" name="peso_${i}" class="form-control" placeholder="${prev ? fromKg(prev.peso, unit) : unit}" value="${prev ? fromKg(prev.peso, unit) : ''}">
    <span class="input-group-text unit-lbl">${unit}</span>
    <input type="number" step="1" min="0" inputmode="numeric" name="reps_${i}" class="form-control" placeholder="${prev ? prev.reps : 'reps'}" value="${prev ? prev.reps : ''}">
    <span class="input-group-text">reps</span>
    <button type="button" class="btn btn-outline-success save-set" title="Guardar esta serie"><i class="bi bi-check-lg"></i></button>
  </div>`;

/** Línea "Última (fecha): …" de un ejercicio, con la pista de progresión. */
const lastLine = (e, l, unit, i) => l
  ? `<div class="small">Última (${l.fecha}): <span class="last-w" data-kgs="${l.series.map(s => s.peso).join('|')}">${l.series.map(s => w(s.peso, unit)).join('/')}</span> <span class="unit-lbl">${unit}</span> × ${l.series.map(s => s.reps).join('/')} · <span class="text-accent hint" data-i="${i}">${esc(progressionHint(e, l, unit))}</span></div>`
  : '';

/** Alternativas del mismo grupo muscular, seguras para las lesiones del usuario. */
function alternatives(ex, lesiones, max = 6) {
  const base = exerciseById(ex.ejercicio_id) || exerciseByName(ex.nombre);
  const grupo = base?.grupo || ex.grupo;
  if (!grupo) return [];
  return library()
    .filter(e => e.grupo === grupo && e.id !== base?.id && isSafe(e, lesiones))
    .sort((a, b) => (a.tipo === base?.tipo ? 0 : 1) - (b.tipo === base?.tipo ? 0 : 1))
    .slice(0, max);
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
    // current[i] = ejercicio que se está haciendo en la tarjeta i (cambia al reemplazar)
    logState = { routine, idx, count: dia.ejercicios.length, planned: dia.ejercicios.length, draft: null, last, current: dia.ejercicios.map(e => ({ ...e })) };

    return `${tabs('entreno', unit)}
    <form id="log-form">
      <div class="card mb-3 wt-card" id="wt-card"><div class="card-body p-3" id="wt-card-body"></div></div>
      <div class="row g-2 mb-3 align-items-end">
        <div class="col-12 col-md-4"><label class="form-label small">Día de la rutina</label>
          <select class="form-select" id="dia-sel">${routine.dias.map((d, i) => `<option value="${i}" ${i === idx ? 'selected' : ''}>${esc(d.nombre)}</option>`).join('')}</select></div>
        <div class="col-7 col-md-3"><label class="form-label small">Fecha</label><input type="date" name="fecha" value="${today()}" class="form-control"></div>
        <div class="col-5 col-md-2"><label class="form-label small">Minutos</label><input type="number" inputmode="numeric" name="duracion_min" id="dur-min" class="form-control" min="0"></div>
      </div>
      <div id="exercises">${dia.ejercicios.map((e, i) => {
        const l = last[exerciseKey(e)];
        return `<div class="card mb-2 exercise-card routine-ex" data-i="${i}"><div class="card-body p-3">
          <input type="hidden" name="ejercicio_id_${i}" value="${esc(e.ejercicio_id)}">
          <input type="hidden" name="nombre_${i}" value="${esc(e.nombre)}">
          <input type="hidden" name="grupo_${i}" value="${esc(e.grupo)}">
          <input type="hidden" name="estado_${i}" value="">
          <input type="hidden" name="reemplaza_id_${i}" value="">
          <input type="hidden" name="reemplaza_nombre_${i}" value="">
          <div class="mb-2">
            <div class="d-flex justify-content-between align-items-start gap-2">
              <div class="min-w-0"><strong class="ex-title">${esc(e.nombre)}</strong> <span class="ex-tech">${techBtn(e, 'ms-1 tech-btn-lg')}</span>
                <div class="ex-swapped small text-info d-none"></div></div>
              <span class="badge text-bg-warning ex-skip-badge d-none">No realizado</span>
            </div>
            <div class="small text-secondary">${e.series} × ${e.reps_min}-${e.reps_max} · desc. ${e.descanso_s} s</div>
            <div class="ex-last">${lastLine(e, l, unit, i)}</div>
          </div>
          <div class="ex-work">
            <div class="sets">${Array.from({ length: e.series }, (_, s) => setRow(i, s, l?.series[s], unit)).join('')}</div>
            <button type="button" class="btn btn-sm btn-link px-0 add-set">+ serie</button>
          </div>
          <div class="ex-actions d-flex flex-wrap gap-2 mt-2">
            <button type="button" class="btn btn-sm btn-outline-warning" data-act="skip"><i class="bi bi-slash-circle"></i> No lo hice</button>
            <button type="button" class="btn btn-sm btn-outline-info" data-act="swap"><i class="bi bi-arrow-left-right"></i> Reemplazar</button>
            <button type="button" class="btn btn-sm btn-outline-secondary d-none" data-act="restore"><i class="bi bi-arrow-counterclockwise"></i> Volver al original</button>
          </div>
          <div class="ex-skip-box d-none mt-2">
            <label class="form-label small mb-1">¿Por qué no lo hiciste?</label>
            <div class="d-flex gap-2">
              <select class="form-select form-select-sm" name="motivo_${i}">
                ${Object.entries(MOTIVOS).filter(([k]) => k !== 'sin_registrar').map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-sm btn-outline-light text-nowrap" data-act="unskip"><i class="bi bi-arrow-counterclockwise"></i> Deshacer</button>
            </div>
          </div>
          <div class="ex-swap-box d-none mt-2"></div>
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
      <p class="small text-secondary">El peso se precarga con la sesión anterior; llena las repeticiones. Series sin reps no se guardan.
        Si no alcanzaste un ejercicio, márcalo con <strong>No lo hice</strong> o cámbialo con <strong>Reemplazar</strong>: queda en tu historial.</p>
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
      $$('.hint', form).forEach(x => {
        const ex = logState.current[+x.dataset.i];
        x.textContent = progressionHint(ex, logState.last[exerciseKey(ex)], to) || '';
      });
      unit = to;
    });

    $('#dia-sel').addEventListener('change', e => ctx.go(`/entreno?dia=${e.target.value}`));

    // ---------- Cronómetro del entreno ----------
    function paintTimerCard() {
      const s = activeWorkout();
      const ns = notifySupport();
      const hint = {
        unsupported: '<i class="bi bi-info-circle"></i> Para recibir notificaciones abre FitTrack desde su ícono en la pantalla de inicio (iPhone con iOS 16.4 o superior). Igual verás y oirás el aviso en la app.',
        denied: '<i class="bi bi-bell-slash"></i> Notificaciones bloqueadas: actívalas en Ajustes del teléfono → Notificaciones → FitTrack.',
        default: '<button type="button" class="btn btn-sm btn-link p-0 align-baseline" data-wt-act="notif"><i class="bi bi-bell"></i> Activar notificaciones de descanso</button>',
        granted: '<i class="bi bi-bell"></i> Te avisaremos al terminar cada descanso.',
      }[ns];
      $('#wt-card-body').innerHTML = s ? `
        <div class="d-flex align-items-center gap-3 flex-wrap">
          <div class="flex-grow-1"><div class="small text-secondary">Entreno en curso · desde ${new Date(s.start).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}</div>
            <div class="wt-elapsed" data-wt-elapsed>0:00</div></div>
          <div class="d-flex gap-2">
            <button type="button" class="btn btn-sm btn-outline-secondary" data-wt-act="cancel">Descartar</button>
            <button type="button" class="btn btn-danger" data-wt-act="finish"><i class="bi bi-stop-fill"></i> Finalizar entreno</button>
          </div>
        </div>
        <div class="small text-secondary mt-2">Marca ✓ al terminar cada serie para iniciar el descanso. ${hint}</div>` : `
        <div class="d-flex align-items-center gap-3 flex-wrap">
          <div class="flex-grow-1"><div class="fw-semibold"><i class="bi bi-stopwatch"></i> Cronómetro</div>
            <div class="small text-secondary">Al finalizar se calculan los minutos del entreno. Con ✓ en cada serie arranca el descanso.</div></div>
          <button type="button" class="btn btn-accent" data-wt-act="start"><i class="bi bi-play-fill"></i> Iniciar entreno</button>
        </div>
        <div class="small text-secondary mt-2">${hint}</div>`;
      const dur = $('#dur-min');
      dur.readOnly = !!s;
      dur.placeholder = s ? 'auto' : '';
      if (s) dur.value = '';
    }
    paintTimerCard();

    $('#wt-card').addEventListener('click', async e => {
      const a = e.target.closest('[data-wt-act]')?.dataset.wtAct;
      if (a === 'start') {
        startWorkout(logState.idx); // dentro del toque: habilita sonido, pantalla encendida y permiso
        paintTimerCard();
        await requestNotifications();
        paintTimerCard();
      }
      if (a === 'notif') { unlockAudio(); await requestNotifications(); paintTimerCard(); }
      if (a === 'finish') {
        if (!confirm(`¿Finalizar el entreno? Duración: ${elapsedMin()} min.`)) return;
        form.requestSubmit(); // guarda la sesión con los minutos del cronómetro
      }
      if (a === 'cancel' && confirm('¿Descartar el cronómetro? Las series que ya guardaste no se borran.')) {
        finishWorkout();
        paintTimerCard();
      }
    });

    // ---------- No lo hice / Reemplazar ----------
    const lesiones = ctx.user.profile?.lesiones || [];
    const original = i => logState.routine.dias[logState.idx].ejercicios[i];
    const field = (card, name) => $(`input[name="${name}_${card.dataset.i}"]`, card);

    /** Lista de ejercicios marcados como no realizados (para el borrador y para guardar). */
    const collectOmitidos = () => $$('.routine-ex', form)
      .filter(card => field(card, 'estado').value === 'omitido')
      .map(card => {
        const o = original(+card.dataset.i);
        return { ejercicio_id: o.ejercicio_id || '', nombre: o.nombre, grupo: o.grupo || '', motivo: $(`select[name="motivo_${card.dataset.i}"]`, card).value };
      });

    // Si ya hay series guardadas una a una, el borrador también refleja lo omitido.
    const syncDraft = async () => {
      if (!logState.draft) return;
      const draft = { ...structuredClone(logState.draft), omitidos: collectOmitidos(), planificados: logState.planned };
      try { await db.updateItem(ctx.user.id, 'workouts', draft.id, draft); logState.draft = draft; }
      catch (err) { showError(err); }
    };

    /** Pinta la tarjeta i con el ejercicio `ex` (el original o su reemplazo). */
    const paintExercise = (card, ex, replaced) => {
      const i = +card.dataset.i;
      logState.current[i] = ex;
      field(card, 'ejercicio_id').value = ex.ejercicio_id || '';
      field(card, 'nombre').value = ex.nombre;
      field(card, 'grupo').value = ex.grupo || '';
      const o = original(i);
      field(card, 'reemplaza_id').value = replaced ? (o.ejercicio_id || '') : '';
      field(card, 'reemplaza_nombre').value = replaced ? o.nombre : '';
      $('.ex-title', card).textContent = ex.nombre;
      $('.ex-tech', card).innerHTML = techBtn(ex, 'ms-1 tech-btn-lg');
      const sw = $('.ex-swapped', card);
      sw.innerHTML = replaced ? `<i class="bi bi-arrow-left-right"></i> En lugar de ${esc(o.nombre)}` : '';
      sw.classList.toggle('d-none', !replaced);
      $('[data-act="restore"]', card).classList.toggle('d-none', !replaced);
      card.classList.toggle('ex-replaced', replaced);
      // series precargadas con la última vez que hizo ESTE ejercicio
      const l = logState.last[exerciseKey(ex)];
      $('.ex-last', card).innerHTML = lastLine(ex, l, unit, i);
      $('.sets', card).innerHTML = Array.from({ length: o.series || 3 }, (_, s) => setRow(i, s, l?.series[s], unit)).join('');
    };

    const setSkipped = (card, on) => {
      if (on && field(card, 'reemplaza_nombre').value) paintExercise(card, { ...original(+card.dataset.i) }, false);
      field(card, 'estado').value = on ? 'omitido' : '';
      card.classList.toggle('ex-skipped', on);
      $('.ex-skip-badge', card).classList.toggle('d-none', !on);
      $('.ex-work', card).classList.toggle('d-none', on);
      $('.ex-actions', card).classList.toggle('d-none', on);
      $('.ex-skip-box', card).classList.toggle('d-none', !on);
      $('.ex-swap-box', card).classList.add('d-none');
      $$('input[name^="peso_"], input[name^="reps_"]', card).forEach(x => { x.disabled = on; });
      syncDraft();
    };

    const openSwap = card => {
      const box = $('.ex-swap-box', card);
      if (!box.classList.contains('d-none')) { box.classList.add('d-none'); return; }
      const alts = alternatives(original(+card.dataset.i), lesiones);
      box.innerHTML = `
        <div class="swap-panel p-2 rounded">
          ${alts.length ? `<div class="small text-secondary mb-1">Alternativas del mismo grupo muscular:</div>
            <div class="d-flex flex-wrap gap-1 mb-2">${alts.map(a => `<button type="button" class="btn btn-sm btn-outline-light" data-pick="${esc(a.id)}">${esc(a.nombre)}</button>`).join('')}</div>` : ''}
          <div class="small text-secondary mb-1">U otro ejercicio:</div>
          <div class="d-flex gap-2">
            <input class="form-control form-control-sm swap-name" list="exercise-list" placeholder="Buscar ejercicio…">
            <button type="button" class="btn btn-sm btn-accent" data-act="swap-ok">Usar</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-act="swap-cancel" aria-label="Cancelar"><i class="bi bi-x"></i></button>
          </div>
        </div>`;
      box.classList.remove('d-none');
    };

    const applySwap = (card, lib, name) => {
      const o = original(+card.dataset.i);
      const ex = lib
        ? { ...o, ejercicio_id: lib.id, nombre: lib.nombre, grupo: lib.grupo }
        : { ...o, ejercicio_id: '', nombre: name.slice(0, 80) };
      if (normalize(ex.nombre) === normalize(o.nombre)) { paintExercise(card, { ...o }, false); }
      else paintExercise(card, ex, true);
      $('.ex-swap-box', card).classList.add('d-none');
    };

    form.addEventListener('change', e => {
      if (e.target.name?.startsWith('motivo_')) syncDraft();
    });

    $('#exercises').addEventListener('click', async e => {
      const act = e.target.closest('[data-act], [data-pick]');
      const card = act?.closest('.routine-ex');
      if (act && card) {
        const a = act.dataset.act;
        if (act.dataset.pick) return applySwap(card, exerciseById(act.dataset.pick));
        if (a === 'skip') return setSkipped(card, true);
        if (a === 'unskip') return setSkipped(card, false);
        if (a === 'swap') return openSwap(card);
        if (a === 'swap-cancel') return $('.ex-swap-box', card).classList.add('d-none');
        if (a === 'restore') return paintExercise(card, { ...original(+card.dataset.i) }, false);
        if (a === 'swap-ok') {
          const name = $('.swap-name', card).value.trim();
          if (!name) return showError(new FormError('Escribe o elige el ejercicio que hiciste.'));
          return applySwap(card, exerciseByName(name), name);
        }
      }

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
        const allRows = Array.from(row.parentElement.querySelectorAll('.set-row'));
        const setIndex = allRows.indexOf(row);
        const lib = exerciseById(exerciseId) || exerciseByName(exerciseName);

        // Serie terminada -> arranca el descanso sugerido de ese ejercicio (90 s si es un extra).
        unlockAudio(); // debe ocurrir dentro del toque para que iOS deje sonar el aviso
        const restSec = card.dataset.i !== undefined ? (logState.current[+card.dataset.i]?.descanso_s || 90) : 90;
        startRest(restSec, `${exerciseName} · serie ${setIndex + 1}/${allRows.length}`);
        paintTimerCard();

        if (!logState.draft) {
          logState.draft = await db.addItem(ctx.user.id, 'workouts', {
            fecha: form.elements.fecha.value || today(),
            dia_index: logState.idx,
            dia_nombre: logState.routine.dias[logState.idx].nombre,
            duracion_min: 0,
            notas: '',
            ejercicios: [],
            omitidos: collectOmitidos(),
            planificados: logState.planned,
            creado: nowIso(),
          });
        }

        const workout = structuredClone(logState.draft);
        const exerciseKeyName = exerciseId || `custom:${exerciseName.toLowerCase()}`;
        let exercise = workout.ejercicios.find(x => (x.ejercicio_id || `custom:${x.nombre.toLowerCase()}`) === exerciseKeyName);
        if (!exercise) {
          exercise = { ejercicio_id: lib?.id || '', nombre: lib?.nombre || exerciseName, grupo: lib?.grupo || groupInput.value, series: [] };
          const repName = $('input[name^="reemplaza_nombre_"]', card)?.value;
          if (repName) exercise.reemplaza = { ejercicio_id: $('input[name^="reemplaza_id_"]', card).value, nombre: repName };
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
          const timed = !!activeWorkout();
          if (timed) form.elements.duracion_min.value = elapsedMin(); // el cronómetro manda
          const fd = new FormData(form);
          const ejercicios = [];
          const omitidos = collectOmitidos();
          for (let i = 0; i < logState.count; i++) {
            const nombre = String(fd.get(`nombre_${i}`) || '').trim().slice(0, 80);
            if (!nombre) continue;
            if (fd.get(`estado_${i}`) === 'omitido') continue; // ya está en `omitidos`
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
            const repNombre = String(fd.get(`reemplaza_nombre_${i}`) || '');
            if (!series.length) {
              // Ejercicio de la rutina que quedó vacío sin marcarlo: también cuenta como no realizado.
              if (i < logState.planned) {
                const o = logState.routine.dias[logState.idx].ejercicios[i];
                omitidos.push({ ejercicio_id: o.ejercicio_id || '', nombre: o.nombre, grupo: o.grupo || '', motivo: 'sin_registrar' });
              }
              continue;
            }
            const lib = exerciseById(fd.get(`ejercicio_id_${i}`)) || exerciseByName(nombre);
            const g = fd.get(`grupo_${i}`);
            const ex = { ejercicio_id: lib?.id || '', nombre, grupo: lib ? lib.grupo : (g in GRUPOS ? g : ''), series };
            if (repNombre) ex.reemplaza = { ejercicio_id: String(fd.get(`reemplaza_id_${i}`) || ''), nombre: repNombre };
            ejercicios.push(ex);
          }
          if (!ejercicios.length) throw new FormError('Registra al menos una serie con repeticiones. Si hoy no entrenaste, no guardes la sesión.');
          const { routine, idx } = logState;
          const session = {
            fecha: date(fd, 'fecha', 'la fecha', today()), dia_index: idx, dia_nombre: routine.dias[idx].nombre,
            duracion_min: num(fd, 'duracion_min', 'la duración', { required: false, min: 0, max: 600, int: true }),
            notas: text(fd, 'notas', 'las notas', { required: false, max: 500 }), ejercicios,
            omitidos, planificados: logState.planned, creado: nowIso(),
          };
          if (logState.draft) {
            await db.updateItem(ctx.user.id, 'workouts', logState.draft.id, { ...session, id: logState.draft.id, creado: logState.draft.creado });
          } else {
            await db.addItem(ctx.user.id, 'workouts', session);
          }
          if (timed) finishWorkout();
          const total = ejercicios.reduce((a, x) => a + x.series.length, 0);
          const burn = workoutKcal(session, await currentWeight(ctx.user), routine);
          flash(`Sesión guardada: ${ejercicios.length} ejercicios, ${total} series${omitidos.length ? `, ${omitidos.length} sin hacer` : ''} · ≈ ${n(burn.kcal)} kcal quemadas${burn.estimado ? ` (≈ ${burn.min} min estimados)` : ''}. 💪`);
          ctx.go('/historial');
        } catch (err) { showError(err); }
      });
    });
  },
};

// ================= Historial =================
/** Insignia de tendencia del ejercicio frente a su sesión anterior (1RM estimado). */
function trendBadge(a) {
  if (!a) return '';
  const pr = a.pr ? ' <span class="badge text-bg-warning" title="Mejor 1RM estimado hasta la fecha">🏆 Récord</span>' : '';
  if (a.trend === 'new') return '<span class="badge text-bg-secondary">Primera vez</span>';
  if (a.trend === 'up') return `<span class="badge bg-accent">▲ ${a.pct}%</span>${pr}`;
  if (a.trend === 'down') return `<span class="badge text-bg-danger">▼ ${Math.abs(a.pct)}%</span>`;
  return `<span class="badge text-bg-secondary">= igual</span>${pr}`;
}

const ACCION_ICON = {
  up: '<i class="bi bi-arrow-up-circle-fill text-accent"></i>',
  down: '<i class="bi bi-arrow-down-circle-fill text-danger"></i>',
  hold: '<i class="bi bi-pause-circle-fill text-info"></i>',
};

/** Resumen corto para el botón de la tarjeta. */
function insightsChips(an) {
  const r = an.resumen;
  return [
    r.mejoraron && `<span class="text-accent">▲ ${r.mejoraron}</span>`,
    r.bajaron && `<span class="text-danger">▼ ${r.bajaron}</span>`,
    r.records && `<span class="text-warning">🏆 ${r.records}</span>`,
    r.subir && `<span class="text-accent"><i class="bi bi-arrow-up-circle"></i> ${r.subir}</span>`,
  ].filter(Boolean).join(' ');
}

/** Contenido del modal "Análisis de la sesión". */
function insightsBody(an) {
  const r = an.resumen;
  const stat = (v, l, c = '') => `<div class="col-3"><div class="insight-stat"><div class="fs-5 fw-bold ${c}">${v}</div><div class="small text-secondary">${l}</div></div></div>`;
  return `
    <div class="row g-2 mb-3 text-center">
      ${stat(r.mejoraron, 'mejoraron', 'text-accent')}${stat(r.bajaron, 'bajaron', r.bajaron ? 'text-danger' : '')}
      ${stat(r.records, 'récords', r.records ? 'text-warning' : '')}${stat(r.subir, 'subir peso', 'text-accent')}
    </div>
    ${an.prioridad ? `<div class="insight-tip mb-3"><i class="bi bi-star-fill text-warning"></i> ${esc(an.prioridad.texto)}</div>` : ''}
    <h6 class="insight-head text-secondary text-uppercase">Ejercicios · próxima sesión</h6>
    ${an.ejercicios.map(e => `<div class="insight-ex">
      <div class="d-flex justify-content-between align-items-start gap-2">
        <strong>${esc(e.nombre)}${e.prioritario ? ' <span class="badge text-bg-dark border fw-normal">prioritario</span>' : ''}</strong>
        <span class="text-nowrap">${trendBadge(e)}</span>
      </div>
      <div class="insight-row">${ACCION_ICON[e.accion] || ''}<div>${esc(e.texto)}</div></div>
      ${e.nota ? `<div class="small text-warning"><i class="bi bi-exclamation-triangle"></i> ${esc(e.nota)}</div>` : ''}
    </div>`).join('')}
    ${an.series.length ? `<h6 class="insight-head text-secondary text-uppercase mt-3">Series por músculo (últimos 7 días)</h6>
      ${an.series.map(x => `<div class="insight-row mb-1"><i class="bi ${x.tipo === 'add' ? 'bi-plus-circle-fill text-accent' : x.tipo === 'cut' ? 'bi-dash-circle-fill text-warning' : 'bi-check-circle-fill text-info'}"></i><div>${esc(x.texto)}</div></div>`).join('')}` : ''}
    <p class="small text-secondary mt-3 mb-0">Se compara con la sesión anterior de cada ejercicio usando el 1RM estimado (peso y reps).</p>`;
}

let histInsights = new Map();
let histWeek = null, histUnit = 'kg';

/** Contenido del modal "Resumen de la semana". */
function weekBody(s, unit) {
  const delta = (v, inv = false) => v === null || v === undefined ? ''
    : `<span class="small ${v === 0 ? 'text-secondary' : (v > 0) !== inv ? 'text-accent' : 'text-danger'}">${v > 0 ? '▲' : v < 0 ? '▼' : '='} ${Math.abs(v)}% vs semana anterior</span>`;
  const stat = (v, l, extra = '') => `<div class="col-6"><div class="insight-stat text-start px-2"><div class="small text-secondary">${l}</div><div class="fs-5 fw-bold">${v}</div>${extra}</div></div>`;
  const ICON = { ok: 'bi-check-circle-fill text-accent', info: 'bi-lightbulb-fill text-info', warn: 'bi-exclamation-triangle-fill text-warning' };
  const EST = { ok: ['bg-accent', ''], casi: ['bg-info', 'casi'], bajo: ['bg-warning', 'corto'], alto: ['bg-danger', 'alto'], sin: ['bg-secondary', ''] };
  const pctEj = s.planificados ? Math.round(100 * (s.planificados - s.omitidos) / s.planificados) : null;
  const motivos = Object.entries(s.motivos).sort((a, b) => b[1] - a[1]);

  return `
    <div class="week-verdict mb-3">
      <div class="week-score ${s.veredicto.cls}">${s.score}<span class="small">/100</span></div>
      <div class="min-w-0">
        <div class="fw-bold ${s.veredicto.cls}"><i class="bi ${s.veredicto.icon}"></i> ${s.veredicto.txt}</div>
        <div class="small text-secondary">${s.enCurso ? `Semana en curso: quedan ${s.quedan} ${s.quedan === 1 ? 'día' : 'días'}. ` : ''}Cuenta días entrenados (40 %), series hechas vs. planeadas (35 %) y ejercicios completados (25 %).</div>
      </div>
    </div>

    <div class="row g-2 mb-3">
      ${stat(`${s.dias}/${s.goal}`, 'Días entrenados', `<div class="progress mt-1" style="height:4px"><div class="progress-bar bg-accent" style="width:${Math.min(100, 100 * s.dias / s.goal)}%"></div></div>`)}
      ${stat(s.series, 'Series totales', delta(s.previa.dSeries))}
      ${stat(`${w(s.volumen, unit, 0)} <span class="small">${unit}</span>`, 'Volumen (peso × reps)', delta(s.previa.dVol))}
      ${stat(`${s.min} <span class="small">min</span>`, 'Tiempo · ≈ ' + n(s.kcal) + ' kcal')}
      ${pctEj !== null ? stat(`${pctEj}%`, 'Ejercicios completados', `<div class="small text-secondary">${s.planificados - s.omitidos} de ${s.planificados}</div>`) : ''}
      ${stat(`<span class="text-accent">▲${s.progreso.mejoraron}</span> <span class="text-danger">▼${s.progreso.bajaron}</span> <span class="text-warning">🏆${s.progreso.records}</span>`, 'Progresión de ejercicios')}
    </div>

    <h6 class="insight-head text-secondary text-uppercase">Series por músculo · hechas vs. planeadas</h6>
    ${s.musculos.length ? s.musculos.map(m => {
      const max = Math.max(m.hechas, m.esperadas, 1);
      const [cls, tag] = EST[m.estado];
      return `<div class="musc-row">
        <div class="d-flex justify-content-between small">
          <span>${esc(m.nombre)}${m.prio ? ' <i class="bi bi-star-fill text-warning" title="Prioritario"></i>' : ''}${tag ? ` <span class="badge ${cls} fw-normal">${tag}</span>` : ''}</span>
          <span><strong>${m.hechas}</strong> / ${m.esperadas || '—'}</span>
        </div>
        <div class="musc-bar"><div class="${cls}" style="width:${100 * m.hechas / max}%"></div>${m.esperadas ? `<span class="musc-goal" style="left:${100 * m.esperadas / max}%"></span>` : ''}</div>
      </div>`;
    }).join('') : '<p class="small text-secondary">Sin rutina ni series registradas.</p>'}
    <div class="small text-secondary mt-1 mb-3">La rayita marca lo planeado según tu rutina y tu meta de días. ⭐ = grupo prioritario (recomendado ${'12–20'} series por semana).</div>

    ${motivos.length ? `<h6 class="insight-head text-secondary text-uppercase">Ejercicios no realizados</h6>
      <div class="small mb-3">${motivos.map(([k, v]) => `<span class="badge text-bg-dark border me-1 mb-1">${esc(motivoLabel(k))}: ${v}</span>`).join('')}</div>` : ''}

    <h6 class="insight-head text-secondary text-uppercase">Sugerencias</h6>
    ${s.sugerencias.length ? s.sugerencias.map(x => `<div class="insight-row mb-1"><i class="bi ${ICON[x.tipo]}"></i><div class="small">${esc(x.txt)}</div></div>`).join('')
      : '<p class="small text-secondary mb-0">Sin sugerencias: registra sesiones para analizar la semana.</p>'}`;
}

export const historyView = {
  async render({ user, params }) {
    const [all, routine, kg] = await Promise.all([workoutsSorted(user.id), db.getDoc(user.id, 'routine'), currentWeight(user)]);
    const unit = workoutUnit(user);
    const hoy = today();
    const streak = gymStreak(all, weeklyGoal(routine, user.profile), hoy);
    const insights = analyzeSessions(all, routine, user.profile, unit);

    // Semana elegida (lunes). Por defecto la actual.
    const semanas = weekOptions(all, hoy);
    const pedida = /^\d{4}-\d{2}-\d{2}$/.test(params.semana || '') ? weekStart(params.semana) : semanas[0].lunes;
    const si = Math.max(0, semanas.findIndex(s => s.lunes === pedida));
    const lunes = semanas[si].lunes;
    const ws = inWeek(all, lunes).reverse();
    histWeek = weekSummary({ all, routine, profile: user.profile, lunes, hoy, kg, insights });
    histUnit = unit;
    histInsights = new Map(ws.map(wk => [wk.id, { an: insights.get(wk.id), titulo: `${wk.dia_nombre} · ${wk.fecha}` }]));
    const s = histWeek;
    return `${tabs('historial', unit)}
    <div class="mb-3">${streakCard(streak)}</div>
    <div class="card mb-3 week-picker"><div class="card-body p-3">
      <div class="d-flex align-items-center gap-2">
        <button type="button" class="btn btn-outline-light" data-week="${semanas[si + 1]?.lunes || ''}" ${semanas[si + 1] ? '' : 'disabled'} aria-label="Semana anterior"><i class="bi bi-chevron-left"></i></button>
        <select class="form-select" id="week-sel" aria-label="Semana">
          ${semanas.map(o => `<option value="${o.lunes}" ${o.lunes === lunes ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-outline-light" data-week="${semanas[si - 1]?.lunes || ''}" ${si > 0 ? '' : 'disabled'} aria-label="Semana siguiente"><i class="bi bi-chevron-right"></i></button>
      </div>
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-2">
        <div class="small text-secondary">
          <strong class="text-body">${s.dias}/${s.goal}</strong> días · ${s.series} series · ${s.min} min · ≈ ${n(s.kcal)} kcal
        </div>
        <button type="button" class="btn btn-sm btn-accent" id="week-summary-btn"><i class="bi bi-clipboard-data"></i> Resumen de la semana</button>
      </div>
    </div></div>
    ${ws.length ? ws.map(wk => {
      const an = insights.get(wk.id);
      const vol = wk.ejercicios.reduce((a, e) => a + e.series.reduce((b, s) => b + (s.peso || 0) * s.reps, 0), 0);
      const burn = workoutKcal(wk, kg, routine);
      const om = wk.omitidos || [];
      const plan = wk.planificados || 0;
      const done = plan ? Math.max(0, plan - om.length) : 0;
      return `<div class="card mb-2"><div class="card-body p-3">
        <div class="d-flex justify-content-between align-items-start">
          <div><h6 class="mb-0">${esc(wk.dia_nombre)}
            ${plan ? `<span class="badge ${done >= plan ? 'bg-accent' : 'text-bg-warning'} ms-1">${done >= plan ? 'Completa' : `${done}/${plan} de la rutina`}</span>` : ''}</h6>
            <span class="small text-secondary">${wk.fecha} · ${burn.estimado ? '≈ ' : ''}${burn.min} min · volumen ${w(vol, unit, 0)} ${unit}</span>
            <div class="small text-warning"><i class="bi bi-fire"></i> ≈ ${n(burn.kcal)} kcal quemadas</div></div>
          <button class="btn btn-sm btn-link text-danger" data-del="${esc(wk.id)}"><i class="bi bi-trash"></i></button>
        </div>
        ${wk.ejercicios.map(e => `<div class="small mt-2"><div>${esc(e.nombre)}${e.reemplaza ? ` <span class="text-info"><i class="bi bi-arrow-left-right"></i> en lugar de ${esc(e.reemplaza.nombre)}</span>` : ''}</div>
          ${e.series.map(s => `<span class="badge text-bg-secondary me-1">${w(s.peso, unit)} ${unit}×${s.reps}</span>`).join('')}</div>`).join('')}
        ${om.length ? `<div class="small mt-2 omitted-list"><div class="text-warning"><i class="bi bi-slash-circle"></i> No realizados</div>
          ${om.map(o => `<div class="text-secondary"><span class="text-decoration-line-through">${esc(o.nombre)}</span> · ${esc(motivoLabel(o.motivo))}</div>`).join('')}</div>` : ''}
        ${wk.notas ? `<p class="small text-secondary mt-2 mb-0"><i class="bi bi-chat-left-text"></i> ${esc(wk.notas)}</p>` : ''}
        ${an?.ejercicios.length ? `<button type="button" class="btn btn-sm insights-btn mt-2 w-100 d-flex justify-content-between align-items-center" data-insights="${esc(wk.id)}">
          <span><i class="bi bi-graph-up-arrow text-accent"></i> Ver análisis</span><span class="small">${insightsChips(an)} <i class="bi bi-chevron-right"></i></span></button>` : ''}
      </div></div>`;
    }).join('') : `<div class="card"><div class="card-body text-center text-secondary py-5">${all.length
      ? (s.enCurso ? 'Aún no registras sesiones esta semana.' : 'No registraste sesiones esta semana.')
      : 'Aún no registras sesiones.'}</div></div>`}
    <div class="modal fade" id="insights-modal" tabindex="-1" aria-labelledby="insights-title" aria-hidden="true">
      <div class="modal-dialog modal-dialog-scrollable modal-dialog-centered modal-fullscreen-sm-down"><div class="modal-content">
        <div class="modal-header">
          <div><h5 class="modal-title" id="insights-title"></h5>
            <div class="small text-secondary" id="insights-sub"></div></div>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
        </div>
        <div class="modal-body" id="insights-body"></div>
      </div></div>
    </div>`;
  },
  mount(ctx) {
    bindUnitToggle(ctx);
    // El modal se mueve a <body> para que no lo recorte ningún contenedor; se reemplaza el de una visita anterior.
    document.querySelectorAll('body > #insights-modal').forEach(m => m.remove());
    const modalEl = $('#insights-modal');
    if (modalEl) document.body.appendChild(modalEl);
    const openModal = (title, sub, body) => {
      $('#insights-title').innerHTML = title;
      $('#insights-sub').textContent = sub;
      $('#insights-body').innerHTML = body;
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    };
    $$('[data-insights]').forEach(b => b.addEventListener('click', () => {
      const it = histInsights.get(b.dataset.insights);
      if (it?.an) openModal('<i class="bi bi-graph-up-arrow text-accent"></i> Análisis de la sesión', it.titulo, insightsBody(it.an));
    }));
    $('#week-summary-btn')?.addEventListener('click', () => {
      openModal('<i class="bi bi-clipboard-data text-accent"></i> Resumen de la semana',
        `${histWeek.label}${histWeek.enCurso ? ' · en curso' : ''}`, weekBody(histWeek, histUnit));
    });
    const goWeek = v => { if (v) ctx.go(`/historial?semana=${v}`); };
    $('#week-sel')?.addEventListener('change', e => goWeek(e.target.value));
    $$('[data-week]').forEach(b => b.addEventListener('click', () => goWeek(b.dataset.week)));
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
