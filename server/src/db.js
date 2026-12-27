import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { v4 as uuidv4 } from 'uuid';

let dbInstance = null;
let dbFilePath = './data/chat_sessions.sqlite';

/**
 * Persist the in-memory SQLite database to disk.
 */
function saveDatabase() {
  if (!dbInstance) return;
  const dir = path.dirname(dbFilePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const data = dbInstance.export();
  fs.writeFileSync(dbFilePath, Buffer.from(data));
}

/**
 * Initialize SQLite database and create tables if they do not exist.
 */
export async function initDatabase(targetPath) {
  dbFilePath = targetPath || dbFilePath;
  const SQL = await initSqlJs();

  if (fs.existsSync(dbFilePath)) {
    const fileBuffer = fs.readFileSync(dbFilePath);
    dbInstance = new SQL.Database(fileBuffer);
  } else {
    dbInstance = new SQL.Database();
  }

  dbInstance.run(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );
  `);

  saveDatabase();
  return dbInstance;
}

function queryAll(sql, params = []) {
  const stmt = dbInstance.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export function createSession(title = 'Percakapan Baru') {
  const id = uuidv4();
  const now = new Date().toISOString();
  dbInstance.run(
    'INSERT INTO sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)',
    [id, title.trim() || 'Percakapan Baru', now, now]
  );
  saveDatabase();
  return queryOne('SELECT * FROM sessions WHERE id = ?', [id]);
}

export function listSessions() {
  return queryAll(`
    SELECT s.*, COUNT(m.id) AS message_count
    FROM sessions s
    LEFT JOIN messages m ON m.session_id = s.id
    GROUP BY s.id
    ORDER BY s.updated_at DESC
  `);
}

export function getSession(sessionId) {
  return queryOne('SELECT * FROM sessions WHERE id = ?', [sessionId]);
}

export function getSessionMessages(sessionId) {
  return queryAll(
    'SELECT id, session_id, role, content, created_at FROM messages WHERE session_id = ? ORDER BY id ASC',
    [sessionId]
  );
}

export function addMessage(sessionId, role, content) {
  const now = new Date().toISOString();
  dbInstance.run(
    'INSERT INTO messages (session_id, role, content, created_at) VALUES (?, ?, ?, ?)',
    [sessionId, role, content, now]
  );
  dbInstance.run('UPDATE sessions SET updated_at = ? WHERE id = ?', [now, sessionId]);
  saveDatabase();

  return queryOne(
    'SELECT id, session_id, role, content, created_at FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT 1',
    [sessionId]
  );
}

export function updateSessionTitle(sessionId, title) {
  const cleanTitle = title.trim().slice(0, 60) || 'Percakapan Baru';
  dbInstance.run('UPDATE sessions SET title = ? WHERE id = ?', [cleanTitle, sessionId]);
  saveDatabase();
}

export function deleteSession(sessionId) {
  dbInstance.run('DELETE FROM messages WHERE session_id = ?', [sessionId]);
  dbInstance.run('DELETE FROM sessions WHERE id = ?', [sessionId]);
  saveDatabase();
}
