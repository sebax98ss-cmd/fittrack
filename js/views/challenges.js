// Retos entre amigos: el que no cumpla los días de gym, paga (cena, salida, regalo…).
import { db } from '../core/db.js';
import { $, $$, esc, flash, FormError, showError, today } from '../core/ui.js';
import { challengeScore, challengeStart, groupChallenges, PREMIOS, rivalries } from '../logic/challenges.js';

const LETRAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
let state = null;

const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('') || '?';
const avatar = (name, cls) => `<div class="ch-avatar ${cls}">${esc(initials(name))}</div>`;
const premioIcon = txt => PREMIOS.find(p => txt.toLowerCase().includes(p.txt.toLowerCase().split(' ').at(-1)))?.icon || '🎯';
const periodoTxt = c => (c.periodo === 'semanal' ? '1 semana' : `${c.semanas} semanas`);
const fechaCorta = iso => { const [, m, d] = iso.split('-'); return `${+d}/${+m}`; };

const confetti = () => `<div class="ch-confetti" aria-hidden="true">${['🎉', '✨', '🏆', '💪', '🎊', '⭐', '🔥', '🎉'].map((e, i) => `<span style="--i:${i}">${e}</span>`).join('')}</div>`;

/** Pista de carrera de un participante en la semana. */
function track(c, p, semana, who, hoy) {
  const pct = Math.min(100, (100 * p.n) / c.meta);
  const ok = p.estado === 'cumplida', lost = p.estado === 'perdida';
  return `<div class="ch-lane ${who}">
    <div class="d-flex justify-content-between align-items-baseline small mb-1">
      <span class="fw-semibold">${who === 'me' ? 'Tú' : esc(state.names[who])}</span>
      <span>${ok ? '<span class="text-accent fw-bold">¡Meta cumplida! ✅</span>' : lost ? '<span class="text-danger">Ya no alcanza 😵</span>'
        : `<strong>${p.n}</strong>/${c.meta} días${p.faltan && semana.actual ? ` · <span class="text-secondary">faltan ${p.faltan}</span>` : ''}`}</span>
    </div>
    <div class="ch-track">
      <div class="ch-fill" style="width:${pct}%"></div>
      <span class="ch-runner ${ok ? 'done' : ''}" style="left:${pct}%">${ok ? '🏆' : lost ? '🐢' : '🏃'}</span>
      <span class="ch-flag">🏁</span>
    </div>
    <div class="ch-days">${semana.dias.map((d, k) => {
      const done = state.fechas[who].has(d);
      return `<span class="ch-day ${done ? 'done' : ''} ${d === hoy ? 'today' : ''} ${d > hoy ? 'future' : ''}" title="${d}">${done ? '💪' : LETRAS[k]}</span>`;
    }).join('')}</div>
  </div>`;
}

