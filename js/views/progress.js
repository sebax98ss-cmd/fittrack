// Progreso corporal: peso, medidas, bioimpedancia y fotos (comprimidas y guardadas en el repo de datos).
import { db, newId } from '../core/db.js';
import { $, $$, busy, compressImage, date, esc, flash, FormError, kgToUnit, unitToKg, lineChart, n, nowIso, num, showError, text, today } from '../core/ui.js';
import { progressSorted } from '../logic/analytics.js';

// [clave, etiqueta, unidad, min, max]
const MEDIDAS = [
  ['cuello', 'Cuello', 'cm', 20, 70], ['pecho', 'Pecho', 'cm', 50, 200], ['cintura', 'Cintura (ombligo)', 'cm', 40, 250],
  ['cadera', 'Cadera', 'cm', 50, 250], ['brazo', 'Brazo (contraído)', 'cm', 15, 70], ['antebrazo', 'Antebrazo', 'cm', 15, 60],
  ['muslo', 'Muslo', 'cm', 30, 120], ['pantorrilla', 'Pantorrilla', 'cm', 20, 70],
];
const BIO = [
  ['grasa_pct', 'Grasa corporal', '%', 2, 70], ['masa_muscular_kg', 'Masa muscular', 'kg', 10, 150],
  ['agua_pct', 'Agua corporal', '%', 20, 80], ['grasa_visceral', 'Grasa visceral', 'nivel', 1, 60],
  ['masa_osea_kg', 'Masa ósea', 'kg', 0.5, 10], ['proteina_pct', 'Proteína', '%', 5, 30],
  ['tmb_kcal', 'TMB (báscula)', 'kcal', 800, 5000], ['edad_metabolica', 'Edad metabólica', 'años', 10, 100],
];
const TIPOS_FOTO = { frente: 'Frente', lado: 'Lado', espalda: 'Espalda' };

