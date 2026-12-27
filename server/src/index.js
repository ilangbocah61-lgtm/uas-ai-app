import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { generateAIReply } from './ai.js';
import {
  addMessage,
  createSession,
  deleteSession,
  getSession,
  getSessionMessages,
  initDatabase,
  listSessions,
  updateSessionTitle,
} from './db.js';

const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    provider: process.env.AI_PROVIDER || 'gemini',
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/sessions', (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title : 'Percakapan Baru';
  const session = createSession(title);
  res.status(201).json(session);
});

app.get('/api/sessions', (_req, res) => {
  const sessions = listSessions();
  res.json(sessions);
});

app.get('/api/sessions/:id', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session tidak ditemukan' });
  }
  const messages = getSessionMessages(req.params.id);
  res.json({ session, messages });
});

app.post('/api/sessions/:id/chat', async (req, res) => {
  const sessionId = req.params.id;
  const session = getSession(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Session tidak ditemukan' });
  }

  const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!messageText) {
    return res.status(400).json({ error: 'Pesan tidak boleh kosong' });
  }

  try {
    const existingMessages = getSessionMessages(sessionId);
    const userMessage = addMessage(sessionId, 'user', messageText);

    if (existingMessages.length === 0 && session.title === 'Percakapan Baru') {
      updateSessionTitle(sessionId, messageText);
    }

    const history = [...existingMessages, userMessage];
    const replyText = await generateAIReply(history);
    const assistantMessage = addMessage(sessionId, 'assistant', replyText);

    res.json({
      session: getSession(sessionId),
      userMessage,
      assistantMessage,
    });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: err.message || 'Terjadi kesalahan pada server AI' });
  }
});

app.delete('/api/sessions/:id', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session tidak ditemukan' });
  }
  deleteSession(req.params.id);
  res.json({ deleted: true, id: req.params.id });
});

// Sajikan hasil build Website (web/dist) jika tersedia
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webDistDir = path.resolve(__dirname, '../../web/dist');

if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

initDatabase(process.env.DB_PATH || './data/chat_sessions.sqlite')
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`AI Server berjalan di http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Gagal menginisialisasi database:', err);
    process.exit(1);
  });
