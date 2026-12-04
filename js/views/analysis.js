// Botón de análisis IA + historial de análisis.
import { db } from '../core/db.js';
import { settings } from '../core/settings.js';
import { $, $$, esc, showError, today } from '../core/ui.js';
import { renderMarkdown } from '../logic/ai.js';
import { buildSummary } from '../logic/analytics.js';
import { runAnalysis } from './dashboard.js';

export const analysisView = {
  async render({ user }) {
    const [items, summary] = await Promise.all([db.listItems(user.id, 'analyses'), buildSummary(user, today())]);
    items.sort((a, b) => b.fecha.localeCompare(a.fecha));
    const hasKey = !!settings.get().anthropicKey;
    return `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
      <h2 class="mb-0"><i class="bi bi-stars"></i> Análisis IA</h2>
      <button class="btn btn-accent btn-lg" id="btn-analyze"><i class="bi bi-stars"></i> Analizar mis datos</button>
    </div>
    <p class="text-secondary small">La IA revisa tu plan, comidas de 14 días, entrenos de 4 semanas, peso, medidas y bioimpedancia, y te dice qué mejorar.</p>
    ${hasKey ? '' : `<div class="alert alert-info small">Sin API key de Claude se usa un análisis por reglas locales. <a href="#/ajustes">Configurarla</a>.</div>`}
    <details class="mb-3"><summary class="small">Ver los datos que se envían</summary>
      <pre class="small bg-body-tertiary p-3 rounded mt-2" style="max-height:400px;overflow:auto">${esc(JSON.stringify(summary, null, 2))}</pre></details>
    ${items.length ? items.map(a => `
      <div class="card mb-3"><div class="card-body analysis">
        <div class="d-flex justify-content-between align-items-start mb-2 gap-2">
          <span class="small text-secondary">${esc(new Date(a.fecha).toLocaleString('es-CO'))} · ${esc(a.proveedor)}</span>
          <button class="btn btn-sm btn-link text-danger p-0" data-del="${esc(a.id)}"><i class="bi bi-trash"></i></button>
        </div>
        ${renderMarkdown(a.contenido)}
      </div></div>`).join('')
      : '<div class="card"><div class="card-body text-center text-secondary py-5">Aún no hay análisis. Entre más datos registres, mejores recomendaciones.</div></div>'}`;
  },
  mount(ctx) {
    $('#btn-analyze').addEventListener('click', e => runAnalysis(e.currentTarget, ctx));
    $$('[data-del]').forEach(b => b.addEventListener('click', async () => {
      try { await db.deleteItem(ctx.user.id, 'analyses', b.dataset.del); ctx.rerender(); } catch (err) { showError(err); }
    }));
  },
};
