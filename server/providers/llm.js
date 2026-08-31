// NVIDIA NIM provider (build.nvidia.com) — OpenAI-compatible chat completions.
// Free-tier API key, no credit card. Model is configurable via NVIDIA_MODEL
// since NVIDIA's catalog renames/rotates model slugs over time.

const SCRIPT_SCHEMA = {
  type: 'object',
  properties: {
    hook: { type: 'string', description: 'Frase de gancho para los primeros 2 segundos' },
    beats: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tiempo: { type: 'string' },
          texto: { type: 'string' },
          visual: { type: 'string', description: 'Nota de qué mostrar en pantalla' }
        },
        required: ['tiempo', 'texto', 'visual'],
        additionalProperties: false
      }
    },
    titulos: { type: 'array', items: { type: 'string' } },
    descripcion: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' } },
    miniaturaTexto: { type: 'string' }
  },
  required: ['hook', 'beats', 'titulos', 'descripcion', 'hashtags', 'miniaturaTexto'],
  additionalProperties: false
};

// LONG_SCRIPT_SCHEMA — same shape as SCRIPT_SCHEMA plus `seccion` on each
// beat (the chapter it belongs to). Long-form videos live or die on
// retention structure, and the chapters double as description timestamps.
const LONG_SCRIPT_SCHEMA = {
  type: 'object',
  properties: {
    hook: { type: 'string', description: 'Gancho para los primeros 30 segundos — lo que evita que el espectador se vaya' },
    beats: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          seccion: { type: 'string', description: 'Título del capítulo al que pertenece este bloque' },
          tiempo: { type: 'string' },
          texto: { type: 'string', description: 'Narración de este bloque (varias frases — un video largo necesita bloques más extensos que un Short)' },
          visual: { type: 'string', description: 'Nota de qué mostrar en pantalla' }
        },
        required: ['seccion', 'tiempo', 'texto', 'visual'],
        additionalProperties: false
      }
    },
    titulos: { type: 'array', items: { type: 'string' } },
    descripcion: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' } },
    miniaturaTexto: { type: 'string' }
  },
  required: ['hook', 'beats', 'titulos', 'descripcion', 'hashtags', 'miniaturaTexto'],
  additionalProperties: false
};

// DIRECTION_SCHEMA — one entry per beat (same order/count as the beats sent
// in the prompt), each with a few genuinely distinct shot options a director
// of photography would propose as coverage before rolling: framing, camera
// movement, lighting, and the final English motion prompt ready for Kling.
const DIRECTION_SCHEMA = {
  type: 'object',
  properties: {
    beats: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          opciones: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                plano: { type: 'string', description: 'Tipo de encuadre (ej. primer plano, plano medio, cenital)' },
                movimientoCamara: { type: 'string', description: 'Cómo se mueve la cámara durante el clip' },
                iluminacion: { type: 'string', description: 'Mood de luz de la escena' },
                motionPrompt: {
                  type: 'string',
                  description: 'Instrucción en inglés, densa y concreta, lista para un modelo de imagen-a-video'
                }
              },
              required: ['plano', 'movimientoCamara', 'iluminacion', 'motionPrompt'],
              additionalProperties: false
            }
          }
        },
        required: ['opciones'],
        additionalProperties: false
      }
    }
  },
  required: ['beats'],
  additionalProperties: false
};

const DEFAULT_MODEL = 'deepseek-ai/deepseek-v4-flash-0731';
// Enough for a Short's script. A long-form script (16-24 bloques con
// narración extensa) blows past this and the JSON comes back truncated —
// callers that need more pass their own limit (ver LONG_SCRIPT_MAX_TOKENS).
const DEFAULT_MAX_TOKENS = 2048;
const LONG_SCRIPT_MAX_TOKENS = 8192;

// NVIDIA's free-tier endpoints run on serverless GPU functions (NVCF) that cold-start —
// the first call after idle time can 404/5xx even with a valid request. Retry a couple times.
// 529 ("Service temporarily overloaded") shows up too under real load — seen twice in a
// single 6-call daily-content run — and is just as transient as the others here.
const COLD_START_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504, 529]);
const RETRY_DELAYS_MS = [800, 1500, 2500, 4000];
// Node's fetch has no default timeout — a stalled connection would hang
// forever and never reach the retry loop. Generous because a long-form
// script (8192 tokens on a slow free-tier model) legitimately takes minutes.
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('La IA no devolvió un JSON reconocible.');
  return JSON.parse(candidate.slice(start, end + 1));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestCompletion(apiKey, model, messages, schema, maxTokens) {
  const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content:
            'Respondes ÚNICAMENTE con un objeto JSON válido (sin texto adicional, sin markdown) que cumpla exactamente este schema: ' +
            JSON.stringify(schema)
        },
        ...messages
      ],
      temperature: 0.7,
      top_p: 0.9,
      max_tokens: maxTokens || DEFAULT_MAX_TOKENS,
      response_format: { type: 'json_object' },
      stream: false
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    let msg = errBody;
    try { msg = JSON.parse(errBody).error?.message || errBody; } catch (e) {}
    const error = new Error(`La API de NVIDIA respondió ${response.status}: ${msg}`);
    error.status = response.status;
    throw error;
  }

  return response.json();
}

// callNvidiaJson(messages, schema) -> parsed JSON object matching schema.
// Generic entry point — messages is the OpenAI-style [{role, content}] array
// (the schema instruction is injected as the system message automatically),
// so any feature that needs a JSON-shaped answer from the same free NVIDIA
// model (script generation, chat-driven prompt refinement, etc.) can reuse
// this instead of talking to the API directly.
async function callNvidiaJson(messages, schema, maxTokens) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    throw new Error('Falta NVIDIA_API_KEY en el entorno del servidor (.env).');
  }
  const model = process.env.NVIDIA_MODEL || DEFAULT_MODEL;

  let data;
  for (let attempt = 0; ; attempt++) {
    try {
      data = await requestCompletion(apiKey, model, messages, schema, maxTokens);
      break;
    } catch (e) {
      const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
      const canRetry = (timedOut || COLD_START_STATUSES.has(e.status)) && attempt < RETRY_DELAYS_MS.length;
      if (!canRetry) throw timedOut ? new Error('La IA no respondió a tiempo (timeout).') : e;
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }

  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error('Respuesta vacía de la IA');
  return extractJson(content);
}

async function callNvidia(prompt) {
  return callNvidiaJson([{ role: 'user', content: prompt }], SCRIPT_SCHEMA);
}

// callNvidiaLongScript(prompt) -> guion de formato largo. Necesita su propio
// techo de tokens: con el default de 2048 el JSON vuelve cortado a la mitad.
async function callNvidiaLongScript(prompt) {
  return callNvidiaJson([{ role: 'user', content: prompt }], LONG_SCRIPT_SCHEMA, LONG_SCRIPT_MAX_TOKENS);
}

module.exports = {
  callNvidia,
  callNvidiaLongScript,
  callNvidiaJson,
  SCRIPT_SCHEMA,
  LONG_SCRIPT_SCHEMA,
  DIRECTION_SCHEMA
};
