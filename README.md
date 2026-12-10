# FitTrack 💪 (GitHub Pages)

Tracker de cambio físico 100 % estático (HTML + JavaScript, sin servidor ni build). Corre en **GitHub Pages**
y guarda tus datos como **JSON + fotos en un repositorio privado de GitHub**, así que se sincroniza entre tu PC y tu celular.

```
Repo público  "fittrack"        → el código (este repo) → https://<tu-usuario>.github.io/fittrack/
Repo privado  "fittrack-data"   → tus datos (users.json, comidas, entrenos, progreso, fotos)
```

## Funcionalidades

- **Usuario**: objetivo (pérdida de grasa / aumento de músculo), nombre, fecha de nacimiento (calcula la edad), peso, estatura, peso deseado, semanas, actividad, lesiones, grupos prioritarios y deporte. Calcula TMB, gasto diario, déficit y macros, con vista previa en vivo.
- **Login** con "Mantener sesión iniciada" (30 días). Contraseñas con PBKDF2-SHA256.
- **Nutrición**: base de unos 100 alimentos (incluye comida colombiana), alimentos propios o entrada manual. Muestra los totales del día contra la meta, si **cumple o no**, el historial de 14 días y permite copiar las comidas de otro día.
- **Rutina**: rutina **sugerida** según objetivo, días, experiencia, **lesiones** (excluye ejercicios contraindicados) y **grupos prioritarios**, más un editor para **personalizarla**. Registro de series (peso × reps) precargado con la sesión anterior, sugerencia de progresión y gráficas por ejercicio (peso máximo, 1RM estimado y volumen).
- **Progreso**: peso, 8 medidas, 8 datos de **bioimpedancia** y fotos (que se comprimen antes de subir). Incluye gráficas y un **comparador de fotos**.
- **Análisis IA**: un botón envía el resumen de todo a **Claude**. Sin API key usa un análisis por reglas locales.
- **Responsive**: barra inferior tipo app en el celular y se puede instalar en la pantalla de inicio.

**Fórmula del déficit**: `((peso actual − peso deseado) × 7700 / semanas) / 7`. Ej.: 90 → 80 kg en 20 semanas = 550 kcal/día.
Las calorías nunca bajan de max(TMB, 1500 H / 1200 M); si la fórmula da algo más agresivo, la app avisa.

## Puesta en marcha (10 min)

### 1. Publicar la app
1. Crea un repo **público** llamado `fittrack` y sube todos estos archivos a la raíz (incluido `.nojekyll`).
2. Ve a **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)` → Save**.
3. En 1-2 minutos queda en `https://<tu-usuario>.github.io/fittrack/`.

> GitHub Pages gratis exige que el repo del **código** sea público. Eso no es problema porque el código no tiene datos ni claves.

### 2. Crear el repo de datos
1. Crea un repo **privado** llamado `fittrack-data` y marca **Add a README file** (la API no escribe en repos vacíos).

### 3. Crear el token
1. Entra a **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. En **Repository access** elige **Only select repositories → `fittrack-data`**.
3. En **Permissions → Repository permissions → Contents** pon **Read and write**.
4. Copia el token (`github_pat_…`).

### 4. Conectar
Abre la app, pega usuario, repo y token, y crea tu usuario. En el celular haz lo mismo una sola vez y después usa
**Compartir → Agregar a pantalla de inicio** para tenerla como app.

### 5. IA (opcional)
En **Ajustes** pega tu API key de Claude (`sk-ant-…`, de console.anthropic.com). Se guarda solo en ese navegador.

## Seguridad: lo que debes saber

- El **token** y la **API key** se guardan en el `localStorage` del navegador de cada dispositivo. Úsalos solo en tus propios dispositivos.
- El token solo tiene acceso al repo de datos, así que si alguien lo obtuviera, no podría tocar tus otros repos. Si pierdes el celular, **revoca el token** en GitHub y crea uno nuevo.
- Pon un **límite de gasto** a tu API key en la consola de Anthropic.
- La protección real de los datos es el **repo privado + token**. El login de la app separa usuarios y evita que alguien que abra tu navegador vea todo.
- Los fine-grained tokens vencen (tú eliges la fecha). Cuando venza, crea otro y pégalo en **Ajustes → Cambiar conexión**.

## Cómo se guardan los datos

```
fittrack-data/
├── users.json                          # cuentas + perfil
├── users/<id>/meals.json               # comidas
├── users/<id>/foods_custom.json        # alimentos propios
├── users/<id>/routine.json             # rutina actual
├── users/<id>/workouts.json            # sesiones (peso × reps)
├── users/<id>/progress.json            # peso, medidas, bioimpedancia
├── users/<id>/analyses.json            # análisis IA
└── uploads/<id>/*.jpg                  # fotos
```

Cada cambio queda como un **commit**, así que tienes el historial completo en GitHub. Si dos dispositivos guardan al
mismo tiempo, la app detecta el conflicto, relee el archivo y reintenta sin perder datos.
Es la misma estructura de la versión Flask, así que más adelante se puede migrar a un backend sin rehacer los datos.

## Estructura del código

```
index.html                 # shell + navegación (superior en escritorio, inferior en móvil)
css/app.css
js/app.js                  # router por hash (#/inicio, #/nutricion, …)
js/core/
  github.js                # Contents API: leer/escribir JSON y fotos, manejo de conflictos (sha)
  localdb.js               # alternativa IndexedDB ("probar solo en este navegador")
  db.js                    # capa de datos con cache y reintentos
  auth.js                  # PBKDF2 + sesión
  settings.js, ui.js       # configuración del dispositivo, utilidades, gráficas, compresión de fotos
js/logic/                  # calc.js, routines.js, analytics.js, ai.js
js/views/                  # una vista por pantalla
seed/foods.json            # base de alimentos (editable)
seed/exercises.json        # biblioteca de ejercicios con contraindicaciones por lesión
```

## Probar en local

Los módulos ES no funcionan con `file://`, así que levanta un servidor simple:

```bash
python -m http.server 8000
# abre http://localhost:8000
```

> Los valores nutricionales son aproximados y las recomendaciones no reemplazan a un profesional de salud.

## Créditos

- Imágenes de ejercicios (`img/ejercicios/`): [Free Exercise DB](https://github.com/yuhonas/free-exercise-db), dominio público (Unlicense).
