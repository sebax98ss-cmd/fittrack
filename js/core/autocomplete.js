// Autocompletado propio para los <input list="..."> de la app.
// Reemplaza el <datalist> nativo porque: (1) distingue tildes ("brocoli" no encuentra "Brócoli") y
// (2) en iPhone solo muestra 3 sugerencias sobre el teclado.
// Se activa solo, por delegación: cualquier input con atributo list (también los que se pintan después).

/** Minúsculas y sin tildes/diéresis: "Brócoli" -> "brocoli". */
export const normalize = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const MAX = 80;
let box = null, input = null, items = [], active = -1;

// Fuente de opciones: un <datalist> (input list=...) o un <select data-search> convertido en buscador.
function options(inp) {
  const src = document.getElementById(inp.dataset.acList || inp.dataset.acSelect);
  if (!src) return [];
  const isSelect = src.tagName === 'SELECT';
  if (src._acCache?.size !== src.options.length) {
    src._acCache = Object.assign([...src.options].filter(o => !isSelect || o.value !== '').map(o => {
      const label = isSelect ? o.textContent.trim() : o.value;
      const hint = isSelect ? (o.dataset.hint || '') : o.textContent.trim();
      // La pista también se busca: "pecho" encuentra los ejercicios de pecho.
      return { value: label, opt: o.value, hint, key: normalize(label), hintKey: normalize(hint) };
    }), { size: src.options.length });
  }
  return src._acCache;
}

const selectedLabel = sel => sel.selectedOptions[0]?.value ? sel.selectedOptions[0].textContent.trim() : '';

function search(inp) {
  // Recién enfocado un selector: mostrar todas las opciones, no solo la elegida.
  const q = inp.dataset.acFresh ? '' : normalize(inp.value);
  const all = options(inp);
  if (!q) return all.slice(0, MAX);
  const words = q.split(/\s+/);
  const scored = [];
  for (const o of all) {
    const inName = words.every(w => o.key.includes(w));
    if (!inName && !words.every(w => o.key.includes(w) || o.hintKey.includes(w))) continue;
    // Primero los que empiezan igual, luego coincidencia al inicio de palabra, luego en el nombre, al final por la pista.
    const score = !inName ? 3 : o.key.startsWith(q) ? 0 : o.key.includes(' ' + words[0]) || o.key.includes('(' + words[0]) ? 1 : 2;
    scored.push([score, o]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].key.localeCompare(b[1].key));
  return scored.slice(0, MAX).map(s => s[1]);
}

const escHtml = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function place() {
  if (!box || !input) return;
  const r = input.getBoundingClientRect();
  const vv = window.visualViewport;
  const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight; // por encima del teclado
  const spaceBelow = visibleBottom - r.bottom - 8;
  box.style.left = `${r.left + window.scrollX}px`;
  box.style.top = `${r.bottom + window.scrollY + 2}px`;
  box.style.width = `${Math.max(r.width, 220)}px`;
  box.style.maxHeight = `${Math.max(spaceBelow, 160)}px`;
}

function render() {
  if (!input) return;
  items = search(input);
  active = -1;
  if (!items.length) {
    box.innerHTML = `<div class="ac-empty">Sin resultados para “${escHtml(input.value.trim())}”.</div>`;
  } else {
    box.innerHTML = items.map((o, i) => `<button type="button" class="ac-item" data-i="${i}">
      <span>${escHtml(o.value)}</span>${o.hint && o.hint !== o.value ? `<small>${escHtml(o.hint)}</small>` : ''}</button>`).join('')
      + (items.length === MAX ? '<div class="ac-empty">Escribe más para afinar la búsqueda…</div>' : '');
  }
  box.hidden = false;
  box.scrollTop = 0;
  place();
}

function choose(i) {
  const o = items[i];
  if (!o || !input) return;
  input.value = o.value;
  delete input.dataset.acFresh;
  const sel = input.dataset.acSelect && document.getElementById(input.dataset.acSelect);
  if (sel) {
    // El <select> oculto sigue siendo el campo del formulario: se actualiza y se avisa a sus listeners.
    sel.value = o.opt;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    close();
    input.blur();
    return;
  }
  // Los formularios existentes escuchan input/change: se disparan para que reaccionen como antes.
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  close();
}

function close() {
  if (box) box.hidden = true;
  input = null; items = []; active = -1;
}

function highlight(i) {
  const btns = box.querySelectorAll('.ac-item');
  if (!btns.length) return;
  active = (i + btns.length) % btns.length;
  btns.forEach((b, k) => b.classList.toggle('active', k === active));
  btns[active].scrollIntoView({ block: 'nearest' });
}