function activeCard(c, s, hoy) {
  state.names = { me: 'Tú', rival: s.rival.nombre };
  state.fechas = { me: s.yo.fechas, rival: s.rival.fechas };
  const sem = s.semanaActual;
  const semanasStrip = c.semanas > 1 ? `<div class="ch-weeks">${s.semanas.map(w => {
    const mark = e => (e === 'cumplida' ? '✅' : e === 'perdida' ? '❌' : e === 'futura' ? '·' : '⏳');
    return `<div class="ch-week ${w.actual ? 'current' : ''}"><div class="small text-secondary">S${w.i + 1}</div><div>${mark(w.yo.estado)}</div><div>${mark(w.rival.estado)}</div></div>`;
  }).join('')}<div class="ch-week legend"><div class="small">&nbsp;</div><div class="small">Tú</div><div class="small text-truncate">${esc(s.rival.nombre.split(' ')[0])}</div></div></div>` : '';

  return `<div class="card ch-card mb-3 ${s.estado.cls}">
    ${s.resultado === 'gane' ? confetti() : ''}
    <div class="ch-prize"><span class="ch-prize-icon">${premioIcon(c.premio)}</span> El que pierda paga: <strong>${esc(c.premio)}</strong></div>
    <div class="card-body">
      <div class="ch-versus">
        <div class="text-center">${avatar(c.creator_id === state.me ? c.creator_nombre : c.opponent_nombre, 'me')}<div class="small mt-1">Tú</div></div>
        <div class="ch-vs">VS</div>
        <div class="text-center">${avatar(s.rival.nombre, 'rival')}<div class="small mt-1 text-truncate" style="max-width:90px">${esc(s.rival.nombre)}</div></div>
      </div>
      <div class="ch-status ${s.estado.cls}"><span class="ch-status-icon">${s.estado.icon}</span> ${esc(s.estado.txt)}</div>
      <div class="d-flex justify-content-between small text-secondary mb-2">
        <span><i class="bi bi-bullseye"></i> Mínimo ${c.meta} ${c.meta === 1 ? 'día' : 'días'} de gym por semana</span>
        <span>${s.terminado ? 'Terminado' : s.empezo ? `Semana ${sem.i + 1} de ${c.semanas} · quedan ${s.quedanDias} d` : `Inicia ${fechaCorta(c.fecha_inicio)}`}</span>
      </div>
      ${track(c, sem.yo, sem, 'me', hoy)}
      ${track(c, sem.rival, sem, 'rival', hoy)}
      ${semanasStrip}
      ${c.mensaje ? `<div class="ch-quote">“${esc(c.mensaje)}” <span class="text-secondary">— ${esc(c.creator_id === state.me ? 'tú' : c.creator_nombre)}</span></div>` : ''}
      ${c.creator_id === state.me && !s.terminado ? `<div class="text-end mt-2">
        <button type="button" class="btn btn-sm btn-link text-danger text-decoration-none p-0" data-cancel="${esc(c.id)}" data-activo="1">
          <i class="bi bi-x-circle"></i> Cancelar reto</button></div>` : ''}
    </div>
  </div>`;
}

// ---------- historial cara a cara ----------
const RES = {
  gane: { icon: '🏆', txt: 'Ganaste', cls: 'win' },
  perdi: { icon: '💸', txt: 'Perdiste', cls: 'lose' },
  empate: { icon: '🤝', txt: 'Empate: ambos cumplieron', cls: 'tie' },
  ambos_pagan: { icon: '😅', txt: 'Ninguno cumplió: ambos pagan', cls: 'lose' },
};

function debtLine(r) {
  const first = r.nombre.split(' ')[0];
  if (!r.meDeben && !r.debo) return '<span class="text-accent">✅ Todo pagado</span>';
  return [r.meDeben && `<span class="text-accent">${esc(first)} te debe ${r.meDeben}</span>`, r.debo && `<span class="text-warning">Tú debes ${r.debo}</span>`]
    .filter(Boolean).join(' · ');
}

function rivalCard(r) {
  return `<button type="button" class="card ch-rival mb-2 w-100 text-start" data-h2h="${esc(r.id)}"><div class="card-body p-3 d-flex align-items-center gap-3">
    ${avatar(r.nombre, 'rival')}
    <div class="flex-grow-1 min-w-0">
      <div class="fw-semibold text-truncate">${esc(r.nombre)} <span class="small text-secondary fw-normal">@${esc(r.username)}</span></div>
      <div class="ch-record"><span class="w">${r.ganados} 🏆</span><span class="l">${r.perdidos} 💸</span><span class="t">${r.empates} 🤝</span></div>
      <div class="small">${debtLine(r)}</div>
    </div>
    <i class="bi bi-chevron-right text-secondary"></i>
  </div></button>`;
}

