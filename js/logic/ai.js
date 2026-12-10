// Análisis con Claude directo desde el navegador (tu API key vive solo en este dispositivo)
// + análisis por reglas locales cuando no hay key o falla la llamada.
import { settings } from '../core/settings.js';
import { esc } from '../core/ui.js';

const SYSTEM_PROMPT = `Eres un coach experto en nutrición deportiva y entrenamiento de fuerza.
Analizas los datos de seguimiento de un usuario y das recomendaciones concretas, accionables y priorizadas. Reglas:
- Responde en español, en Markdown simple (## títulos, listas con "-", **negritas**). Sin tablas.
- Basa cada observación en los datos que recibes; cita los números relevantes.
- Si faltan datos (pocos días registrados, sin medidas, etc.), dilo y pide registrarlos.
- Respeta las lesiones: no sugieras ejercicios que las comprometan.
- No hagas diagnósticos médicos. Si ves señales de riesgo (déficit extremo, pérdida muy rápida, dolor por lesión),
  recomienda consultar a un profesional de salud.
Estructura:
## Resumen
## Alimentación
## Entrenamiento
## Composición corporal
## Prioridades para las próximas 2 semanas  (máximo 5 acciones numeradas)`;

export async function analyze(summary) {
  const s = settings.get();
  if (!s.anthropicKey) return { proveedor: 'Reglas locales (sin API key)', contenido: ruleBased(summary) };
  const model = s.anthropicModel || 'claude-sonnet-5-5';
  try {
    return { proveedor: `Claude (${model})`, contenido: await callClaude(summary, s.anthropicKey, model) };
  } catch (e) {
    console.warn('Falló Claude:', e);
    return { proveedor: `Reglas locales (falló la IA: ${String(e.message).slice(0, 120)})`, contenido: ruleBased(summary) };
  }
}

