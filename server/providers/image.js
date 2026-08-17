// Gemini 2.5 Flash Image ("Nano Banana") — image generation and editing.
// Needs your own API key (aistudio.google.com/apikey). Same generateImage(prompt)
// interface as before, plus editImage(imageBuffer, instruction) for real
// pixel-level edits on an existing image (used by the "chat con la imagen"
// flow instead of rewriting the text prompt and regenerating from scratch).
const MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const RETRY_DELAYS_MS = [2000, 4000, 8000];
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
// Node's fetch has no default timeout — if Gemini accepts the connection and
// then stalls (rather than promptly erroring), the request hangs forever and
// the retry loop below never gets a chance to run. Force each attempt to
// fail fast instead. Image generation legitimately takes 20-35s, so this is
// generous, not aggressive.
const REQUEST_TIMEOUT_MS = 60000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function apiKey() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Falta GEMINI_API_KEY en el entorno del servidor (.env).');
  return key;
}

// The REST API accepts snake_case in the request (inline_data/mime_type) but
// echoes camelCase in the response (inlineData/mimeType) — check both so this
// doesn't silently break if that changes.
function extractImage(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    const inline = part.inlineData || part.inline_data;
    if (inline?.data) return Buffer.from(inline.data, 'base64');
  }
  throw new Error('Gemini no devolvió ninguna imagen en la respuesta.');
}

function extractText(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const textPart = parts.find((p) => typeof p.text === 'string' && p.text.trim());
  return textPart ? textPart.text.trim() : '';
}

async function callGemini(parts) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetch(`${ENDPOINT}?key=${apiKey()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts }] }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    } catch (e) {
      const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
      const canRetry = timedOut && attempt < RETRY_DELAYS_MS.length;
      if (!canRetry) throw new Error(timedOut ? 'Gemini no respondió a tiempo (timeout).' : e.message);
      await sleep(RETRY_DELAYS_MS[attempt]);
      continue;
    }
    if (response.ok) return response.json();

    const body = await response.text().catch(() => '');
    const canRetry = RETRY_STATUSES.has(response.status) && attempt < RETRY_DELAYS_MS.length;
    if (!canRetry) throw new Error(`Gemini respondió ${response.status}: ${body}`);
    await sleep(RETRY_DELAYS_MS[attempt]);
  }
}

// generateImage(prompt) -> Buffer (image bytes). Text-to-image.
async function generateImage(prompt) {
  const data = await callGemini([{ text: prompt }]);
  return extractImage(data);
}

// editImage(imageBuffer, instruction) -> { buffer, reply }. Edits the given
// image in place per a natural-language instruction, and asks for a short
// confirmation reply alongside it in the same call.
async function editImage(imageBuffer, instruction) {
  const data = await callGemini([
    {
      text:
        `${instruction}\n\nDespués de editar la imagen, responde también con una frase breve ` +
        'en español confirmando qué cambiaste.'
    },
    { inline_data: { mime_type: 'image/png', data: imageBuffer.toString('base64') } }
  ]);
  return { buffer: extractImage(data), reply: extractText(data) };
}

module.exports = { generateImage, editImage };