function h2hBody(r) {
  const first = esc(r.nombre.split(' ')[0]);
  const lider = r.ganados > r.perdidos ? `👑 Dominas la rivalidad` : r.ganados < r.perdidos ? `😤 ${first} domina la rivalidad… ¡revancha!` : '⚖️ Rivalidad empatada';
  return `
    <div class="h2h-score">
      <div class="text-center">${avatar('Tú', 'me')}<div class="small mt-1">Tú</div></div>
      <div class="h2h-num"><span class="text-accent">${r.ganados}</span><span class="h2h-sep">–</span><span class="text-danger">${r.perdidos}</span></div>
      <div class="text-center">${avatar(r.nombre, 'rival')}<div class="small mt-1 text-truncate" style="max-width:90px">${esc(r.nombre)}</div></div>
    </div>
    <div class="text-center fw-semibold mb-1">${lider}</div>
    <div class="text-center small text-secondary mb-3">${r.retos.length} ${r.retos.length === 1 ? 'reto' : 'retos'} · ${r.empates} ${r.empates === 1 ? 'empate' : 'empates'} · ${debtLine(r)}</div>
    <button type="button" class="btn btn-accent w-100 mb-3" data-revancha="${esc(r.username)}"><i class="bi bi-lightning-charge-fill"></i> ${r.perdidos > r.ganados ? 'Pedir revancha' : 'Retar de nuevo'}</button>

    ${r.retos.map(({ c, s, debts }) => {
      const res = RES[s.resultado] || { icon: '🏁', txt: 'Terminado', cls: '' };
      return `<div class="h2h-item ${res.cls}">
        <div class="d-flex justify-content-between align-items-start gap-2">
          <strong>${res.icon} ${res.txt}</strong>
          <span class="small text-secondary text-nowrap">${fechaCorta(c.fecha_inicio)} – ${fechaCorta(s.fin)}</span>
        </div>
        <div class="small text-secondary">${c.meta} días/semana · ${periodoTxt(c)} · ${premioIcon(c.premio)} ${esc(c.premio)}</div>
        <div class="small">Tú: <strong>${s.ry.dias}</strong> días (${s.ry.cumplidas}/${c.semanas} sem.) · ${first}: <strong>${s.rr.dias}</strong> días (${s.rr.cumplidas}/${c.semanas} sem.)</div>
        ${debts.map(d => {
          const quien = d.yoDebo ? `Tú le debes a ${first}` : `${first} te debe`;
          return `<div class="h2h-debt ${d.pagado ? 'paid' : ''}">
            <span>${d.pagado ? '✅' : '⏳'} ${quien}</span>
            ${d.pagado
              ? `<span class="small text-secondary text-end">Pagado${d.at ? ` el ${fechaCorta(String(d.at).slice(0, 10))}` : ''} · marcó ${d.porMi ? 'tú' : first}
                  <button type="button" class="btn btn-link btn-sm p-0 ms-1 align-baseline" data-pay="${esc(c.id)}" data-deudor="${esc(d.deudor)}" data-val="0">deshacer</button></span>`
              : `<button type="button" class="btn btn-sm ${d.yoDebo ? 'btn-outline-warning' : 'btn-outline-success'}" data-pay="${esc(c.id)}" data-deudor="${esc(d.deudor)}" data-val="1">
                  ${d.yoDebo ? 'Ya pagué' : `${first} me pagó`}</button>`}
          </div>`;
        }).join('')}
        ${s.resultado === 'empate' ? '<div class="small text-secondary mt-1">Nadie paga 🤝</div>' : ''}
      </div>`;
    }).join('')}`;
}

function inviteCard(c) {
  return `<div class="card ch-invite mb-3"><div class="card-body">
    <div class="d-flex align-items-center gap-3 mb-2">
      ${avatar(c.creator_nombre, 'rival')}
      <div><div class="fs-5 fw-bold">🥊 ¡${esc(c.creator_nombre)} te retó!</div>
        <div class="small text-secondary">@${esc(c.creator_username)}</div></div>
    </div>
    <ul class="ch-rules">
      <li>🏋️ Ir al gym mínimo <strong>${c.meta} ${c.meta === 1 ? 'día' : 'días'} por semana</strong></li>
      <li>📅 ${c.periodo === 'semanal' ? 'Reto semanal' : 'Reto mensual'} (${periodoTxt(c)}), desde el lunes ${fechaCorta(c.fecha_inicio)}</li>
      <li>${premioIcon(c.premio)} El que pierda paga: <strong>${esc(c.premio)}</strong></li>
    </ul>
    ${c.mensaje ? `<div class="ch-quote mb-2">“${esc(c.mensaje)}”</div>` : ''}
    <div class="d-flex gap-2">
      <button class="btn btn-accent flex-fill" data-respond="${esc(c.id)}" data-ok="1"><i class="bi bi-lightning-charge-fill"></i> Acepto el reto</button>
      <button class="btn btn-outline-secondary" data-respond="${esc(c.id)}" data-ok="0">Rechazar</button>
    </div>
  </div></div>`;
}

