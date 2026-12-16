// Marcador de un reto de días de gym: semanas, días de cada participante, quién va ganando y resultado.
import { addDays, diffDays } from '../core/ui.js';

export const PREMIOS = [
  { k: 'cena', icon: '🍽️', txt: 'Una cena' },
  { k: 'salida', icon: '🎉', txt: 'Una salida' },
  { k: 'regalo', icon: '🎁', txt: 'Un regalo' },
  { k: 'cafe', icon: '☕', txt: 'Un café o desayuno' },
  { k: 'helado', icon: '🍦', txt: 'Un helado' },
];

/** Lunes de esta semana o de la próxima. */
export const challengeStart = (hoy, proxima) => {
  const lunes = addDays(hoy, -((new Date(hoy + 'T00:00:00Z').getUTCDay() + 6) % 7));
  return proxima ? addDays(lunes, 7) : lunes;
};

/**
 * @param c      fila de `challenges`
 * @param rows   [{user_id, fecha}] de challenge_progress (días con entreno)
 * @param hoy    YYYY-MM-DD
 * @param myId   id del usuario actual
 */
export function challengeScore(c, rows, hoy, myId) {
  const rivalId = c.creator_id === myId ? c.opponent_id : c.creator_id;
  const yo = { id: myId, nombre: c.creator_id === myId ? c.creator_nombre : c.opponent_nombre, fechas: new Set() };
  const rival = { id: rivalId, nombre: c.creator_id === myId ? c.opponent_nombre : c.creator_nombre, fechas: new Set() };
  for (const r of rows || []) (r.user_id === myId ? yo : rival).fechas.add(String(r.fecha).slice(0, 10));

  const fin = addDays(c.fecha_inicio, c.semanas * 7 - 1);
  const terminado = hoy > fin;
  const empezo = hoy >= c.fecha_inicio;

  const semanas = Array.from({ length: c.semanas }, (_, i) => {
    const ini = addDays(c.fecha_inicio, i * 7), f = addDays(ini, 6);
    const dias = Array.from({ length: 7 }, (_, k) => addDays(ini, k));
    const cuenta = p => dias.filter(d => p.fechas.has(d)).length;
    // días que aún se pueden entrenar en esta semana (incluye hoy si no ha entrenado)
    const libres = p => (hoy > f ? 0 : dias.filter(d => d > hoy || (d === hoy && !p.fechas.has(d))).length);
    const est = p => {
      const n = cuenta(p);
      if (n >= c.meta) return 'cumplida';
      if (hoy < ini) return 'futura';
      if (n + libres(p) < c.meta) return 'perdida';
      return hoy > f ? 'perdida' : 'en_curso';
    };
    return {
      i, ini, fin: f, dias, actual: hoy >= ini && hoy <= f,
      yo: { n: cuenta(yo), estado: est(yo), faltan: Math.max(0, c.meta - cuenta(yo)), libres: libres(yo) },
      rival: { n: cuenta(rival), estado: est(rival), faltan: Math.max(0, c.meta - cuenta(rival)), libres: libres(rival) },
    };
  });

  const resumen = key => ({
    cumplidas: semanas.filter(s => s[key].estado === 'cumplida').length,
    perdidas: semanas.filter(s => s[key].estado === 'perdida').length,
    dias: semanas.reduce((a, s) => a + s[key].n, 0),
  });
  const ry = resumen('yo'), rr = resumen('rival');
  const yoFuera = ry.perdidas > 0, rivalFuera = rr.perdidas > 0; // falló alguna semana: ya no "cumple el reto"
  const semanaActual = semanas.find(s => s.actual) || (terminado ? semanas.at(-1) : semanas[0]);

  // ---- resultado / estado del duelo ----
  let resultado = null; // 'gane' | 'perdi' | 'empate' | 'ambos_pagan'
  if (terminado || (yoFuera && rivalFuera)) {
    if (!yoFuera && !rivalFuera) resultado = 'empate';
    else if (!yoFuera) resultado = 'gane';
    else if (!rivalFuera) resultado = 'perdi';
    else resultado = ry.dias > rr.dias ? 'gane' : ry.dias < rr.dias ? 'perdi' : 'ambos_pagan';
  } else if (rivalFuera && ry.cumplidas === c.semanas) resultado = 'gane';  // ya está decidido antes del final
  else if (yoFuera && rr.cumplidas === c.semanas) resultado = 'perdi';
  const decidido = !!resultado;

  let estado; // texto del momento
  if (!empezo) estado = { icon: '⏳', txt: `Empieza en ${diffDays(c.fecha_inicio, hoy)} ${diffDays(c.fecha_inicio, hoy) === 1 ? 'día' : 'días'}`, cls: 'info' };
  else if (resultado === 'gane') estado = { icon: '🏆', txt: `¡Ganaste! ${rival.nombre} te debe ${c.premio.toLowerCase()}`, cls: 'win' };
  else if (resultado === 'perdi') estado = { icon: '💸', txt: `Perdiste… le debes ${c.premio.toLowerCase()} a ${rival.nombre}`, cls: 'lose' };
  else if (resultado === 'empate') estado = { icon: '🤝', txt: '¡Ambos cumplieron! Empate, nadie paga', cls: 'tie' };
  else if (resultado === 'ambos_pagan') estado = { icon: '😅', txt: 'Ninguno cumplió y empataron en días: ¡ambos pagan!', cls: 'lose' };
  else if (yoFuera && !rivalFuera) estado = { icon: '😬', txt: `Ya no alcanzas la meta; si ${rival.nombre} cumple, gana`, cls: 'lose' };
  else if (rivalFuera && !yoFuera) estado = { icon: '🔥', txt: `${rival.nombre} ya no alcanza la meta: ¡cumple la tuya y ganas!`, cls: 'win' };
  else {
    const a = semanaActual.yo.n, b = semanaActual.rival.n;
    estado = a > b ? { icon: '🔥', txt: `Vas ganando ${a} a ${b} esta semana`, cls: 'win' }
      : a < b ? { icon: '⚡', txt: `${rival.nombre} te lleva ${b - a} ${b - a === 1 ? 'día' : 'días'} de ventaja`, cls: 'lose' }
      : { icon: '⚖️', txt: a ? `Empatados ${a} a ${b}: ¡a desempatar!` : 'Nadie ha sumado aún: ¡da el primer golpe!', cls: 'tie' };
  }

  const quedanDias = terminado ? 0 : Math.max(0, diffDays(fin, hoy) + 1);
  return { yo, rival, semanas, semanaActual, ry, rr, terminado, decidido, empezo, fin, quedanDias, resultado, estado };
}

