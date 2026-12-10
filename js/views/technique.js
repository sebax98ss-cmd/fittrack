// Panel "Ver técnica": fotos de inicio/final del ejercicio (animadas), claves de técnica y enlace a video.
// Imágenes: Free Exercise DB (github.com/yuhonas/free-exercise-db), dominio público (Unlicense),
// guardadas en img/ejercicios/<carpeta>/0.jpg y 1.jpg. Se cargan solo al abrir el panel.
import { esc } from '../core/ui.js';
import { LESIONES } from '../logic/calc.js';
import { exerciseById, exerciseByName } from '../logic/routines.js';

const findExercise = (id, name) => (id && exerciseById(id)) || exerciseByName(name) || null;

/** Botón para abrir la técnica de un ejercicio (de la biblioteca o personalizado). */
export function techBtn(e, cls = '') {
  return `<button type="button" class="btn btn-sm btn-link p-0 text-accent tech-btn ${cls}" data-tech-id="${esc(e.ejercicio_id || e.id || '')}"
    data-tech-name="${esc(e.nombre || '')}" aria-label="Ver técnica de ${esc(e.nombre || 'ejercicio')}" title="Ver técnica"><i class="bi bi-play-circle"></i></button>`;
}

let modal = null, bsModal = null, timer = null;

function content(name, ex) {
  const nombre = ex?.nombre || name;
  const video = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${nombre} técnica ejercicio`)}`;
  const img = ex?.img ? `img/ejercicios/${encodeURIComponent(ex.img)}` : null;
  const contra = (ex?.contra || []).map(c => LESIONES[c] || c);
  return `
    ${img ? `<div class="tech-frames mb-3" data-frames>
        <img src="${img}/0.jpg" alt="${esc(nombre)}: posición inicial" class="active" decoding="async">
        <img src="${img}/1.jpg" alt="${esc(nombre)}: posición final" decoding="async">
        <span class="tech-label" data-label>Inicio</span>
        <button type="button" class="btn btn-sm btn-dark tech-pause" data-pause aria-label="Pausar animación"><i class="bi bi-pause-fill"></i></button>
      </div>`
    : `<div class="alert alert-secondary small">No tenemos imagen de este ejercicio todavía. Mira un video de referencia:</div>`}
    ${ex?.tecnica?.length ? `<h6 class="mb-2">Claves de técnica</h6>
      <ol class="small ps-3 mb-3">${ex.tecnica.map(t => `<li class="mb-1">${esc(t)}</li>`).join('')}</ol>` : ''}
    ${contra.length ? `<div class="small text-warning mb-3"><i class="bi bi-exclamation-triangle"></i> Precaución si tienes molestias en: ${esc(contra.join(', '))}.</div>` : ''}
    <a class="btn btn-outline-light w-100" href="${video}" target="_blank" rel="noopener noreferrer"><i class="bi bi-youtube text-danger"></i> Ver videos de cómo se hace</a>`;
}

function stop() { clearInterval(timer); timer = null; }

function play() {
  stop();
  const frames = modal.querySelector('[data-frames]');
  if (!frames) return;
  const imgs = frames.querySelectorAll('img'), label = frames.querySelector('[data-label]');
  let i = 0;
  timer = setInterval(() => {
    i = 1 - i;
    imgs.forEach((im, k) => im.classList.toggle('active', k === i));
    label.textContent = i ? 'Final' : 'Inicio';
  }, 1100);
}

function open(id, name) {
  const ex = findExercise(id, name);
  modal.querySelector('.modal-title').textContent = ex?.nombre || name || 'Ejercicio';
  modal.querySelector('.modal-body').innerHTML = content(name, ex);
  bsModal.show();
  play();
}

export function initTechnique() {
  modal = document.createElement('div');
  modal.className = 'modal fade';
  modal.tabIndex = -1;
  modal.setAttribute('aria-hidden', 'true');
  modal.innerHTML = `<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable"><div class="modal-content">
    <div class="modal-header"><h5 class="modal-title"></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button></div>
    <div class="modal-body"></div></div></div>`;
  document.body.appendChild(modal);
  bsModal = new window.bootstrap.Modal(modal);
  modal.addEventListener('hidden.bs.modal', () => { stop(); modal.querySelector('.modal-body').innerHTML = ''; });

  modal.addEventListener('click', e => {
    const b = e.target.closest('[data-pause]');
    if (!b) return;
    const paused = !timer;
    if (paused) play(); else stop();
    b.innerHTML = `<i class="bi bi-${paused ? 'pause' : 'play'}-fill"></i>`;
    b.setAttribute('aria-label', paused ? 'Pausar animación' : 'Reanudar animación');
  });

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-tech-name]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    open(b.dataset.techId, b.dataset.techName);
  });
}
