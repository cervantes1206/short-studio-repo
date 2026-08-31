# Shorts Studio

App con backend propio para crear guiones de YouTube Shorts con ayuda de IA, revisarlos, validarlos manualmente y — de forma opcional — publicarlos directamente en tu propio canal de YouTube. Es la base de un pipeline más grande (voz, imágenes y ensamblado de video con IA) que se irá construyendo por fases.

No es un bot de publicación automática. Cada video pasa por un checklist que marcas tú mismo y una confirmación explícita antes de subirse.

## Qué hace

1. **Generar** — describes el tema, tono, duración y audiencia; el backend le pide a un modelo de IA (vía la API gratuita de NVIDIA) que genere gancho, guion por bloques, opciones de título, descripción, hashtags y texto de miniatura.
2. **Revisar** — todos los campos quedan editables. El contenido generado es un punto de partida, no una versión final. Desde aquí también puedes: generar (o regenerar/editar, bloque por bloque) una imagen relacionada por bloque vía Gemini ("Nano Banana"); elegir la voz narradora de tu propia cuenta de ElevenLabs y generar la narración; y armar el short completo (imágenes con movimiento tipo Ken Burns + voz + subtítulos incrustados, o —opcionalmente— video generado por IA por bloque) con ffmpeg, para verlo antes de publicarlo.
3. **Validar** — un checklist manual (guion revisado, sin derechos de autor, sin clickbait, cumple normas de YouTube) más un interruptor para declarar contenido sintético/alterado por IA.
4. **Exportar / Publicar** — copia los campos para subirlos tú mismo en YouTube Studio, o conecta tu canal y publica directamente desde la interfaz, con visibilidad privada por defecto y confirmación antes de cada subida.

Los proyectos se guardan en una base de datos propia (no en el navegador) para que puedas retomarlos desde cualquier sesión.

## Uso

Esta app ya **requiere el backend** (carpeta `server/`) — la generación con IA ya no corre en el navegador ni guarda ninguna clave ahí. Ver "Configurar el backend" abajo.

```bash
cd server
npm install
cp ../.env.example ../.env   # y pega tu NVIDIA_API_KEY real
npm start
# abre http://localhost:3001
```

El servidor sirve tanto la API (`/api/projects`) como el frontend estático (`index.html`, `manifest.json`, `sw.js`, `icons/`) — no hace falta levantar nada más aparte. Solo la publicación a YouTube necesita que esté servido por HTTP/HTTPS por el requisito de "Authorized JavaScript origin" de Google (ver abajo).

> Antes esta app era un solo archivo estático sin backend. Si desplegaste una versión anterior en GitHub Pages, **ya no funcionará la generación de guiones ahí** — GitHub Pages solo sirve archivos estáticos y no puede correr `server/`. Necesitas un hosting que ejecute Node.js (Render, Railway, Fly.io, un VPS propio, etc.) para desplegar la versión completa.

## Configurar el backend

1. `cd server && npm install`.
2. Copia `.env.example` a `.env` en la raíz del proyecto y pega tu clave real de NVIDIA. Esta clave **vive solo en el servidor** — nunca se envía al navegador.
3. `npm start` — arranca en el puerto de `PORT` (por defecto 3001).
4. Los proyectos se guardan en `server/shorts-studio.db` (SQLite), creada automáticamente en el primer arranque.

### Generación con IA vía NVIDIA (gratis)

