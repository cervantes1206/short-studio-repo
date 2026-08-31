// Director prompt — Phase 1: carries over the original client-side prompt verbatim.
// Phase 2 will expand this into a versioned, explicit retention-rules rubric
// (hook timing, beat cadence, target duration, captions, loop/CTA ending).
const VERSION = 'v1-baseline';

function buildScriptPrompt({ tema, tono, duracion, audiencia, fuente }) {
  const base = `Eres guionista de YouTube Shorts. Tema: "${tema}". Tono: ${tono}. Duración objetivo: ${duracion}. Audiencia: ${audiencia || 'general'}.
Genera un gancho para los primeros 2 segundos, entre 4 y 6 bloques de guion ("beats") que cubran toda la duración con su tiempo y una nota de qué mostrar en pantalla, 3 opciones de título, una descripción de 2-3 frases para YouTube, 3 hashtags y un texto corto para la miniatura.`;

  if (!fuente) return base;

  return `${base}

Usa la siguiente información de referencia sobre el tema (extraída de un PDF que subió el usuario) para que el guion sea preciso y esté bien fundamentado. No la copies textual ni la cites como fuente dentro del guion — resúmela y adáptala al tono y formato de un Short:
"""
${fuente}
"""`;
}

// buildLongFormScriptPrompt — guion de formato largo (8+ min), pensado para
// acumular horas de reproducción y calificar al Programa de Socios de
// YouTube. Difiere del Short en tres cosas: estructura por capítulos, bloques
// de narración mucho más largos, y notas visuales pensadas para imágenes
// fijas con movimiento (animar 8 minutos con IA sería carísimo — ver
// providers/video.js), reservando la animación para momentos puntuales.
// Un bloque = una imagen en pantalla. Más de ~30s sobre la misma imagen se
// siente estático y mata la retención, así que la cantidad de bloques sale de
// la duración, no del criterio del modelo (dejado a su criterio devuelve un
// bloque por capítulo, con 90s de narración cada uno).
const SEGUNDOS_POR_BLOQUE = 30;
const PALABRAS_POR_MINUTO = 150;

function metasDeLargo(duracion) {
  const minutos = parseInt(String(duracion).match(/\d+/)?.[0] || '8', 10);
  return {
    minutos,
    bloques: Math.round((minutos * 60) / SEGUNDOS_POR_BLOQUE),
    palabrasTotales: minutos * PALABRAS_POR_MINUTO,
    palabrasPorBloque: Math.round((SEGUNDOS_POR_BLOQUE / 60) * PALABRAS_POR_MINUTO)
  };
}

function buildLongFormScriptPrompt({ tema, tono, duracion, audiencia, fuente }) {
  const meta = metasDeLargo(duracion);
  const base = `Eres guionista de YouTube especializado en videos largos que retienen audiencia. Tema: "${tema}". Tono: ${tono}. Duración objetivo: ${duracion}. Audiencia: ${audiencia || 'general'}.

VOLUMEN OBLIGATORIO — un video de ${meta.minutos} minutos necesita aproximadamente ${meta.palabrasTotales} palabras de narración en total, repartidas en unos ${meta.bloques} bloques de ~${meta.palabrasPorBloque} palabras cada uno. Un guion más corto que eso NO llena la duración pedida y no sirve. No agrupes todo un capítulo en un solo bloque: cada capítulo se divide en varios bloques.

Escribe un guion completo para un video de esa duración, estructurado para maximizar retención:

- GANCHO (primeros 30 segundos): plantea lo que el espectador va a ganar viendo el video, o una pregunta/afirmación que genere curiosidad real. No hagas presentación larga ni "hola, bienvenidos a mi canal" — el espectador se va en los primeros segundos si no ve valor.
- CUERPO: divide el contenido en 4 a 7 capítulos con título propio. Cada capítulo debe entregar valor por sí mismo. Al cerrar cada capítulo, adelanta brevemente lo que viene para que el espectador siga.
- CIERRE: resume lo esencial y termina con una llamada a la acción concreta.

Divide el guion en bloques ("beats"). Cada bloque:
- Pertenece a un capítulo (campo "seccion", el mismo título para todos los bloques de ese capítulo). Cada capítulo debe tener VARIOS bloques, nunca uno solo.
- Lleva su rango de tiempo aproximado (campo "tiempo", ej. "1:30-2:00"), de unos ${SEGUNDOS_POR_BLOQUE} segundos.
- Tiene una narración de ~${meta.palabrasPorBloque} palabras (campo "texto"), en varias frases completas. NO escribas bloques de una sola frase.
- Tiene una nota visual (campo "visual") concreta y filmable.

IMPORTANTE sobre las notas visuales: el video se arma con imágenes fijas a las que se les aplica movimiento de cámara, no con video animado. Describe escenas que funcionen bien como una imagen fija potente (un objeto, un lugar, una persona en una acción clara), no acciones que necesiten movimiento para entenderse.

Genera también 3 opciones de título, una descripción para YouTube, 3 hashtags y un texto corto para la miniatura.`;

  if (!fuente) return base;

  return `${base}

Usa la siguiente información de referencia sobre el tema (extraída de un PDF que subió el usuario) para que el guion sea preciso y esté bien fundamentado. No la copies textual ni la cites como fuente dentro del guion — resúmela y adáptala:
"""
${fuente}
"""`;
}

// buildDirectionPrompt: given the already-written script (beats with their
// narration + visual note), asks the AI to act as a director of photography
// and propose `numOptions` genuinely distinct shot options per beat — as if
// giving coverage for an editor to choose from before rolling.
function buildDirectionPrompt({ tema, tono }, beats, numOptions = 2) {
  const beatsList = beats
    .map((b, i) => `${i + 1}. [${b.tiempo || '?'}] Narración: "${b.texto}" — Nota visual: "${b.visual}"`)
    .join('\n');

  return `Eres director de fotografía trabajando junto a un director de cine en un Short de YouTube. Tema general: "${tema}". Tono: ${tono}.

Estos son los bloques del guion ya escritos, en orden:
${beatsList}

Para CADA bloque (mismo orden, ${beats.length} en total), propone ${numOptions} opciones distintas de dirección de plano — como si le dieras coverage al editor para elegir. Las opciones de un mismo bloque deben ser genuinamente distintas entre sí (no la misma cámara con otro adjetivo): varía tipo de plano, ángulo y tipo de movimiento.

Para cada opción define plano, movimientoCamara, iluminacion, y motionPrompt (en INGLÉS, una sola frase densa y concreta: sujeto + acción + movimiento de cámara + iluminación + "cinematic, photorealistic, 4k" al final — sin metáforas, lista para mandarse directo a un modelo de imagen-a-video).

Responde con exactamente ${beats.length} elementos en "beats", en el mismo orden que los bloques de arriba.`;
}

module.exports = { buildScriptPrompt, buildLongFormScriptPrompt, buildDirectionPrompt, VERSION };