async function callClaude(summary, key, model) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      // Necesario para llamar a la API desde el navegador (CORS)
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model, max_tokens: 2500, system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: 'Estos son mis datos de seguimiento en JSON. Analízalos y dime qué debo mejorar:\n\n' + JSON.stringify(summary, null, 1) }],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${data?.error?.message || ''}`);
  return (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
}

// ---------- análisis por reglas ----------
export function ruleBased(s) {
  const { plan, nutricion_14_dias: nutr, composicion_corporal: corp, entrenamiento: ent, perfil } = s;
  const out = [], prio = [];

  out.push('## Resumen');
  out.push(`- Objetivo: **${perfil.objetivo}** de ${perfil.peso_inicio_plan} kg a ${perfil.peso_deseado} kg en ${perfil.semanas_objetivo} semanas.`);
  out.push(`- Meta diaria: **${plan.kcal_objetivo} kcal**, ${plan.proteina_g} g proteína, ${plan.carbos_g} g carbohidratos, ${plan.grasa_g} g grasa.`);
  if (plan.macros) {
    const r = plan.macros;
    out.push(`- Rangos aceptables: calorías ${r.kcal_min}-${r.kcal_max} kcal; proteína ${r.proteina_min}-${r.proteina_max} g; carbohidratos ${r.carbos_min}-${r.carbos_max} g; grasa ${r.grasa_min}-${r.grasa_max} g.`);
  }
  plan.advertencias.forEach(a => out.push(`- ⚠️ ${a}`));

  out.push('## Alimentación');
  const dias = nutr.dias_registrados_de_14;
  if (dias < 7) {
    out.push(`- Solo registraste ${dias} de los últimos 14 días. Sin un registro constante es difícil saber si el plan funciona.`);
    prio.push('Registra todas tus comidas al menos 10 de los próximos 14 días.');
  }
  if (dias) {
    const diff = nutr.promedio_kcal - plan.kcal_objetivo;
    out.push(`- Promedio: **${nutr.promedio_kcal} kcal** (${diff >= 0 ? '+' : ''}${diff} vs meta), ${nutr.promedio_proteina_g} g de proteína.`);
    if (Math.abs(diff) > 0.1 * plan.kcal_objetivo) {
      out.push(`- Estás ${diff > 0 ? 'por encima' : 'por debajo'} de la meta calórica más de un 10 %.`);
      prio.push(`Ajusta tus porciones para acercarte a ${plan.kcal_objetivo} kcal diarias.`);
    }
    const proteinaMin = plan.macros?.proteina_min || 0.9 * plan.proteina_g;
    if (nutr.promedio_proteina_g < proteinaMin) {
      const falta = proteinaMin - nutr.promedio_proteina_g;
      out.push(`- Te faltan ~${falta} g de proteína al día. Agrega pollo, atún, huevo, yogur griego o whey.`);
      prio.push(`Sube la proteína a ${plan.proteina_g} g/día (te faltan ~${falta} g).`);
    }
    out.push(`- Días que cumplieron calorías y proteína: ${nutr.dias_que_cumplen} de ${dias}.`);
  }

  out.push('## Entrenamiento');
  const planeadas = ent.frecuencia_planeada_semana * 4;
  out.push(`- Sesiones en 4 semanas: **${ent.sesiones_ultimas_4_semanas}** de ${planeadas} planeadas.`);
  if (ent.sesiones_ultimas_4_semanas < 0.75 * planeadas) prio.push('Cumple al menos el 80 % de las sesiones planeadas.');
  const est = ent.ejercicios.filter(e => e.estancado).map(e => e.ejercicio);
  if (est.length) out.push(`- Estancados (sin mejorar en 3 sesiones): ${est.join(', ')}. Baja 10 % el peso y reconstruye, o cambia la variante.`);
  const mejoras = ent.ejercicios.filter(e => e.sesiones >= 2 && e.e1rm_actual > e.e1rm_inicial)
    .sort((a, b) => b.e1rm_actual / b.e1rm_inicial - a.e1rm_actual / a.e1rm_inicial).slice(0, 3);
  if (mejoras.length) out.push(`- Mejor progresión: ${mejoras.map(e => `${e.ejercicio} (${e.e1rm_inicial}→${e.e1rm_actual} kg 1RM est.)`).join(', ')}.`);
  perfil.grupos_prioritarios.forEach(g => {
    const sem = (ent.series_por_grupo_ultimas_4_semanas[g] || 0) / 4;
    if (sem < 10) out.push(`- ${g} es prioritario pero recibe ~${Math.round(sem)} series/semana; apunta a 10-20.`);
  });

  out.push('## Composición corporal');
  if (corp.peso_actual !== undefined) {
    out.push(`- Peso: ${corp.peso_inicial} → **${corp.peso_actual} kg**. Según el plan deberías estar en ${corp.peso_esperado_hoy_segun_plan} kg.`);
    if (corp.ritmo_ultimos_30d_kg_semana !== undefined) {
      const r = corp.ritmo_ultimos_30d_kg_semana;
      out.push(`- Ritmo últimos 30 días: ${r >= 0 ? '+' : ''}${r} kg/semana (plan: ${plan.ritmo_kg_semana}).`);
      if (perfil.objetivo === 'Pérdida de grasa' && r > plan.ritmo_kg_semana / 2) {
        prio.push('El peso baja más lento de lo planeado: revisa la precisión del registro de comidas antes de recortar más calorías.');
      }
    }
  }
  if (corp.bio_inicial && corp.bio_actual) {
    const bi = corp.bio_inicial, ba = corp.bio_actual;
    if (bi.grasa_pct && ba.grasa_pct) out.push(`- Grasa corporal: ${bi.grasa_pct} % → ${ba.grasa_pct} %.`);
    if (bi.masa_muscular_kg && ba.masa_muscular_kg) out.push(`- Masa muscular: ${bi.masa_muscular_kg} → ${ba.masa_muscular_kg} kg.`);
  } else {
    out.push('- Registra bioimpedancia cada 2-4 semanas (mismas condiciones: en ayunas, en la mañana).');
  }
  const ci = corp.medidas_inicial?.cintura, ca = corp.medidas_actual?.cintura;
  if (ci && ca) out.push(`- Cintura: ${ci} → ${ca} cm.`);

  out.push('## Prioridades para las próximas 2 semanas');
  if (!prio.length) prio.push('Vas bien: mantén la constancia y sigue registrando todo.');
  prio.slice(0, 5).forEach((p, i) => out.push(`${i + 1}. ${p}`));
  out.push('\n*Análisis generado con reglas locales. Configura tu API key de Claude en Ajustes para un análisis con IA.*');
  return out.join('\n');
}

// ---------- Markdown -> HTML seguro (se escapa todo primero) ----------
export function renderMarkdown(md) {
  const out = [];
  let list = null;
  const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of esc(md || '').split('\n')) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^(#{1,4})\s+(.*)/))) { close(); const h = Math.min(m[1].length + 2, 6); out.push(`<h${h}>${inline(m[2])}</h${h}>`); }
    else if ((m = line.match(/^\s*[-*]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if (!line.trim()) close();
    else { close(); out.push(`<p>${inline(line)}</p>`); }
  }
  close();
  return out.join('\n');
}