La generación de guiones usa la [API gratuita de NVIDIA](https://build.nvidia.com) (NIM), compatible con el formato de OpenAI, sin necesidad de tarjeta de crédito:

1. Crea una cuenta gratuita en [build.nvidia.com](https://build.nvidia.com) (NVIDIA Developer Program).
2. Abre cualquier modelo del catálogo (por ejemplo, busca "deepseek") y haz clic en **Get API Key** — obtienes una key `nvapi-...` con ~1.000 créditos de prueba gratis (hasta 5.000 verificando una cuenta con correo empresarial) y un límite de 40 solicitudes/minuto.
3. Pega esa key en `NVIDIA_API_KEY` dentro de `.env`.
4. `NVIDIA_MODEL` controla qué modelo se usa (por defecto `deepseek-ai/deepseek-v4-pro`). El catálogo de NVIDIA renombra sus modelos de vez en cuando — si ves un error 400/404 al generar, entra a build.nvidia.com, abre el modelo que quieras usar y copia el valor exacto de `"model"` del snippet de código que te muestra ahí.

> Nota: los créditos gratuitos de NVIDIA son para desarrollo/pruebas, no para uso en producción con usuarios reales a gran escala (eso requiere licencia NVIDIA AI Enterprise). Para el uso personal de esta app, el tier gratuito alcanza sobra.

> Nota sobre velocidad: los modelos gratuitos corren en funciones serverless que "duermen" cuando no se usan. La primera generación después de un rato inactivo puede tardar bastante (se vieron casos de +30s) mientras la función arranca — el backend reintenta automáticamente esos fallos iniciales. Generaciones seguidas son mucho más rápidas.

### Generación de imágenes vía Gemini 2.5 Flash Image / "Nano Banana" (con costo)

Cada bloque del guion trae una nota de "qué mostrar en pantalla" — el botón **"Generar imágenes relacionadas"** (paso 02, Revisar) le pasa esa nota a Gemini para generar una imagen por bloque. Necesita `GEMINI_API_KEY` en `.env` ([aistudio.google.com/apikey](https://aistudio.google.com/apikey)) **con facturación habilitada en el proyecto** — el modelo de imagen no tiene tier gratuito (a diferencia de los modelos de texto de Gemini); sin facturación, la API responde 429 con cuota 0.

- `GEMINI_IMAGE_MODEL` en `.env` controla el modelo (por defecto `gemini-2.5-flash-image`).
- El chat de imagen por bloque ("Pedile un cambio a la imagen...") usa el mismo modelo para **edición real** de la imagen existente (no reescribe el prompt y regenera desde cero) — le manda la imagen actual + la instrucción, y Gemini devuelve la misma composición con el cambio pedido.
- Las imágenes se guardan en `server/storage/<id-del-proyecto>/` (no se suben al repo — están en `.gitignore`).
- Antes se usaba Pollinations.ai (gratis, sin cuenta, sin edición real) — sigue siendo una alternativa válida si preferís no pagar; ver el historial de `server/providers/image.js`.

> Nota importante ya aprendida en este proyecto: los modelos de imagen que aparecen en el catálogo de build.nvidia.com (FLUX, Stable Diffusion, Qwen-Image) **no tienen versión gratuita alojada** — solo existen como contenedor Docker que corres tú mismo en tu propia GPU. Por eso esta app usa NVIDIA solo para texto.

Cada bloque tiene su propio botón **"Regenerar imagen"** (o "Generar imagen" si todavía no tiene una) — puedes editar el texto de la descripción visual de ese bloque antes de regenerar, sin tocar los demás bloques ni volver a generar todo el short.

### Narración con voz IA vía ElevenLabs

El botón **"Generar narración (voz IA)"** (paso 02, Revisar) genera un audio por bloque a partir del texto de ese bloque, usando la [API de ElevenLabs](https://elevenlabs.io):

1. Crea una cuenta gratuita en [elevenlabs.io](https://elevenlabs.io) (el plan gratuito incluye un límite mensual de caracteres, suficiente para probar).
2. Copia tu API key desde el panel de tu cuenta y pégala en `ELEVENLABS_API_KEY` dentro de `.env`.
3. El selector de voz junto al botón de narración carga en vivo (`GET /api/voices`) todas las voces de tu cuenta — elige una, y opcionalmente escucha su muestra con el botón "▶ Escuchar", antes de generar. Se guarda por short (no por bloque). `ELEVENLABS_VOICE_ID` en `.env` solo se usa como respaldo mientras un proyecto no tenga voz elegida.
4. La duración real de cada audio (medida con `ffprobe`) se guarda junto al bloque — esa duración es la que luego define cuánto tiempo dura el video de ese bloque en el short final.

### Armar el video final vía ffmpeg

El botón **"Armar y ver el short"** (paso 02, Revisar) junta, para cada bloque, su imagen (o clip) + su audio narrado + su texto como subtítulo incrustado, y concatena todos los bloques en un solo MP4 vertical (720x1280) que se puede previsualizar ahí mismo antes de pasar a Validar/Publicar. Requiere que **todos** los bloques ya tengan imagen y narración generadas.

Hay dos estilos de video, elegibles justo antes de este botón:

- **🖼️ Movimiento simple (gratis, por defecto)** — Ken Burns: cada imagen fija hace un zoom/paneo lento con ffmpeg (sin costo extra, sin proveedor nuevo).
- **🎬 Video generado por IA (opcional, con costo)** — cada bloque se convierte en un clip de video real vía fal.ai en vez de una imagen fija. Estimado real (verificado con la API de fal.ai): **~$0.084/segundo** con el modelo por defecto, es decir **~$2-3 por short** de 4 bloques — se cobra en tu propia cuenta de fal.ai, y tarda bastante más (varios minutos). Necesita `FAL_KEY` en `.env`; sin esa clave, elegir esta opción muestra un aviso claro en vez de fallar en silencio.

Necesitas `ffmpeg`/`ffprobe` con soporte para el filtro `drawtext` (subtítulos incrustados) y `zoompan` (Ken Burns). El `ffmpeg` normal de Homebrew (`brew install ffmpeg`) **no trae soporte de texto** — instala la variante completa:
```bash
brew install ffmpeg-full
```
`FFMPEG_PATH` y `FFPROBE_PATH` en `.env` deben apuntar a los binarios de `ffmpeg-full` (por ejemplo `/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg` y `.../ffprobe` en macOS con Homebrew Apple Silicon), porque `ffmpeg-full` es "keg-only" y no se agrega solo al PATH. El video final se guarda en `server/storage/<id-del-proyecto>/short.mp4` (tampoco se sube al repo).

## Contenido diario católico (Evangelio + santo del día → 6 videos)

El panel colapsable **"✝️ Contenido diario católico"** (arriba del paso 01) automatiza la rutina de un canal católico diario: subes dos PDF —el Evangelio del día y la biografía del santo del día— y de un solo click se generan **6 guiones**, cada uno como un proyecto normal:

- **1 short** con el Evangelio del día.
- **3 reflexiones sencillas** sobre ese mismo Evangelio, cada una con un ángulo distinto (vida personal, familia, trabajo) para que no salgan casi iguales.
- **1 video largo** (8+ min) con la vida del santo del día.
- **1 video largo** que combina Evangelio + santo, pensado para acumular horas de reproducción y calificar al Programa de Socios de YouTube.

Cada PDF se usa como **fuente de referencia** para que la IA escriba el guion (igual que el campo "Info de referencia en PDF" del paso 01) — no se copia textual: la IA redacta gancho, beats con tiempo/narración/nota visual, títulos, descripción y hashtags a partir de ese contenido. Si tu PDF ya es un guion cerrado que quieres usar palabra por palabra sin que la IA lo reescriba, genera cada video por separado desde el paso 01 y pega el texto directamente en el guion por bloques (paso 02) en vez de usar este panel.

Los 6 quedan en "Tus shorts" en stage 2 (Revisar) — desde ahí seguís el flujo normal de la app para cada uno: generar imágenes, narración y armar el video, y exportar/publicar. La generación es secuencial (no en paralelo) para no saturar el límite de 40 solicitudes/minuto de la API gratuita de NVIDIA; los 2 videos largos tardan bastante más que los shorts. Si algún guion falla (por ejemplo, un timeout de la IA), los demás igual se generan — el panel te muestra cuál falló y por qué, sin perder los que sí funcionaron.

**TikTok:** por ahora no hay publicación automática a TikTok (eso necesita una app propia registrada en TikTok for Developers con acceso a la Content Posting API, aprobada por TikTok). El video final queda descargable como MP4 vertical desde cada proyecto — lo subes tú mismo a TikTok. Si en algún momento tienes esas credenciales, se puede agregar publicación directa igual que existe hoy para YouTube.

## Conectar tu canal de YouTube (opcional)

La publicación directa usa OAuth de Google desde el navegador — tus credenciales nunca pasan por ningún servidor intermedio. Necesitas tu propio proyecto de Google Cloud:

1. Crea un proyecto en [Google Cloud Console](https://console.cloud.google.com/).
2. Habilita la **YouTube Data API v3** (menú "APIs y servicios" → "Biblioteca").
3. Crea una credencial OAuth 2.0 de tipo **Aplicación web**.
4. En **Authorized JavaScript origins**, agrega el origen exacto donde sirvas este archivo (por ejemplo `https://tuusuario.github.io` si usas GitHub Pages, o `http://localhost:8080` en local). La interfaz te muestra el origen exacto que necesita en el panel "Canales de YouTube".
5. Pega el Client ID en ese panel dentro de la app y autoriza tu canal.

**Limitaciones que impone Google, no esta herramienta:**
- Mientras tu proyecto esté en modo "Testing" (sin verificación de Google), solo puedes subir videos como **privados**, y hasta 100 cuentas de prueba pueden autorizarlo. Para uso personal es suficiente.
- Los tokens de acceso expiran cada hora; la app te pedirá reautorizar antes de publicar si el token venció.
- Publicar contenido público de forma permanente requiere pasar la verificación OAuth de Google, un proceso que ellos gestionan directamente.

## Estructura

```
shorts-studio/
├── index.html          # frontend: HTML, CSS y JS en un solo archivo
├── manifest.json       # metadata de la PWA (nombre, iconos, colores)
├── sw.js               # service worker: cachea el shell de la app para uso offline
├── icons/               # iconos de la app (192, 512, 180 apple-touch, 32 favicon)
├── .env.example         # plantilla de variables de entorno (NVIDIA_API_KEY, ELEVENLABS_API_KEY, FFMPEG_PATH, PORT...)
├── server/
│   ├── index.js         # servidor Express: sirve la API, el frontend y /storage
│   ├── db.js             # conexión SQLite + creación de tablas (projects, beats, jobs)
│   ├── storage.js        # guarda imágenes, audios y el video final en server/storage/<id>/
│   ├── routes/projects.js   # endpoints /api/projects (crear, listar, ver, editar, imágenes, voz, video)
│   ├── routes/daily.js   # endpoint /api/daily — pipeline de contenido diario católico (ver abajo)
│   ├── providers/llm.js  # llamada a la API gratuita de NVIDIA (NIM) para el guion
│   ├── providers/image.js  # llamada a Gemini ("Nano Banana") para generar/editar imágenes por bloque
│   ├── providers/tts.js   # llamada a ElevenLabs para la narración con voz IA por bloque
│   ├── providers/assembly.js  # ensamblado ffmpeg: imagen + audio + subtítulo incrustado por bloque → MP4 final
│   └── director/prompt.js  # el prompt que define cómo la IA planea cada guion
└── README.md
```

Las fuentes se cargan desde Google Fonts y la autenticación de YouTube desde Google Identity Services (`accounts.google.com/gsi/client`), ambas por CDN — eso sigue corriendo en el navegador. Solo la generación con IA se mudó al backend.

## Instalar como app (PWA)

La interfaz es una PWA instalable: en Chrome/Edge (Android o desktop) aparece un ícono de instalación en la barra de direcciones o en el menú ("Instalar app" / "Agregar a pantalla de inicio"); en Safari iOS es Compartir → "Agregar a pantalla de inicio".

Esto **requiere que la app esté servida por HTTP/HTTPS** (no funciona abriendo el archivo con `file://`), porque el service worker que la hace instalable y con soporte offline solo se registra en esos contextos. Con `npm start` (ver "Uso" arriba) ya queda servida en `http://localhost:3001`.

## Desplegar en producción

Como la app ahora tiene backend (Node/Express + SQLite), **GitHub Pages ya no sirve** para desplegarla completa — solo hostea archivos estáticos y no puede correr `server/`. Necesitas un hosting que ejecute Node.js, por ejemplo Render, Railway, Fly.io o un VPS propio: sube el repo, configura `NVIDIA_API_KEY` (y opcionalmente `NVIDIA_MODEL`) como variable de entorno del servicio (no como archivo `.env` versionado), y arranca con `npm start` dentro de `server/`. Usa la URL pública que te den como "Authorized JavaScript origin" en el paso anterior de YouTube.

## Licencia

MIT — úsalo, modifícalo y adáptalo libremente.
