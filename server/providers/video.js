// fal.ai image-to-video provider — turns a single beat's still image into a
// short AI-generated video clip. Optional and paid (unlike image.js/tts.js's
// free tiers); only called when the user picks "Video generado por IA" and
// FAL_KEY is set (see server/routes/projects.js). Same Buffer-in/Buffer-out
// shape as generateImage, so assembly.js doesn't need to know it's async
// queue-based under the hood.
const DEFAULT_MODEL = 'fal-ai/kling-video/v3/standard/image-to-video';
const QUEUE_ROOT = 'https://queue.fal.run';
const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 8 * 60 * 1000; // Kling clips have been observed taking several minutes

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function falHeaders() {
  const apiKey = process.env.FAL_KEY;
  if (!apiKey) {
    throw new Error('Falta FAL_KEY en el entorno del servidor (.env).');
  }
  return { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' };
}

async function readJsonOrThrow(response, label) {
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`fal.ai respondió ${response.status} al ${label}: ${body}`);
  }
  return response.json();
}

// generateClip(imageBuffer, prompt, targetDurationSeconds) -> Buffer (mp4 bytes).
// targetDurationSeconds only picks the closest Kling duration tier ("5" or
// "10") — the caller trims/loops the result to the beat's exact audio
// duration afterward (see providers/assembly.js), so it doesn't need to land
// on that duration precisely here.
//
// Note: this targets fal.ai's queue API and the Kling v3 image-to-video
// request/response shape as documented at the time this was written. fal.ai's
// catalog renames/reshapes models occasionally — if you see a 4xx/5xx or a
// missing-video-url error, check the model's page at fal.ai/models for the
// current field names and update FAL_VIDEO_MODEL / this file accordingly.
async function generateClip(imageBuffer, prompt, targetDurationSeconds) {
  const model = process.env.FAL_VIDEO_MODEL || DEFAULT_MODEL;
  const imageDataUri = `data:image/png;base64,${imageBuffer.toString('base64')}`;
  const duration = targetDurationSeconds > 5 ? '10' : '5';

  const submitResponse = await fetch(`${QUEUE_ROOT}/${model}`, {
    method: 'POST',
    headers: falHeaders(),
    body: JSON.stringify({
      image_url: imageDataUri,
      prompt: prompt || '',
      duration
    })
  });
  const submitted = await readJsonOrThrow(submitResponse, 'enviar el clip');

  const requestId = submitted.request_id;
  const statusUrl = submitted.status_url || `${QUEUE_ROOT}/${model}/requests/${requestId}/status`;
  const resultUrl = submitted.response_url || `${QUEUE_ROOT}/${model}/requests/${requestId}`;

  const startedAt = Date.now();
  for (;;) {
    if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
      throw new Error('fal.ai tardó demasiado en generar el clip (timeout de 8 minutos).');
    }
    const statusResponse = await fetch(statusUrl, { headers: falHeaders() });
    const status = await readJsonOrThrow(statusResponse, 'consultar el estado del clip');
    if (status.status === 'COMPLETED') break;
    if (status.status === 'ERROR' || status.status === 'FAILED') {
      throw new Error(`fal.ai no pudo generar el clip: ${status.error || status.status}`);
    }
    await sleep(POLL_INTERVAL_MS);
  }

  const resultResponse = await fetch(resultUrl, { headers: falHeaders() });
  const result = await readJsonOrThrow(resultResponse, 'leer el resultado del clip');
  const videoUrl = result.video && result.video.url;
  if (!videoUrl) {
    throw new Error('fal.ai no devolvió una URL de video en el resultado.');
  }

  const videoResponse = await fetch(videoUrl);
  if (!videoResponse.ok) {
    throw new Error(`No se pudo descargar el clip generado (${videoResponse.status}).`);
  }
  const arrayBuffer = await videoResponse.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

module.exports = { generateClip };
