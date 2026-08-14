// Chat con el agente de investigación de temas — un único hilo global (la
// app es de un solo usuario/local, y la investigación pasa antes de que
// exista un proyecto, así que no está atada a uno).
const express = require('express');
const db = require('../db');
const { sendResearchMessage } = require('../providers/research');

const router = express.Router();

function loadMessages() {
  return db
    .prepare('SELECT role, content FROM research_messages ORDER BY id ASC')
    .all();
}

// GET /api/research/messages — full thread history.
router.get('/messages', (req, res) => {
  res.json(loadMessages());
});

// POST /api/research/messages — send a message, get the agent's reply.
router.post('/messages', async (req, res) => {
  const userMessage = ((req.body && req.body.message) || '').trim();
  if (!userMessage) {
    return res.status(400).json({ error: 'Escribe un mensaje.' });
  }

  const history = loadMessages();
  const insert = db.prepare('INSERT INTO research_messages (role, content) VALUES (?, ?)');

  try {
    const reply = await sendResearchMessage(history, userMessage);
    insert.run('user', userMessage);
    insert.run('assistant', reply);
    res.json({ messages: loadMessages() });
  } catch (e) {
    res.status(502).json({ error: e.message || 'No se pudo consultar al agente de investigación.' });
  }
});

// POST /api/research/reset — clear the thread and start fresh.
router.post('/reset', (req, res) => {
  db.prepare('DELETE FROM research_messages').run();
  res.json({ messages: [] });
});

module.exports = router;
