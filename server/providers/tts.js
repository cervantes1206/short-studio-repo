// ElevenLabs text-to-speech provider — needs your own API key (elevenlabs.io),
// has a limited free tier. Same swappable-interface pattern as llm.js/image.js.
// https://elevenlabs.io/docs/api-reference/text-to-speech/convert

// Premade ElevenLabs voice confirmed working from the account's own quickstart snippet.
const DEFAULT_VOICE_ID = 'JBFqnCBsd6RMkjVDRZzb';
const DEFAULT_MODEL_ID = 'eleven_multilingual_v2';

// generateSpeech(text, voiceId?) -> Buffer (mp3 bytes). Duration is measured
// later via ffprobe (server/providers/assembly.js), not derived here.
// voiceId overrides the .env default when provided (per-project voice choice).
async function generateSpeech(text, voiceId) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error('Falta ELEVENLABS_API_KEY en el entorno del servidor (.env).');
  }
  const resolvedVoiceId = voiceId || process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE_ID;

  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${resolvedVoiceId}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'xi-api-key': apiKey
    },
    body: JSON.stringify({
      text,
      model_id: DEFAULT_MODEL_ID,
      voice_settings: { stability: 0.5, similarity_boost: 0.75 }
    })
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    let msg = errBody;
    try { msg = JSON.parse(errBody).detail?.message || JSON.parse(errBody).detail || errBody; } catch (e) {}
    throw new Error(`La API de ElevenLabs respondió ${response.status}: ${msg}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

// listVoices() -> [{voiceId, name, previewUrl, category}]. Lets the user pick
// a narrator voice from their own ElevenLabs account instead of the .env default.
async function listVoices() {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error('Falta ELEVENLABS_API_KEY en el entorno del servidor (.env).');
  }
  const response = await fetch('https://api.elevenlabs.io/v2/voices?page_size=100', {
    headers: { 'xi-api-key': apiKey }
  });
  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`La API de ElevenLabs respondió ${response.status} al listar voces: ${errBody}`);
  }
  const data = await response.json();
  return (data.voices || []).map((v) => ({
    voiceId: v.voice_id,
    name: v.name,
    previewUrl: v.preview_url,
    category: v.category
  }));
}

module.exports = { generateSpeech, listVoices };
