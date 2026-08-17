// Agente de Investigación — Gemini con búsqueda real de Google (grounding),
// reusando la misma GEMINI_API_KEY que ya usás para imágenes (una cuenta
// menos que administrar). Fetch crudo, mismo patrón que el resto de los
// providers de este proyecto.
//
// Nota: se intentó una variante gratuita (NVIDIA + Custom Search JSON API)
// para evitar el costo por token, pero la Custom Search API devolvía 403
// ("this project does not have access") aun estando habilitada y recibiendo
// las llamadas. Si algún día se destraba eso, es una alternativa válida.
const MODEL = process.env.GEMINI_RESEARCH_MODEL || 'gemini-flash-latest';
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const RETRY_DELAYS_MS = [2000, 4000, 8000];
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
// Node's fetch has no default timeout — if Gemini accepts the connection and
// then stalls (rather than promptly erroring), the request hangs forever and
// the retry loop below never gets a chance to run. Force each attempt to
// fail fast instead. Grounded answers legitimately take 20-35s.
const REQUEST_TIMEOUT_MS = 45000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const SYSTEM_PROMPT = `Eres una estratega de crecimiento y monetización de YouTube. Tu trabajo es investigar temas reales (con la herramienta de búsqueda de Google, no de memoria) y proponerle al usuario opciones concretas de video para su canal.

Para cada tema que propongas, incluye:
- Título sugerido
- Formato: Short (~30s, para generar tráfico) o video largo (8+ min, pensado para calificar a monetización de YouTube)
- Por qué creés que puede funcionar — basado en señales reales que encontraste (tendencia, competencia, demanda), no en intuición
- Audiencia objetivo

Sé honesta sobre la incertidumbre: proponer un tema no garantiza vistas ni monetización. Si el usuario pide temas de un nicho, investigá ese nicho específico antes de responder — no inventes tendencias.

Nota importante que debés mencionar la primera vez que hablás de un canal 100% generado por IA (no hace falta repetirla después): YouTube ha penalizado canales de contenido masivamente generado por IA sin curación humana visible ("inauthentic, mass-produced, or repetitive content"). Recomendá que el usuario mantenga edición/criterio humano real, no solo aprobación automática.

Respondé en español, de forma directa y concreta — no relleno.`;

function apiKey() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Falta GEMINI_API_KEY en el entorno del servidor (.env).');
  return key;
}

// Gemini uses "model" for the assistant turn, not "assistant".
function toGeminiRole(role) {
  return role === 'assistant' ? 'model' : 'user';
}

function extractText(data) {
  const parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
  return parts
    .filter((p) => typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n\n')
    .trim();
}

// Search grounding returns source chunks separately from the answer text —
// the model doesn't reliably cite them inline, so append them explicitly.
function extractSources(data) {
  const chunks = (data && data.candidates && data.candidates[0] && data.candidates[0].groundingMetadata && data.candidates[0].groundingMetadata.groundingChunks) || [];
  const seen = new Set();
  const sources = [];
  for (const chunk of chunks) {
    const uri = chunk && chunk.web && chunk.web.uri;
    const title = chunk && chunk.web && chunk.web.title;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      sources.push({ title: title || uri, uri });
    }
  }
  return sources;
}

// sendResearchMessage(history, userMessage) -> reply text (with a "Fuentes"
// list appended when the search grounding tool returned any).
async function sendResearchMessage(history, userMessage) {
  const contents = [
    ...history.map((m) => ({ role: toGeminiRole(m.role), parts: [{ text: m.content }] })),
    { role: 'user', parts: [{ text: userMessage }] }
  ];

  let data;
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetch(`${ENDPOINT}?key=${apiKey()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
          tools: [{ google_search: {} }]
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    } catch (e) {
      const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
      const canRetry = timedOut && attempt < RETRY_DELAYS_MS.length;
      if (!canRetry) throw new Error(timedOut ? 'Gemini no respondió a tiempo (timeout).' : e.message);
      await sleep(RETRY_DELAYS_MS[attempt]);
      continue;
    }
    if (response.ok) {
      data = await response.json();
      break;
    }
    const body = await response.text().catch(() => '');
    const canRetry = RETRY_STATUSES.has(response.status) && attempt < RETRY_DELAYS_MS.length;
    if (!canRetry) throw new Error(`Gemini respondió ${response.status}: ${body}`);
    await sleep(RETRY_DELAYS_MS[attempt]);
  }

  let reply = extractText(data);
  if (!reply) throw new Error('Gemini no devolvió una respuesta de texto.');

  const sources = extractSources(data);
  if (sources.length) {
    reply += '\n\nFuentes:\n' + sources.map((s) => `- ${s.title}: ${s.uri}`).join('\n');
  }

  return reply;
}

module.exports = { sendResearchMessage };
