// Pantalla inicial: conectar el repo privado de GitHub donde se guardan los datos.
import { db } from '../core/db.js';
import { GitHubBackend } from '../core/github.js';
import { settings } from '../core/settings.js';
import { $, busy, esc, flash, showError } from '../core/ui.js';

// Conexión administrada por Supabase; no se solicitan tokens al usuario.
export const connectView = {
  render() {
    return `
    <div class="row justify-content-center"><div class="col-lg-7 col-xl-6">
      <div class="text-center mb-4">
        <h1 class="fw-bold"><i class="bi bi-lightning-charge-fill text-accent"></i> FitTrack</h1>
        <p class="text-secondary mb-0">La aplicación está conectada a Supabase.</p>
      </div>
      <div class="card"><div class="card-body p-4 text-center">
        <p class="mb-3">Tus datos se guardan en tu cuenta privada y no necesitas crear un token de GitHub.</p>
        <div class="d-flex gap-2">
          <a class="btn btn-accent flex-fill" href="#/login">Iniciar sesión</a>
          <a class="btn btn-outline-light flex-fill" href="#/registro">Crear cuenta</a>
        </div>
      </div></div>
    </div></div>`;
  },
};
