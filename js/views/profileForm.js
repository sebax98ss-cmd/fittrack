// Campos de perfil compartidos por registro y edición + vista previa del cálculo en vivo.
import { $, $$, esc, kgToUnit, unitToKg } from '../core/ui.js';
import { ACTIVIDAD, bmrMifflin, calcAge, EXPERIENCIA, GRUPOS, LESIONES, OBJETIVOS, SEXOS } from '../logic/calc.js';

const opt = (obj, sel, labelFn = v => v) =>
  Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(labelFn(v))}</option>`).join('');

export function profileFields(f = {}, { pesoLabel = null } = {}) {
  const les = f.lesiones || [], gp = f.grupos_prioritarios || [];
  const unit = f.unidad_peso === 'lb' ? 'lb' : 'kg';
  const pesoActual = f.peso_kg != null ? kgToUnit(+f.peso_kg, unit) : '';
  const pesoDeseado = f.peso_deseado_kg != null ? kgToUnit(+f.peso_deseado_kg, unit) : '';
  const v = k => esc(f[k] ?? '');
  return `
  <h5 class="section-title"><i class="bi bi-person"></i> Datos personales</h5>
  <div class="row g-2 g-md-3 mb-4">
    <div class="col-12 col-md-6"><label class="form-label">Nombre</label>
      <input name="nombre" class="form-control" value="${v('nombre')}" required maxlength="80"></div>
    <div class="col-6 col-md-3"><label class="form-label">Sexo</label>
      <select name="sexo" class="form-select calc-input" required><option value="">—</option>${opt(SEXOS, f.sexo)}</select></div>
    <div class="col-6 col-md-3"><label class="form-label">Nacimiento</label>
      <input type="date" name="fecha_nacimiento" class="form-control calc-input" value="${v('fecha_nacimiento')}" required>
      <div class="form-text" id="edad-calc"></div></div>
    <div class="col-6 col-md-3"><label class="form-label">Estatura (cm)</label>
      <input type="number" step="0.1" inputmode="decimal" name="estatura_cm" class="form-control calc-input" value="${v('estatura_cm')}" required></div>
    <div class="col-6 col-md-3"><label class="form-label">${esc(pesoLabel || `Peso actual (${unit})`)}</label>
      <input type="number" step="0.1" inputmode="decimal" name="peso_kg" class="form-control calc-input" value="${pesoActual}" required></div>
    <div class="col-6 col-md-3"><label class="form-label">Peso deseado (${unit})</label>
      <input type="number" step="0.1" inputmode="decimal" name="peso_deseado_kg" class="form-control calc-input" value="${pesoDeseado}" required></div>
    <div class="col-6 col-md-3"><label class="form-label">Semanas</label>
      <input type="number" min="2" max="104" inputmode="numeric" name="semanas_objetivo" class="form-control calc-input" value="${v('semanas_objetivo')}" required></div>
    <div class="col-6 col-md-3"><label class="form-label">Unidad de peso</label>
      <select name="unidad_peso" class="form-select calc-input" required>
        <option value="kg" ${unit === 'kg' ? 'selected' : ''}>Kilogramos (kg)</option>
        <option value="lb" ${unit === 'lb' ? 'selected' : ''}>Libras (lb)</option>
      </select></div>
  </div>

  <h5 class="section-title"><i class="bi bi-bullseye"></i> Objetivo y actividad</h5>
  <div class="row g-2 g-md-3 mb-4">
    <div class="col-12 col-md-4"><label class="form-label">Objetivo</label>
      <select name="objetivo" class="form-select calc-input" required>${opt(OBJETIVOS, f.objetivo)}</select></div>
    <div class="col-12 col-md-8"><label class="form-label">Nivel de actividad (trabajo + ejercicio + deporte)</label>
      <select name="nivel_actividad" class="form-select calc-input" required>
        ${Object.entries(ACTIVIDAD).map(([k, [fac, l]]) => `<option value="${k}" data-factor="${fac}" ${k === (f.nivel_actividad || 'moderado') ? 'selected' : ''}>${esc(l)}</option>`).join('')}
      </select></div>
    <div class="col-12 col-md-4"><label class="form-label">Experiencia</label>
      <select name="experiencia" class="form-select">${opt(EXPERIENCIA, f.experiencia)}</select></div>
    <div class="col-6 col-md-4"><label class="form-label">Días de gimnasio</label>
      <select name="dias_entrenamiento" class="form-select">
        ${[2, 3, 4, 5, 6].map(d => `<option value="${d}" ${d === +(f.dias_entrenamiento || 4) ? 'selected' : ''}>${d} días</option>`).join('')}
      </select></div>
    <div class="col-6 col-md-4"><label class="form-label">¿Practicas deporte?</label>
      <select name="practica_deporte" class="form-select" id="practica_deporte">
        <option value="no">No</option><option value="si" ${f.practica_deporte ? 'selected' : ''}>Sí</option>
      </select></div>
    <div class="col-8 deporte-fields"><label class="form-label">¿Cuál?</label>
      <input name="deporte" class="form-control" value="${v('deporte')}" placeholder="Fútbol, tenis, natación…" maxlength="80"></div>
    <div class="col-4 deporte-fields"><label class="form-label">Días/sem</label>
      <input type="number" min="1" max="7" inputmode="numeric" name="deporte_dias" class="form-control" value="${f.deporte_dias || ''}"></div>
  </div>

  <h5 class="section-title"><i class="bi bi-bandaid"></i> Lesiones</h5>
  <div class="chip-group mb-2">
    ${Object.entries(LESIONES).map(([k, l]) => `
      <input type="checkbox" class="btn-check" name="lesiones" value="${k}" id="les-${k}" ${les.includes(k) ? 'checked' : ''}>
      <label class="btn btn-sm btn-outline-warning" for="les-${k}">${esc(l)}</label>`).join('')}
  </div>
  <textarea name="lesiones_detalle" class="form-control mb-4" rows="2" maxlength="500" placeholder="Detalle (opcional): qué lesión, desde cuándo, qué movimientos duelen…">${v('lesiones_detalle')}</textarea>

  <h5 class="section-title"><i class="bi bi-crosshair"></i> Grupos prioritarios <small class="text-secondary text-lowercase">(máx. 4)</small></h5>
  <div class="chip-group mb-4" id="grupos-prioritarios">
    ${Object.entries(GRUPOS).map(([k, l]) => `
      <input type="checkbox" class="btn-check" name="grupos_prioritarios" value="${k}" id="gp-${k}" ${gp.includes(k) ? 'checked' : ''}>
      <label class="btn btn-sm btn-outline-info" for="gp-${k}">${esc(l)}</label>`).join('')}
  </div>

  <div class="card border-accent mb-4"><div class="card-body">
    <h6 class="mb-3"><i class="bi bi-calculator"></i> Vista previa de tu plan</h6>
    <div class="row text-center g-2">
      <div class="col-6 col-md-3"><div class="stat-label">TMB</div><div class="stat-value" id="pv-tmb">—</div></div>
      <div class="col-6 col-md-3"><div class="stat-label">Gasto diario</div><div class="stat-value" id="pv-tdee">—</div></div>
      <div class="col-6 col-md-3"><div class="stat-label" id="pv-aj-l">Déficit diario</div><div class="stat-value text-warning" id="pv-aj">—</div></div>
      <div class="col-6 col-md-3"><div class="stat-label">Calorías objetivo</div><div class="stat-value text-accent" id="pv-kcal">—</div></div>
    </div>
    <p class="small text-secondary mt-3 mb-0" id="pv-formula"></p>
  </div></div>`;
}

/** Eventos del formulario de perfil: deporte, máx. 4 grupos, vista previa. */
export function mountProfileFields(form) {
  const dep = $('#practica_deporte', form);
  const toggle = () => $$('.deporte-fields', form).forEach(el => { el.style.display = dep.value === 'si' ? '' : 'none'; });
  dep.addEventListener('change', toggle);
  toggle();

  const gp = $('#grupos-prioritarios', form);
  gp.addEventListener('change', e => {
    if ($$('input:checked', gp).length > 4) { e.target.checked = false; alert('Máximo 4 grupos prioritarios.'); }
  });

  const update = () => {
    const fd = new FormData(form);
    const set = (id, t) => { $('#' + id, form).textContent = t; };
    const nac = fd.get('fecha_nacimiento');
    const edad = nac ? calcAge(nac, new Date().toLocaleDateString('en-CA')) : null;
    set('edad-calc', edad !== null && edad >= 0 ? `Edad: ${edad} años` : '');
    const unit = fd.get('unidad_peso') === 'lb' ? 'lb' : 'kg';
    const pesoInput = +fd.get('peso_kg'), desInput = +fd.get('peso_deseado_kg');
    const peso = unitToKg(pesoInput, unit), des = unitToKg(desInput, unit);
    const sexo = fd.get('sexo'), est = +fd.get('estatura_cm'), sem = parseInt(fd.get('semanas_objetivo')), obj = fd.get('objetivo');
    const factor = +($('[name=nivel_actividad] option:checked', form)?.dataset.factor || 1.55);
    if (!sexo || edad === null || !est || !peso) return;
    const tmb = bmrMifflin(sexo, peso, est, edad), tdee = tmb * factor;
    set('pv-tmb', `${Math.round(tmb)} kcal`);
    set('pv-tdee', `${Math.round(tdee)} kcal`);
    if (!des || !sem) return;
    const diario = (Math.abs(peso - des) * 7700 / sem) / 7;
    const aj = obj === 'perdida_grasa' ? -diario : (peso - des >= 0 ? 250 : Math.min(Math.max(diario, 150), 500));
    const piso = Math.max(tmb, sexo === 'M' ? 1500 : 1200);
    let kcal = tdee + aj;
    const lim = obj === 'perdida_grasa' && kcal < piso;
    if (lim) kcal = piso;
    set('pv-aj-l', aj < 0 ? 'Déficit diario' : 'Superávit diario');
    set('pv-aj', `${Math.round(Math.abs(aj))} kcal`);
    set('pv-kcal', `${Math.round(kcal)} kcal`);

    const perdida = obj === 'perdida_grasa';
    const proteinaIdeal = (perdida ? 2.2 : 2.0) * peso;
    const proteinaMin = 1.6 * peso;
    const proteinaMax = (perdida ? 2.6 : 2.2) * peso;
    const grasaIdeal = Math.max(0.8 * peso, 0.20 * kcal / 9);
    const grasaMin = 0.6 * peso;
    const grasaMax = Math.min(1.2 * peso, 0.35 * kcal / 9);
    const carbosMin = Math.max(1.5 * peso, 0.25 * kcal / 4);
    const carbosMax = Math.min(0.65 * kcal / 4, (kcal - proteinaMin * 4 - grasaMin * 9) / 4);
    const kcalMin = Math.round(kcal * (perdida ? 0.90 : 0.95));
    const kcalMax = Math.round(kcal * (perdida ? 1.05 : 1.10));

    set('pv-formula', (obj === 'perdida_grasa'
      ? `((${peso} − ${des}) × 7700 / ${sem} semanas) / 7 = ${Math.round(diario)} kcal/día` +
        (lim ? ' · ⚠️ Queda por debajo de tu mínimo seguro; se limitará. Considera más semanas.' : '')
      : 'Para aumento de músculo el superávit se limita a 150-500 kcal/día.') +
      ` · Rangos: calorías ${kcalMin}-${kcalMax} kcal; proteína ${Math.round(proteinaMin)}-${Math.round(proteinaMax)} g; ` +
      `carbos ${Math.round(carbosMin)}-${Math.max(Math.round(carbosMin), Math.round(carbosMax))} g; grasa ${Math.round(grasaMin)}-${Math.round(grasaMax)} g.`);
  };
  $$('.calc-input', form).forEach(el => el.addEventListener('input', update));
  update();
}
