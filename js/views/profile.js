// Perfil (recalcula el plan) y ajustes del dispositivo.
import { logout } from '../core/auth.js';
import { supabase } from '../core/supabase.js';
import { db } from '../core/db.js';
import { settings } from '../core/settings.js';
import { $, busy, download, esc, flash, FormError, showError, today } from '../core/ui.js';
import { progressSorted } from '../logic/analytics.js';
import { profileFromForm } from '../logic/calc.js';
import { generateRoutine } from '../logic/routines.js';
import { mountProfileFields, profileFields } from './profileForm.js';

export const profileView = {
  render({ user }) {
    return `
    <div class="row justify-content-center"><div class="col-lg-9">
      <h2 class="mb-3">Mi perfil</h2>
      <form class="card mb-3" id="profile-form" novalidate><div class="card-body p-3 p-md-4">
        ${profileFields(user.profile, { pesoLabel: 'Peso inicio del plan' })}
        <div class="form-check mb-2"><input class="form-check-input" type="checkbox" name="reiniciar_plan" value="si" id="reiniciar">
          <label class="form-check-label" for="reiniciar">Reiniciar el plan desde hoy con mi último peso registrado</label></div>
        <div class="form-check mb-3"><input class="form-check-input" type="checkbox" name="regenerar_rutina" value="si" id="regen">
          <label class="form-check-label" for="regen">Regenerar rutina sugerida (reemplaza la actual)</label></div>
        <button class="btn btn-accent w-100 w-md-auto">Guardar cambios</button>
      </div></form>

      <form class="card" id="pw-form"><div class="card-body p-3 p-md-4">
        <h5 class="section-title"><i class="bi bi-shield-lock"></i> Cambiar contraseña</h5>
        <div class="row g-2">
          <div class="col-12 col-md-4"><input name="actual" type="password" class="form-control" placeholder="Actual" required></div>
          <div class="col-6 col-md-4"><input name="nueva" type="password" class="form-control" placeholder="Nueva" minlength="8" required></div>
          <div class="col-6 col-md-4"><input name="nueva2" type="password" class="form-control" placeholder="Repetir" minlength="8" required></div>
        </div>
        <button class="btn btn-outline-secondary mt-3">Cambiar contraseña</button>
      </div></form>
    </div></div>`;
  },

  mount(ctx) {
    const { user } = ctx;
    const form = $('#profile-form');
    mountProfileFields(form);
    form.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(form);
      busy(form, async () => {
        try {
          const np = profileFromForm(fd, user.profile);
          if (fd.get('reiniciar_plan') === 'si') {
            const conPeso = (await progressSorted(user.id)).filter(x => x.peso);
            np.peso_kg = conPeso.at(-1)?.peso || np.peso_kg;
            if (np.objetivo === 'perdida_grasa' && np.peso_deseado_kg >= np.peso_kg) {
              throw new FormError('Tu peso actual ya es menor o igual al deseado: ajusta el objetivo.');
            }
          }
          await db.updateUser(user.id, u => { u.profile = np; });
          if (fd.get('regenerar_rutina') === 'si') await db.setDoc(user.id, 'routine', generateRoutine(np, today()));
          flash('Perfil actualizado. Tu plan se recalculó.');
          ctx.go('/inicio');
        } catch (err) { showError(err); }
      });
    });

    $('#pw-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      busy(e.target, async () => {
        try {
          const actual = String(fd.get('actual') || '');
          const nueva = String(fd.get('nueva') || '');
          if (!actual) throw new FormError('Introduce tu contraseña actual.');
          if (nueva.length < 8 || nueva !== fd.get('nueva2')) throw new FormError('La nueva contraseña debe tener 8+ caracteres y coincidir.');
          const { error: signInError } = await supabase.auth.signInWithPassword({
            email: `${user.username}@fittrack.local`, password: actual,
          });
          if (signInError) throw new FormError('La contraseña actual no es correcta.');
          const { error } = await supabase.auth.updateUser({ password: nueva });
          if (error) throw error;
          e.target.reset();
          flash('Contraseña actualizada.');
          ctx.rerender();
        } catch (err) { showError(err); }
      });
    });
  },
};

export const settingsView = {
  render() {
    const s = settings.get();
    return `
    <div class="row justify-content-center"><div class="col-lg-8">
      <h2 class="mb-3">Ajustes</h2>
      <div class="card mb-3"><div class="card-body p-3 p-md-4">
        <h5 class="section-title"><i class="bi bi-database"></i> Almacenamiento</h5>
        <p class="mb-2"><i class="bi bi-cloud-check"></i> Datos privados guardados en <strong>Supabase</strong>.</p>
        <div class="d-flex flex-wrap gap-2">
          <button class="btn btn-outline-secondary" id="btn-backup"><i class="bi bi-download"></i> Descargar backup JSON</button>
        </div>
      </div></div>

      <form class="card mb-3" id="ai-form"><div class="card-body p-3 p-md-4">
        <h5 class="section-title"><i class="bi bi-stars"></i> IA (Claude)</h5>
        <p class="small text-secondary">La API key se guarda <strong>solo en este navegador</strong> y se usa para llamar directo a la API de Anthropic.
          Obténla en <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>.</p>
        <div class="row g-2">
          <div class="col-12 col-md-8"><input name="anthropicKey" type="password" class="form-control" placeholder="sk-ant-…" value="${esc(s.anthropicKey || '')}"></div>
          <div class="col-12 col-md-4"><input name="anthropicModel" class="form-control" placeholder="claude-sonnet-5-5" value="${esc(s.anthropicModel || '')}"></div>
        </div>
        <button class="btn btn-accent mt-3">Guardar</button>
      </div></form>
    </div></div>`;
  },

  mount(ctx) {
    $('#ai-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      settings.set({ anthropicKey: String(fd.get('anthropicKey')).trim(), anthropicModel: String(fd.get('anthropicModel')).trim() });
      flash('Ajustes de IA guardados en este dispositivo.');
      ctx.rerender();
    });

    // Backup: todos los JSON del usuario en un solo archivo (sin fotos)
    $('#btn-backup').addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const uid = ctx.user.id, out = { exportado: new Date().toISOString(), usuario: { ...ctx.user, password: undefined } };
        for (const name of ['meals', 'foods_custom', 'workouts', 'progress', 'analyses']) out[name] = await db.listItems(uid, name);
        out.routine = await db.getDoc(uid, 'routine');
        download(`fittrack-backup-${today()}.json`, JSON.stringify(out, null, 1));
      } catch (err) { showError(err); } finally { btn.disabled = false; }
    });
  },
};
