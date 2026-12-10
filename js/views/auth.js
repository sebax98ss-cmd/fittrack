// Login y registro.
import { login } from '../core/auth.js';
import { db } from '../core/db.js';
import { $, busy, FormError, nowIso, showError, today } from '../core/ui.js';
import { profileFromForm } from '../logic/calc.js';
import { generateRoutine } from '../logic/routines.js';
import { mountProfileFields, profileFields } from './profileForm.js';

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,30}$/;

export const loginView = {
  render() {
    return `
    <div class="row justify-content-center align-items-center auth-screen"><div class="col-sm-9 col-md-6 col-lg-4">
      <div class="text-center my-4">
        <h1 class="fw-bold"><i class="bi bi-lightning-charge-fill text-accent"></i> FitTrack</h1>
        <p class="text-secondary">Tu cambio físico, medido.</p>
      </div>
      <form class="card" id="login-form"><div class="card-body p-4">
        <div class="mb-3"><label class="form-label">Usuario</label>
          <input name="username" class="form-control" required autocomplete="username" autocapitalize="none"></div>
        <div class="mb-3"><label class="form-label">Contraseña</label>
          <input name="password" type="password" class="form-control" required autocomplete="current-password"></div>
        <button class="btn btn-accent w-100">Entrar</button>
      </div></form>
      <p class="text-center mt-3">¿No tienes cuenta? <a href="#/registro">Crear usuario</a></p>
    </div></div>`;
  },
  mount(ctx) {
    $('#login-form').addEventListener('submit', e => {
      e.preventEvent?.();
      e.preventDefault();
      const fd = new FormData(e.target);
      busy(e.target, async () => {
        try {
          const user = await db.signIn(fd.get('username') || '', fd.get('password') || '');
          if (!user) throw new Error('El usuario no está disponible.');
          login(user, true);
          ctx.go('/inicio');
        } catch (err) { showError(err); }
      }, 'Entrando…');
    });
  },
};

export const registerView = {
  render() {
    return `
    <div class="row justify-content-center"><div class="col-lg-9">
      <h2 class="mb-1">Crear usuario</h2>
      <p class="text-secondary mb-3">Con estos datos calculamos tu metabolismo, tus calorías, tus macros y tu rutina sugerida.</p>
      <form class="card" id="reg-form" novalidate><div class="card-body p-3 p-md-4">
        <h5 class="section-title"><i class="bi bi-key"></i> Acceso</h5>
        <div class="row g-2 g-md-3 mb-4">
          <div class="col-12 col-md-4"><label class="form-label">Usuario</label>
            <input name="username" class="form-control" required autocomplete="username" autocapitalize="none"></div>
          <div class="col-6 col-md-4"><label class="form-label">Contraseña</label>
            <input name="password" type="password" class="form-control" minlength="8" required autocomplete="new-password"></div>
          <div class="col-6 col-md-4"><label class="form-label">Repetir</label>
            <input name="password2" type="password" class="form-control" minlength="8" required autocomplete="new-password"></div>
        </div>
        ${profileFields({})}
        <button class="btn btn-accent btn-lg w-100">Crear usuario y calcular mi plan</button>
      </div></form>
      <p class="text-center mt-3">¿Ya tienes cuenta? <a href="#/login">Inicia sesión</a></p>
    </div></div>`;
  },
  mount(ctx) {
    const form = $('#reg-form');
    mountProfileFields(form);
    form.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(form);
      busy(form, async () => {
        try {
          const username = String(fd.get('username') || '').trim();
          if (!USERNAME_RE.test(username)) throw new FormError('Usuario: 3-30 caracteres (letras, números, punto, guion o guion bajo).');
          const password = String(fd.get('password') || '');
          if (password.length < 8) throw new FormError('La contraseña debe tener al menos 8 caracteres.');
          if (password !== fd.get('password2')) throw new FormError('Las contraseñas no coinciden.');
          const profile = profileFromForm(fd);
          const user = await db.createUser(username, password, profile);
          await db.addItem(user.id, 'progress', { fecha: profile.fecha_inicio, peso: profile.peso_kg, medidas: {}, bio: {}, fotos: [], notas: 'Registro inicial', creado: nowIso() });
          await db.setDoc(user.id, 'routine', generateRoutine(profile, today()));
          ctx.go('/inicio');
        } catch (err) { showError(err); }
      }, 'Creando…');
    });
  },
};