let pState = {};
export const progressView = {
  async render({ user }) {
    const entries = await progressSorted(user.id);
    const conFotos = entries.filter(e => e.fotos?.length);
    const unit = user.profile?.unidad_peso === 'lb' ? 'lb' : 'kg';
    pState = { entries, conFotos, unit };
    const fmt = (obj, defs) => defs.filter(([k]) => obj?.[k] != null).map(([k, l, u]) => `${l} ${obj[k]} ${u}`).join(' · ');
    return `
    <div class="d-flex justify-content-between align-items-center mb-3">
      <h2 class="mb-0"><i class="bi bi-graph-up-arrow"></i> Progreso</h2>
      <a href="#/progreso/nuevo" class="btn btn-accent"><i class="bi bi-plus-lg"></i> Registrar</a>
    </div>
    <div class="row g-3 mb-3">
      <div class="col-lg-6"><div class="card"><div class="card-body"><h6>Peso (${unit})</h6><div class="chart-box"><canvas id="chartPeso"></canvas></div></div></div></div>
      <div class="col-lg-6"><div class="card"><div class="card-body"><h6>Composición y cintura</h6><div class="chart-box"><canvas id="chartComp"></canvas></div></div></div></div>
    </div>

    ${conFotos.length ? `<div class="card mb-3"><div class="card-body">
      <h5 class="mb-3"><i class="bi bi-images"></i> Comparar fotos</h5>
      <div class="row g-2 mb-3">
        ${['a', 'b'].map((x, j) => `<div class="col-6 col-md-4"><select class="form-select" id="cmp-${x}">
          ${conFotos.map((e, i) => `<option value="${i}" ${(j === 0 ? i === 0 : i === conFotos.length - 1) ? 'selected' : ''}>${e.fecha}${e.peso ? ` · ${n(kgToUnit(e.peso, unit), 1)} ${unit}` : ''}</option>`).join('')}
        </select></div>`).join('')}
        <div class="col-12 col-md-4"><select class="form-select" id="cmp-tipo">${Object.entries(TIPOS_FOTO).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      </div>
      <div class="row g-2"><div class="col-6"><div class="photo-frame" id="cmp-img-a"></div></div><div class="col-6"><div class="photo-frame" id="cmp-img-b"></div></div></div>
    </div></div>` : ''}

    <div class="card"><div class="card-body">
      <h5 class="mb-2">Registros</h5>
      ${[...entries].reverse().map(e => `
        <div class="border-bottom py-3">
          <div class="d-flex justify-content-between align-items-start gap-2">
            <div><strong>${e.fecha}</strong>${e.peso ? ` · <span class="fs-5">${n(kgToUnit(e.peso, unit), 1)} ${unit}</span>` : ''}
              ${e.notas ? `<div class="small text-secondary">${esc(e.notas)}</div>` : ''}</div>
            <button class="btn btn-sm btn-link text-danger p-0" data-del="${esc(e.id)}"><i class="bi bi-trash"></i></button>
          </div>
          ${Object.keys(e.medidas || {}).length ? `<div class="small mt-1"><span class="text-secondary">Medidas:</span> ${fmt(e.medidas, MEDIDAS)}</div>` : ''}
          ${Object.keys(e.bio || {}).length ? `<div class="small"><span class="text-secondary">Bioimpedancia:</span> ${fmt(e.bio, BIO)}</div>` : ''}
          ${e.fotos?.length ? `<div class="d-flex gap-2 mt-2 flex-wrap">${e.fotos.map(f => `<img class="thumb" data-photo="${esc(f.archivo)}" alt="${esc(f.tipo)}">`).join('')}</div>` : ''}
        </div>`).join('')}
    </div></div>`;
  },

  async mount(ctx) {
    const uid = ctx.user.id, { entries, conFotos, unit } = pState;
    const labels = entries.map(e => e.fecha);
    const pesoChart = entries.map(e => e.peso == null ? null : Math.round(kgToUnit(e.peso, unit) * 10) / 10);
    lineChart('chartPeso', labels, [{ label: 'Peso', data: pesoChart }], unit);
    lineChart('chartComp', labels, [
      { label: '% grasa', data: entries.map(e => e.bio?.grasa_pct ?? null), color: '#ff8787' },
      { label: 'Masa muscular (kg)', data: entries.map(e => e.bio?.masa_muscular_kg ?? null), color: '#4dabf7' },
      { label: 'Cintura (cm)', data: entries.map(e => e.medidas?.cintura ?? null), color: '#ffd43b' },
    ]);

    // Miniaturas: se descargan del repo de forma diferida
    $$('[data-photo]').forEach(async img => {
      try {
        img.src = await db.photoUrl(uid, img.dataset.photo);
        img.addEventListener('click', () => window.open(img.src, '_blank'));
      } catch { img.alt = 'No disponible'; }
    });

    // Comparador
    if (conFotos.length) {
      const show = async (sel, target) => {
        const fotos = conFotos[+$(sel).value].fotos;
        const f = fotos.find(x => x.tipo === $('#cmp-tipo').value) || fotos[0];
        const box = $(target);
        box.innerHTML = '<div class="spinner-border spinner-border-sm text-secondary"></div>';
        try { box.innerHTML = `<img src="${await db.photoUrl(uid, f.archivo)}" class="img-fluid rounded" alt="">`; }
        catch { box.innerHTML = '<div class="text-secondary py-5">Sin foto</div>'; }
      };
      const update = () => { show('#cmp-a', '#cmp-img-a'); show('#cmp-b', '#cmp-img-b'); };
      ['#cmp-a', '#cmp-b', '#cmp-tipo'].forEach(s => $(s).addEventListener('change', update));
      update();
    }

    $$('[data-del]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('¿Eliminar este registro y sus fotos?')) return;
      b.disabled = true;
      try {
        const removed = await db.deleteItem(uid, 'progress', b.dataset.del);
        for (const f of removed?.fotos || []) await db.deletePhoto(uid, f.archivo).catch(() => null);
        flash('Registro eliminado.', 'info');
        ctx.rerender();
      } catch (err) { showError(err); b.disabled = false; }
    }));
  },
};

