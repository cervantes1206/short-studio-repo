const fs = require('fs');
const express = require('express');
const db = require('../db');
const { callNvidia } = require('../providers/llm');
const { generateImage } = require('../providers/image');
const { generateSpeech, listVoices } = require('../providers/tts');
const { generateClip } = require('../providers/video');
const { assembleVideo, probeDuration } = require('../providers/assembly');
const { buildScriptPrompt } = require('../director/prompt');
const { saveImage, saveAudio, saveClip, absolutePathFromPublic } = require('../storage');

const router = express.Router();

function loadBeats(projectId) {
  return db
    .prepare('SELECT orden, tiempo, texto, visual, image_path, audio_path, audio_duration FROM beats WHERE project_id = ? ORDER BY orden ASC')
    .all(projectId)
    .map((b) => ({
      tiempo: b.tiempo,
      texto: b.texto,
      visual: b.visual,
      imagePath: b.image_path,
      audioPath: b.audio_path,
      audioDuration: b.audio_duration
    }));
}

function serializeProject(row) {
  return {
    id: row.id,
    tema: row.tema,
    tono: row.tono,
    duracion: row.duracion,
    audiencia: row.audiencia,
    stage: row.stage,
    hook: row.hook,
    beats: loadBeats(row.id),
    titulos: JSON.parse(row.titulos || '[]'),
    tituloSeleccionado: row.titulo_seleccionado,
    descripcion: row.descripcion,
    hashtags: JSON.parse(row.hashtags || '[]'),
    miniaturaTexto: row.miniatura_texto,
    checklist: JSON.parse(row.checklist || '{}'),
    iaGenerativa: !!row.ia_generativa,
    videoPath: row.video_path,
    voiceId: row.voice_id,
    videoStyle: row.video_style || 'kenburns',
    titleForList: (JSON.parse(row.titulos || '[]'))[row.titulo_seleccionado] || row.tema || 'Short sin título'
  };
}

function replaceBeats(projectId, beats) {
  db.prepare('DELETE FROM beats WHERE project_id = ?').run(projectId);
  const insert = db.prepare(
    'INSERT INTO beats (project_id, orden, tiempo, texto, visual) VALUES (?, ?, ?, ?, ?)'
  );
  (beats || []).forEach((b, i) => {
    insert.run(projectId, i, b.tiempo || '', b.texto || '', b.visual || '');
  });
}