function open(inp) {
  // Convierte el input: se quita el list nativo para que el navegador no muestre su lista.
  if (inp.hasAttribute('list')) { inp.dataset.acList = inp.getAttribute('list'); inp.removeAttribute('list'); }
  inp.setAttribute('autocomplete', 'off');
  input = inp;
  if (inp.dataset.acSelect) { inp.dataset.acFresh = '1'; inp.select(); }
  // En celular: subir el campo cerca de la parte de arriba para dejar espacio a la lista sobre el teclado.
  if (window.innerWidth < 992) {
    const nav = document.getElementById('topnav');
    const offset = (nav && !nav.classList.contains('d-none') ? nav.getBoundingClientRect().height : 0) + 8;
    setTimeout(() => {
      if (input !== inp) return;
      const top = inp.getBoundingClientRect().top;
      if (top > offset + 40 || top < offset) window.scrollBy({ top: top - offset, behavior: 'smooth' });
      setTimeout(place, 350);
    }, 300);
  }
  render();
}

export function initAutocomplete() {
  box = document.createElement('div');
  box.className = 'ac-box';
  box.hidden = true;
  box.setAttribute('role', 'listbox');
  document.body.appendChild(box);

  // pointerdown + preventDefault: tocar una sugerencia no quita el foco del campo ni cierra el teclado antes de elegir.
  box.addEventListener('pointerdown', e => { if (e.target.closest('.ac-item')) e.preventDefault(); });
  box.addEventListener('click', e => { const b = e.target.closest('.ac-item'); if (b) choose(+b.dataset.i); });

  document.addEventListener('focusin', e => {
    const t = e.target;
    if (t.matches?.('input[list], input[data-ac-list], input[data-ac-select]')) open(t);
  });
  document.addEventListener('input', e => {
    if (e.isTrusted && e.target.matches?.('input[data-ac-list], input[data-ac-select]')) {
      delete e.target.dataset.acFresh;
      input = e.target; render();
    }
  });
  document.addEventListener('focusout', e => {
    const t = e.target;
    if (t !== input && !t.dataset?.acSelect) return;
    setTimeout(() => {
      if (document.activeElement === t) return;
      if (t === input) close();
      // Un selector no puede quedar con texto suelto: vuelve a mostrar la opción elegida.
      const sel = t.dataset.acSelect && document.getElementById(t.dataset.acSelect);
      if (sel) { t.value = selectedLabel(sel); delete t.dataset.acFresh; }
    }, 150);
  });

  // <select data-search>: se oculta y se pone delante un campo de búsqueda (también en vistas pintadas después).
  const upgrade = root => root.querySelectorAll?.('select[data-search]:not([data-ac-done])').forEach(sel => {
    sel.dataset.acDone = '1';
    if (!sel.id) sel.id = 'acs-' + Math.random().toString(36).slice(2, 9);
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = sel.className.replace(/\bform-select(-sm|-lg)?\b/g, m => m.replace('select', 'control')) + ' ac-select';
    inp.style.cssText = sel.style.cssText;
    inp.placeholder = sel.dataset.search || 'Buscar…';
    inp.value = selectedLabel(sel);
    inp.dataset.acSelect = sel.id;
    inp.setAttribute('autocomplete', 'off');
    inp.setAttribute('enterkeyhint', 'search');
    if (sel.id && document.querySelector(`label[for="${sel.id}"]`)) {
      inp.id = sel.id + '-q';
      document.querySelector(`label[for="${sel.id}"]`).htmlFor = inp.id;
    }
    sel.hidden = true;
    sel.tabIndex = -1;
    sel.before(inp);
    // Si el código cambia el select (p. ej. al reiniciar el formulario), el campo lo refleja.
    sel.addEventListener('change', () => { if (document.activeElement !== inp) inp.value = selectedLabel(sel); });
    sel.form?.addEventListener('reset', () => setTimeout(() => { inp.value = selectedLabel(sel); }));
  });
  upgrade(document);
  new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && upgrade(n.matches?.('select[data-search]') ? n.parentNode : n))))
    .observe(document.body, { childList: true, subtree: true });
  document.addEventListener('keydown', e => {
    if (!input || e.target !== input || box.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); highlight(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(active - 1); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') close();
  });
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, { passive: true });
  // El contenido se desplaza dentro de #scroller (no la ventana): en captura se oyen todos los scrolls.
  document.addEventListener('scroll', () => { if (box && !box.hidden) place(); }, { capture: true, passive: true });
  window.visualViewport?.addEventListener('resize', place);
  window.visualViewport?.addEventListener('scroll', place);
  window.addEventListener('hashchange', close);
}