/**
 * Deudas de un reto terminado: quién debe pagar a quién y si ya se marcó como pagado.
 * En "ambos_pagan" hay dos deudas (cada uno le debe al otro).
 */
export function challengeDebts(c, s, myId) {
  if (!s?.terminado || !s.resultado || s.resultado === 'empate') return [];
  const rivalId = s.rival.id;
  const deudores = s.resultado === 'gane' ? [rivalId] : s.resultado === 'perdi' ? [myId] : [myId, rivalId];
  return deudores.map(id => {
    const pref = id === c.creator_id ? 'creator' : 'opponent';
    return {
      deudor: id,
      yoDebo: id === myId,
      pagado: !!c[`${pref}_pagado`],
      at: c[`${pref}_pagado_at`] || null,
      porMi: c[`${pref}_pagado_por`] === myId,
    };
  });
}

/** Historial cara a cara por rival: victorias, derrotas, empates y deudas pendientes. */
export function rivalries(list, scores, myId) {
  const by = {};
  for (const c of list) {
    const s = scores[c.id];
    if (!s?.terminado) continue;
    const rid = s.rival.id;
    const r = (by[rid] ||= {
      id: rid, nombre: s.rival.nombre,
      username: c.creator_id === myId ? c.opponent_username : c.creator_username,
      ganados: 0, perdidos: 0, empates: 0, meDeben: 0, debo: 0, retos: [],
    });
    if (s.resultado === 'gane') r.ganados++;
    else if (s.resultado === 'perdi' || s.resultado === 'ambos_pagan') r.perdidos++; // "ambos pagan" = ambos pierden
    else r.empates++;
    const debts = challengeDebts(c, s, myId);
    for (const d of debts) if (!d.pagado) d.yoDebo ? r.debo++ : r.meDeben++;
    r.retos.push({ c, s, debts });
  }
  return Object.values(by)
    .map(r => ({ ...r, retos: r.retos.sort((a, b) => b.c.fecha_inicio.localeCompare(a.c.fecha_inicio)) }))
    .sort((a, b) => (b.retos.length - a.retos.length) || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Clasifica los retos para la vista. */
export function groupChallenges(list, myId, hoy) {
  const fin = c => addDays(c.fecha_inicio, c.semanas * 7 - 1);
  return {
    invitaciones: list.filter(c => c.estado === 'pendiente' && c.opponent_id === myId),
    enviados: list.filter(c => c.estado === 'pendiente' && c.creator_id === myId),
    activos: list.filter(c => c.estado === 'activo' && hoy <= fin(c)),
    terminados: list.filter(c => c.estado === 'activo' && hoy > fin(c)),
    otros: list.filter(c => c.estado === 'rechazado' || c.estado === 'cancelado'),
  };
}