// POST /api/projects — create a project and run the script-generation job.
router.post('/', async (req, res) => {
  const { tema, tono, duracion, audiencia } = req.body || {};
  const temaTrimmed = (tema || '').trim();
  if (!temaTrimmed) {
    return res.status(400).json({ error: 'Escribe un tema antes de generar.' });
  }

  const params = {
    tema: temaTrimmed,
    tono: tono || 'Cercano y directo',
    duracion: duracion || '30 segundos',
    audiencia: (audiencia || '').trim()
  };

  const insertProject = db.prepare(`
    INSERT INTO projects (tema, tono, duracion, audiencia, stage)
    VALUES (@tema, @tono, @duracion, @audiencia, 1)
  `);
  const info = insertProject.run(params);
  const projectId = info.lastInsertRowid;

  const insertJob = db.prepare(
    "INSERT INTO jobs (project_id, stage, status) VALUES (?, 'script', 'running')"
  );
  const jobInfo = insertJob.run(projectId);

  try {
    const prompt = buildScriptPrompt(params);
    const result = await callNvidia(prompt);

    db.prepare(`
      UPDATE projects SET
        hook = ?, titulos = ?, descripcion = ?, hashtags = ?, miniatura_texto = ?,
        stage = 2, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      result.hook || '',
      JSON.stringify(result.titulos || [temaTrimmed]),
      result.descripcion || '',
      JSON.stringify(result.hashtags || []),
      result.miniaturaTexto || '',
      projectId
    );
    replaceBeats(projectId, result.beats || []);

    db.prepare("UPDATE jobs SET status = 'done', updated_at = datetime('now') WHERE id = ?").run(
      jobInfo.lastInsertRowid
    );

    const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    res.json(serializeProject(row));
  } catch (e) {
    db.prepare(
      "UPDATE jobs SET status = 'error', error_message = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(String(e.message || e), jobInfo.lastInsertRowid);
    res.status(502).json({ error: e.message || 'No se pudo generar el borrador.' });
  }
});

// GET /api/projects — list, newest first (replaces the localStorage draft list).
router.get('/', (req, res) => {
  const rows = db
    .prepare('SELECT id, tema, titulos, titulo_seleccionado, stage FROM projects ORDER BY updated_at DESC')
    .all();
  res.json(
    rows.map((row) => ({
      id: row.id,
      title: (JSON.parse(row.titulos || '[]'))[row.titulo_seleccionado] || row.tema || 'Short sin título',
      stage: row.stage
    }))
  );
});

// GET /api/projects/:id — full project detail (replaces hydrating a draft from localStorage).
router.get('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Proyecto no encontrado' });
  res.json(serializeProject(row));
});

// PATCH /api/projects/:id — persist edits made in later stages (hook/beats text,
// selected title, checklist, stage progression) — mirrors the old saveDraft() behavior.
router.patch('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Proyecto no encontrado' });

  const body = req.body || {};
  db.prepare(`
    UPDATE projects SET
      hook = @hook, titulos = @titulos, titulo_seleccionado = @tituloSeleccionado,
      descripcion = @descripcion, hashtags = @hashtags, miniatura_texto = @miniaturaTexto,
      stage = @stage, checklist = @checklist, ia_generativa = @iaGenerativa,
      voice_id = @voiceId, video_style = @videoStyle,
      updated_at = datetime('now')
    WHERE id = @id
  `).run({
    id: row.id,
    hook: body.hook ?? row.hook,
    titulos: JSON.stringify(body.titulos ?? JSON.parse(row.titulos || '[]')),
    tituloSeleccionado: body.tituloSeleccionado ?? row.titulo_seleccionado,
    descripcion: body.descripcion ?? row.descripcion,
    hashtags: JSON.stringify(body.hashtags ?? JSON.parse(row.hashtags || '[]')),
    miniaturaTexto: body.miniaturaTexto ?? row.miniatura_texto,
    stage: body.stage ?? row.stage,
    checklist: JSON.stringify(body.checklist ?? JSON.parse(row.checklist || '{}')),
    iaGenerativa: body.iaGenerativa != null ? (body.iaGenerativa ? 1 : 0) : row.ia_generativa,
    voiceId: body.voiceId ?? row.voice_id,
    videoStyle: body.videoStyle ?? row.video_style
  });

  if (body.beats) replaceBeats(row.id, body.beats);

  const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(row.id);
  res.json(serializeProject(updated));
});

// POST /api/projects/:id/images — generate one related image per beat, using
// each beat's "visual" note (already written by the script step) as the prompt.
router.post('/:id/images', async (req, res) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Proyecto no encontrado' });

  const beats = db
    .prepare('SELECT id, orden, visual FROM beats WHERE project_id = ? ORDER BY orden ASC')
    .all(row.id);
  if (beats.length === 0) {
    return res.status(400).json({ error: 'Este proyecto todavía no tiene bloques de guion.' });
  }

  // Clears clip_path too: a cached fal.ai clip is rendered from the *old*
  // image, so it goes stale the moment that beat's image is regenerated.
  const updateImagePath = db.prepare('UPDATE beats SET image_path = ?, clip_path = NULL WHERE id = ?');
  const errors = [];

  for (const beat of beats) {
    const prompt = (beat.visual || '').trim();
    if (!prompt) continue;
    try {
      const buffer = await generateImage(prompt);
      const publicPath = saveImage(row.id, beat.orden, buffer);
      updateImagePath.run(publicPath, beat.id);
    } catch (e) {
      errors.push(`Bloque ${beat.orden + 1}: ${e.message}`);
    }
  }

  db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(row.id);
  const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(row.id);
  const project = serializeProject(updated);

  if (errors.length === beats.length) {
    return res.status(502).json({ error: errors.join(' | '), ...project });
  }
  res.json({ ...project, imageErrors: errors });
});

// POST /api/projects/:id/beats/:orden/image — regenerate a single beat's
// image, optionally overwriting its "visual" prompt first.
router.post('/:id/beats/:orden/image', async (req, res) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Proyecto no encontrado' });

  const beat = db
    .prepare('SELECT id, visual FROM beats WHERE project_id = ? AND orden = ?')
    .get(row.id, req.params.orden);
  if (!beat) return res.status(404).json({ error: 'Bloque no encontrado' });

  const visual = (req.body && req.body.visual != null ? req.body.visual : beat.visual || '').trim();
  if (!visual) {
    return res.status(400).json({ error: 'Este bloque no tiene una descripción visual para generar la imagen.' });
  }

  try {
    const buffer = await generateImage(visual);
    const publicPath = saveImage(row.id, req.params.orden, buffer);
    // clip_path is cleared too — see the /images route for why a stale cached clip can't survive an image regen.
    db.prepare('UPDATE beats SET visual = ?, image_path = ?, clip_path = NULL WHERE id = ?').run(visual, publicPath, beat.id);
    db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(row.id);

    const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(row.id);
    res.json(serializeProject(updated));
  } catch (e) {
    res.status(502).json({ error: e.message || 'No se pudo generar la imagen.' });
  }
});

// POST /api/projects/:id/voice — generate AI narration audio per beat, using
// each beat's "texto" (the narration line) as the TTS input.
router.post('/:id/voice', async (req, res) => {
  let row = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Proyecto no encontrado' });

  // The frontend sends its currently-selected voice so a first-time default
  // (never explicitly changed by the user) still gets persisted and used.
  const requestedVoiceId = req.body && req.body.voiceId;
  if (requestedVoiceId && requestedVoiceId !== row.voice_id) {
    db.prepare('UPDATE projects SET voice_id = ? WHERE id = ?').run(requestedVoiceId, row.id);
    row = db.prepare('SELECT * FROM projects WHERE id = ?').get(row.id);
  }

  const beats = db
    .prepare('SELECT id, orden, texto FROM beats WHERE project_id = ? ORDER BY orden ASC')
    .all(row.id);
  if (beats.length === 0) {
    return res.status(400).json({ error: 'Este proyecto todavía no tiene bloques de guion.' });
  }

  const updateAudio = db.prepare('UPDATE beats SET audio_path = ?, audio_duration = ? WHERE id = ?');
  const errors = [];

  for (const beat of beats) {
    const text = (beat.texto || '').trim();
    if (!text) continue;
    try {
      const buffer = await generateSpeech(text, row.voice_id);
      const publicPath = saveAudio(row.id, beat.orden, buffer);
      const duration = await probeDuration(absolutePathFromPublic(publicPath));
      updateAudio.run(publicPath, duration, beat.id);
    } catch (e) {
      errors.push(`Bloque ${beat.orden + 1}: ${e.message}`);
    }
  }

  db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(row.id);
  const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(row.id);
  const project = serializeProject(updated);

  if (errors.length === beats.length) {
    return res.status(502).json({ error: errors.join(' | '), ...project });
  }
  res.json({ ...project, voiceErrors: errors });
});

// POST /api/projects/:id/video — assemble the final short from each beat's
// image + narration audio, with burned-in captions. Requires every beat to
// already have both an image and narration audio generated.
router.post('/:id/video', async (req, res) => {
  let row = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Proyecto no encontrado' });

  const style = (req.body && req.body.style) || row.video_style || 'kenburns';
  if (style !== 'kenburns' && style !== 'ai_video') {
    return res.status(400).json({ error: `Estilo de video desconocido: ${style}` });
  }
  if (style !== row.video_style) {
    db.prepare('UPDATE projects SET video_style = ? WHERE id = ?').run(style, row.id);
    row = db.prepare('SELECT * FROM projects WHERE id = ?').get(row.id);
  }

  if (style === 'ai_video' && !process.env.FAL_KEY) {
    return res.status(400).json({
      error: 'El modo "Video generado por IA" todavía no está configurado en este servidor (falta FAL_KEY en .env). Usa "Movimiento simple" mientras tanto.'
    });
  }

  const beats = db
    .prepare('SELECT id, orden, texto, visual, image_path, audio_path, clip_path FROM beats WHERE project_id = ? ORDER BY orden ASC')
    .all(row.id);

  const missing = beats.filter((b) => !b.image_path || !b.audio_path);
  if (beats.length === 0 || missing.length > 0) {
    return res.status(400).json({
      error: 'Genera primero las imágenes y la narración de todos los bloques antes de armar el video.'
    });
  }

  if (style === 'ai_video') {
    const updateClipPath = db.prepare('UPDATE beats SET clip_path = ? WHERE id = ?');
    const clipErrors = [];
    for (const beat of beats) {
      if (beat.clip_path) continue; // cached from a previous run — fal.ai clips are paid, don't regenerate.
      try {
        const imageBuffer = fs.readFileSync(absolutePathFromPublic(beat.image_path));
        const duration = await probeDuration(absolutePathFromPublic(beat.audio_path));
        const clipBuffer = await generateClip(imageBuffer, beat.visual || beat.texto, duration);
        const publicPath = saveClip(row.id, beat.orden, clipBuffer);
        updateClipPath.run(publicPath, beat.id);
        beat.clip_path = publicPath;
      } catch (e) {
        clipErrors.push(`Bloque ${beat.orden + 1}: ${e.message}`);
      }
    }
    if (clipErrors.length > 0) {
      return res.status(502).json({
        error: 'No se pudieron generar todos los clips de video con IA: ' + clipErrors.join(' | ')
      });
    }
  }

  try {
    const videoPublicPath = await assembleVideo(
      row.id,
      beats.map((b) => ({
        orden: b.orden,
        texto: b.texto,
        imageAbsolutePath: absolutePathFromPublic(b.image_path),
        audioAbsolutePath: absolutePathFromPublic(b.audio_path),
        clipAbsolutePath: b.clip_path ? absolutePathFromPublic(b.clip_path) : null
      })),
      style
    );

    db.prepare("UPDATE projects SET video_path = ?, updated_at = datetime('now') WHERE id = ?").run(
      videoPublicPath,
      row.id
    );
    const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(row.id);
    res.json(serializeProject(updated));
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: 'No se pudo armar el video: ' + (e.stderr || e.message) });
  }
});

module.exports = router;