function sentCard(c) {
  return `<div class="card mb-2"><div class="card-body p-3 d-flex align-items-center gap-3">
    <div class="ch-wait">⏳</div>
    <div class="flex-grow-1 min-w-0">
      <div>Esperando a <strong>${esc(c.opponent_nombre)}</strong> <span class="text-secondary small">@${esc(c.opponent_username)}</span></div>
      <div class="small text-secondary">${c.meta} días/semana · ${periodoTxt(c)} · ${esc(c.premio)}</div>
    </div>
    <button class="btn btn-sm btn-outline-danger" data-cancel="${esc(c.id)}">Cancelar</button>
  </div></div>`;
}

const newChallengeModal = hoy => `
  <div class="modal fade" id="reto-modal" tabindex="-1" aria-labelledby="reto-title" aria-hidden="true">
    <div class="modal-dialog modal-dialog-scrollable modal-dialog-centered modal-fullscreen-sm-down"><div class="modal-content">
      <form id="reto-form" novalidate>
        <div class="modal-header">
          <h5 class="modal-title" id="reto-title">🥊 Nuevo reto</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
        </div>
        <div class="modal-body">
          <label class="form-label fw-semibold" for="rt-user">¿A quién retas?</label>
          <div class="input-group mb-1">
            <span class="input-group-text">@</span>
            <input class="form-control" id="rt-user" name="usuario" placeholder="usuario de tu amigo" autocapitalize="none" autocomplete="off" spellcheck="false">
            <button type="button" class="btn btn-outline-light" id="rt-find">Buscar</button>
          </div>
          <div class="small mb-3" id="rt-found">Escribe su usuario exacto de FitTrack.</div>

          <label class="form-label fw-semibold">Tipo de reto</label>
          <div class="mb-3"><span class="badge text-bg-dark border p-2"><i class="bi bi-calendar-check"></i> Días de gym por semana</span></div>

          <label class="form-label fw-semibold">Duración</label>
          <div class="btn-group w-100 mb-3" role="group">
            <input type="radio" class="btn-check" name="periodo" id="rt-sem" value="semanal" checked>
            <label class="btn btn-outline-light" for="rt-sem">Semanal</label>
            <input type="radio" class="btn-check" name="periodo" id="rt-mes" value="mensual">
            <label class="btn btn-outline-light" for="rt-mes">Mensual <span class="small">(4 sem.)</span></label>
          </div>

          <label class="form-label fw-semibold">Mínimo de días de gym por semana</label>
          <div class="ch-meta-pick mb-3">${[1, 2, 3, 4, 5, 6, 7].map(d => `
            <input type="radio" class="btn-check" name="meta" id="rt-m${d}" value="${d}" ${d === 4 ? 'checked' : ''}>
            <label class="btn btn-outline-light" for="rt-m${d}">${d}</label>`).join('')}
          </div>

          <label class="form-label fw-semibold">¿Cuándo empieza?</label>
          <div class="btn-group w-100 mb-3" role="group">
            <input type="radio" class="btn-check" name="inicio" id="rt-ya" value="${challengeStart(hoy, false)}" checked>
            <label class="btn btn-outline-light" for="rt-ya">Esta semana <span class="small">(lun ${fechaCorta(challengeStart(hoy, false))})</span></label>
            <input type="radio" class="btn-check" name="inicio" id="rt-prox" value="${challengeStart(hoy, true)}">
            <label class="btn btn-outline-light" for="rt-prox">La próxima <span class="small">(lun ${fechaCorta(challengeStart(hoy, true))})</span></label>
          </div>

          <label class="form-label fw-semibold" for="rt-premio">El que pierda paga…</label>
          <div class="d-flex flex-wrap gap-1 mb-2">${PREMIOS.map(p => `<button type="button" class="btn btn-sm btn-outline-light" data-premio="${esc(p.txt)}">${p.icon} ${p.txt}</button>`).join('')}</div>
          <input class="form-control mb-3" id="rt-premio" name="premio" maxlength="160" placeholder="Ej: Una cena en el sitio que elija el ganador">

          <label class="form-label fw-semibold" for="rt-msg">Mensaje <span class="text-secondary fw-normal">(opcional)</span></label>
          <input class="form-control mb-3" id="rt-msg" name="mensaje" maxlength="140" placeholder="Ej: Prepara la billetera 😏">

          <div class="ch-preview" id="rt-preview"></div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-accent w-100 btn-lg"><i class="bi bi-send-fill"></i> Enviar reto</button>
        </div>
      </form>
    </div></div>
  </div>`;