export const newProgressView = {
  render({ user }) {
    const unit = user.profile?.unidad_peso === 'lb' ? 'lb' : 'kg';
    const field = (prefix, [k, l, u]) => `<div class="col-6 col-md-3"><label class="form-label small">${l} (${u})</label>
      <input type="number" step="0.1" inputmode="decimal" name="${prefix}${k}" class="form-control"></div>`;
    return `
    <a href="#/progreso" class="small">&larr; Volver a progreso</a>
    <h2 class="my-3">Registrar progreso</h2>
    <form class="card" id="prog-form"><div class="card-body p-3 p-md-4">
      <div class="row g-2 g-md-3 mb-4">
        <div class="col-6 col-md-3"><label class="form-label">Fecha</label><input type="date" name="fecha" class="form-control" value="${today()}"></div>
        <div class="col-6 col-md-3"><label class="form-label">Peso (${unit})</label><input type="number" step="0.1" inputmode="decimal" name="peso" class="form-control"></div>
      </div>
      <h5 class="section-title"><i class="bi bi-rulers"></i> Medidas</h5>
      <div class="row g-2 g-md-3 mb-4">${MEDIDAS.map(m => field('m_', m)).join('')}</div>
      <h5 class="section-title"><i class="bi bi-activity"></i> Bioimpedancia</h5>
      <div class="row g-2 g-md-3 mb-4">${BIO.map(b => field('b_', b)).join('')}</div>
      <h5 class="section-title"><i class="bi bi-camera"></i> Fotos</h5>
      <div class="row g-2 g-md-3 mb-2">${Object.entries(TIPOS_FOTO).map(([k, l]) => `
        <div class="col-12 col-md-4"><label class="form-label small">${l}</label>
          <input type="file" name="foto_${k}" accept="image/*" class="form-control"></div>`).join('')}</div>
      <p class="small text-secondary">Las fotos se comprimen antes de subir. Tip: misma hora, luz y distancia para comparar de verdad.</p>
      <textarea name="notas" class="form-control mb-3" rows="2" maxlength="500" placeholder="Notas (opcional)"></textarea>
      <button class="btn btn-accent btn-lg w-100">Guardar</button>
    </div></form>`;
  },

  mount(ctx) {
    const uid = ctx.user.id;
    $('#prog-form').addEventListener('submit', e => {
      e.preventDefault();
      busy(e.target, async () => {
        const subidas = [];
        try {
          const fd = new FormData(e.target);
          const fecha = date(fd, 'fecha', 'la fecha', today());
          const unit = ctx.user.profile?.unidad_peso === 'lb' ? 'lb' : 'kg';
          const pesoInput = num(fd, 'peso', 'el peso', { required: false, min: unit === 'lb' ? 66 : 30, max: unit === 'lb' ? 661 : 300 });
          const peso = pesoInput === null ? null : Math.round(unitToKg(pesoInput, unit) * 10) / 10;
          const pick = (defs, prefix) => Object.fromEntries(defs
            .map(([k, l, , lo, hi]) => [k, num(fd, prefix + k, l.toLowerCase(), { required: false, min: lo, max: hi })])
            .filter(([, v]) => v !== null));
          const medidas = pick(MEDIDAS, 'm_'), bio = pick(BIO, 'b_');
          const notas = text(fd, 'notas', 'las notas', { required: false, max: 500 });
          const files = Object.keys(TIPOS_FOTO).map(t => [t, fd.get(`foto_${t}`)]).filter(([, f]) => f && f.size);
          if (peso === null && !Object.keys(medidas).length && !Object.keys(bio).length && !files.length) {
            throw new FormError('Ingresa al menos un dato: peso, medidas, bioimpedancia o fotos.');
          }
          // Sube cada foto comprimida; nombre aleatorio (nunca el original)
          for (const [tipo, file] of files) {
            if (!file.type.startsWith('image/')) throw new FormError(`${file.name} no es una imagen.`);
            const { b64, mime } = await compressImage(file);
            const archivo = `${fecha}_${tipo}_${newId()}.jpg`;
            await db.putPhoto(uid, archivo, b64, mime);
            subidas.push({ archivo, tipo });
          }
          await db.addItem(uid, 'progress', { fecha, peso, medidas, bio, fotos: subidas, notas, creado: nowIso() });
          flash('Progreso registrado. Tu plan se recalculó con el nuevo peso.');
          ctx.go('/progreso');
        } catch (err) {
          for (const f of subidas) await db.deletePhoto(uid, f.archivo).catch(() => null); // limpia fotos huérfanas
          showError(err);
        }
      }, 'Subiendo…');
    });
  },
};
