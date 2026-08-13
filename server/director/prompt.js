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

module.exports = { buildScriptPrompt, buildDirectionPrompt, VERSION };