export const challengesView = {
  async render({ user }) {
    const hoy = today();
    state = { me: user.id, hoy };
    let list;
    try { list = await db.listChallenges(); }
    catch (err) {
      return `<h2 class="mb-3"><i class="bi bi-lightning-charge"></i> Retos</h2>
        <div class="card"><div class="card-body text-center py-5"><div class="fs-1">🛠️</div>
          <p class="mb-1">${esc(err.message)}</p>
          <p class="small text-secondary mb-0">Es un paso de una sola vez: copia el contenido del archivo <code>supabase/challenges.sql</code> en Supabase → SQL Editor y ejecútalo.</p>
        </div></div>`;
    }
    const g = groupChallenges(list, user.id, hoy);
    const withScore = await Promise.all([...g.activos, ...g.terminados].map(async c => {
      const rows = await db.challengeProgress(c.id).catch(() => []);
      return [c.id, challengeScore(c, rows, hoy, user.id)];
    }));
    const score = Object.fromEntries(withScore);
    const ganados = g.terminados.filter(c => score[c.id].resultado === 'gane').length;
    const perdidos = g.terminados.filter(c => ['perdi', 'ambos_pagan'].includes(score[c.id].resultado)).length;
    const rivals = rivalries(g.terminados, score, user.id);
    Object.assign(state, { terminados: g.terminados, score, rivals });
    const pendientes = rivals.reduce((a, r) => a + r.meDeben + r.debo, 0);

    return `
    <div class="ch-hero mb-3">
      <div class="flex-grow-1">
        <h2 class="mb-1">🥊 Retos</h2>
        <div class="small">Reta a un amigo a ir al gym. El que no cumpla… <strong>paga</strong>.</div>
        ${g.terminados.length ? `<div class="small mt-2">Tu récord: <strong>${ganados}</strong> 🏆 · <strong>${perdidos}</strong> 💸 · ${g.terminados.length - ganados - perdidos} 🤝</div>` : ''}
      </div>
      <button class="btn btn-light fw-semibold" id="new-reto"><i class="bi bi-plus-lg"></i> Retar</button>
    </div>

    ${g.invitaciones.length ? `<h5 class="ch-section">📨 Te retaron</h5>${g.invitaciones.map(inviteCard).join('')}` : ''}

    ${g.activos.length ? `<h5 class="ch-section">🔥 En curso</h5>${g.activos.map(c => activeCard(c, score[c.id], hoy)).join('')}`
      : !g.invitaciones.length ? `<div class="card mb-3"><div class="card-body text-center py-5">
          <div class="ch-empty">🏋️‍♂️ <span>VS</span> 🏋️‍♀️</div>
          <p class="mt-3 mb-1">No tienes retos activos.</p>
          <p class="small text-secondary">Elige a un amigo, define cuántos días a la semana y qué paga el que pierda.</p>
          <button class="btn btn-accent" data-new-reto><i class="bi bi-lightning-charge-fill"></i> Crear mi primer reto</button>
        </div></div>` : ''}

    ${g.enviados.length ? `<h5 class="ch-section">⏳ Invitaciones enviadas</h5>${g.enviados.map(sentCard).join('')}` : ''}

    ${rivals.length ? `<h5 class="ch-section d-flex justify-content-between align-items-center">📜 Historial con tus rivales
        ${pendientes ? `<span class="badge text-bg-warning fw-normal">${pendientes} ${pendientes === 1 ? 'pago pendiente' : 'pagos pendientes'}</span>` : ''}</h5>
      ${rivals.map(rivalCard).join('')}` : ''}

    <div class="modal fade" id="h2h-modal" tabindex="-1" aria-labelledby="h2h-title" aria-hidden="true">
      <div class="modal-dialog modal-dialog-scrollable modal-dialog-centered modal-fullscreen-sm-down"><div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title" id="h2h-title">📜 Cara a cara</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
        </div>
        <div class="modal-body" id="h2h-body"></div>
      </div></div>
    </div>

    ${g.otros.length ? `<details class="mt-3 small text-secondary"><summary>Rechazados y cancelados (${g.otros.length})</summary>
      ${g.otros.map(c => {
        const mio = c.creator_id === user.id;
        const txt = c.estado === 'rechazado'
          ? (mio ? `${c.opponent_nombre} rechazó tu reto` : `Rechazaste el reto de ${c.creator_nombre}`)
          : (mio ? `Cancelaste el reto a ${c.opponent_nombre}` : `${c.creator_nombre} canceló su reto`);
        return `<div class="mt-1">${c.estado === 'rechazado' ? '🙅' : '🚫'} ${esc(txt)} · ${esc(c.premio)}</div>`;
      }).join('')}
    </details>` : ''}

    <p class="small text-secondary mt-3 mb-0"><i class="bi bi-shield-check"></i> Cuenta un día por fecha con al menos una sesión registrada en <a href="#/entreno">Registrar</a>.
      Tu rival solo ve en qué días entrenaste durante el reto, nada más. Si ambos cumplen es empate; si ninguno, paga el que entrenó menos días.</p>
    ${newChallengeModal(hoy)}`;
  },

  mount(ctx) {
    const modalEl = $('#reto-modal');
    if (modalEl) {
      document.querySelectorAll('body > #reto-modal').forEach(m => m.remove());
      document.body.appendChild(modalEl);
    }
    const modal = () => window.bootstrap.Modal.getOrCreateInstance(modalEl);
    $$('#new-reto, [data-new-reto]').forEach(b => b.addEventListener('click', () => modal().show()));

    // ---- historial cara a cara + pagos ----
    const h2hEl = $('#h2h-modal');
    if (h2hEl) {
      document.querySelectorAll('body > #h2h-modal').forEach(m => m.remove());
      document.body.appendChild(h2hEl);
      const h2h = () => window.bootstrap.Modal.getOrCreateInstance(h2hEl);
      let openId = null, dirty = false, revancha = null;
      const paint = () => {
        const r = state.rivals.find(x => x.id === openId);
        $('#h2h-title').textContent = r ? `📜 Tú vs ${r.nombre}` : '📜 Cara a cara';
        $('#h2h-body').innerHTML = r ? h2hBody(r) : '';
      };
      $$('[data-h2h]').forEach(b => b.addEventListener('click', () => { openId = b.dataset.h2h; paint(); h2h().show(); }));

      $('#h2h-body').addEventListener('click', async e => {
        const pay = e.target.closest('[data-pay]');
        if (pay) {
          const val = pay.dataset.val === '1';
          if (!val && !confirm('¿Marcar este pago como pendiente otra vez?')) return;
          pay.disabled = true;
          try {
            await db.markChallengePaid(pay.dataset.pay, pay.dataset.deudor, val);
            // Actualiza en memoria y repinta sin cerrar el modal
            const c = state.terminados.find(x => x.id === pay.dataset.pay);
            const pref = pay.dataset.deudor === c.creator_id ? 'creator' : 'opponent';
            Object.assign(c, { [`${pref}_pagado`]: val, [`${pref}_pagado_at`]: val ? new Date().toISOString() : null, [`${pref}_pagado_por`]: val ? state.me : null });
            state.rivals = rivalries(state.terminados, state.score, state.me);
            dirty = true;
            paint();
          } catch (err) { showError(err); pay.disabled = false; }
          return;
        }
        const rev = e.target.closest('[data-revancha]');
        if (rev) { revancha = rev.dataset.revancha; h2h().hide(); }
      });

      h2hEl.addEventListener('hidden.bs.modal', () => {
        if (revancha && modalEl) {
          const u = revancha; revancha = null;
          $('#rt-user').value = u;
          $('#rt-user').dispatchEvent(new Event('change'));
          modal().show();
        } else if (dirty) { dirty = false; ctx.rerender(); }
      });
    }

    // ---- invitaciones ----
    $$('[data-respond]').forEach(b => b.addEventListener('click', async () => {
      const ok = b.dataset.ok === '1';
      if (!ok && !confirm('¿Rechazar este reto?')) return;
      b.disabled = true;
      try {
        await db.respondChallenge(b.dataset.respond, ok);
        flash(ok ? '¡Reto aceptado! 💪 Que gane el mejor.' : 'Reto rechazado.', ok ? 'success' : 'info');
        ctx.rerender();
      } catch (err) { showError(err); b.disabled = false; }
    }));
    $$('[data-cancel]').forEach(b => b.addEventListener('click', async () => {
      const activo = b.dataset.activo === '1';
      if (!confirm(activo
        ? '¿Cancelar este reto en curso? Se anula para los dos: no habrá ganador ni deuda, y no contará en el historial.'
        : '¿Cancelar esta invitación?')) return;
      b.disabled = true;
      try { await db.cancelChallenge(b.dataset.cancel); flash(activo ? 'Reto cancelado.' : 'Invitación cancelada.', 'info'); ctx.rerender(); }
      catch (err) { showError(err); b.disabled = false; }
    }));

    if (!modalEl) return;
    // ---- formulario de nuevo reto ----
    const form = $('#reto-form'), found = $('#rt-found'), userIn = $('#rt-user'), premioIn = $('#rt-premio');
    let rival = null;
    const preview = () => {
      const fd = new FormData(form);
      const meta = fd.get('meta'), per = fd.get('periodo');
      $('#rt-preview').innerHTML = `<strong>${rival ? esc(rival.nombre) : 'Tu rival'}</strong> y tú deben ir al gym mínimo <strong>${meta} ${meta === '1' ? 'día' : 'días'}</strong> por semana
        durante <strong>${per === 'semanal' ? '1 semana' : '4 semanas'}</strong>. El que no cumpla paga: <strong>${esc(premioIn.value.trim() || '…')}</strong> ${premioIcon(premioIn.value || '')}`;
    };
    const find = async () => {
      const u = userIn.value.trim().replace(/^@/, '');
      rival = null;
      if (!u) { found.innerHTML = 'Escribe su usuario exacto de FitTrack.'; preview(); return; }
      found.innerHTML = '<span class="text-secondary">Buscando…</span>';
      try {
        rival = await db.findChallengeUser(u);
        found.innerHTML = rival
          ? `<span class="text-accent"><i class="bi bi-check-circle-fill"></i> ${esc(rival.nombre)} (@${esc(rival.username)})</span>`
          : '<span class="text-danger"><i class="bi bi-x-circle"></i> No encontramos ese usuario (o eres tú).</span>';
      } catch (err) { found.innerHTML = `<span class="text-danger">${esc(err.message)}</span>`; }
      preview();
    };
    $('#rt-find').addEventListener('click', find);
    userIn.addEventListener('change', find);
    userIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); find(); } });
    $$('[data-premio]').forEach(b => b.addEventListener('click', () => { premioIn.value = b.dataset.premio; premioIn.focus(); preview(); }));
    form.addEventListener('input', preview);
    form.addEventListener('change', preview);
    preview();

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = $('button.btn-accent', form);
      try {
        if (!rival) await find();
        if (!rival) throw new FormError('Busca y confirma el usuario de tu rival.');
        const fd = new FormData(form);
        const premio = String(fd.get('premio') || '').trim();
        if (premio.length < 2) throw new FormError('Escribe qué paga el que pierda (o elige una opción).');
        btn.disabled = true;
        await db.createChallenge({
          username: rival.username, periodo: fd.get('periodo'), meta: +fd.get('meta'),
          premio, inicio: fd.get('inicio'), mensaje: String(fd.get('mensaje') || '').trim(),
        });
        flash(`¡Reto enviado a ${rival.nombre}! 🥊 Cuando lo acepte, empieza la competencia.`);
        // Repintar cuando el modal termine de cerrarse (si no, el fondo oscuro puede quedar pegado).
        modalEl.addEventListener('hidden.bs.modal', () => ctx.rerender(), { once: true });
        modal().hide();
      } catch (err) { showError(err); }
      finally { btn.disabled = false; }
    });
  },
};
