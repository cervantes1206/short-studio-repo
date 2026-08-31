require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const path = require('path');
const express = require('express');
const projectsRouter = require('./routes/projects');
const researchRouter = require('./routes/research');
const dailyRouter = require('./routes/daily');
const { listVoices } = require('./providers/tts');

const app = express();
app.use(express.json());

// In-memory cache — the ElevenLabs voice list rarely changes, no need to
// refetch on every stage-2 render.
const VOICES_CACHE_MS = 10 * 60 * 1000;
let voicesCache = { at: 0, data: null };

// GET /api/voices — account-level (not project-scoped), used by the voice picker.
app.get('/api/voices', async (req, res) => {
  if (voicesCache.data && Date.now() - voicesCache.at < VOICES_CACHE_MS) {
    return res.json(voicesCache.data);
  }
  try {
    const voices = await listVoices();
    voicesCache = { at: Date.now(), data: voices };
    res.json(voices);
  } catch (e) {
    res.status(502).json({ error: e.message || 'No se pudieron cargar las voces.' });
  }
});

app.use('/api/projects', projectsRouter);
app.use('/api/research', researchRouter);
app.use('/api/daily', dailyRouter);

// Generated images (per-beat) live under server/storage/<projectId>/ and are
// served publicly so <img> tags in the frontend can reference them directly.
app.use('/storage', express.static(path.join(__dirname, 'storage')));

// Serve the existing static frontend (index.html, manifest.json, sw.js, icons/)
// from the repo root, so the whole app runs from a single `npm start`.
app.use(express.static(path.join(__dirname, '..')));

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Shorts Studio server listening on http://localhost:${PORT}`);
});
