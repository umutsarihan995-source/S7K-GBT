import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import initSqlJs from 'sql.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const GENERATED_DIR = path.join(DATA_DIR, 'generated');
const DB_FILE = path.join(DATA_DIR, 's7kgbt.sqlite');

for (const dir of [DATA_DIR, UPLOAD_DIR, GENERATED_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const SQL = await initSqlJs({
  locateFile: (file) => path.join(ROOT, 'node_modules', 'sql.js', 'dist', file),
});

const db = fs.existsSync(DB_FILE)
  ? new SQL.Database(fs.readFileSync(DB_FILE))
  : new SQL.Database();

db.run(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'auto',
  theme TEXT NOT NULL DEFAULT 'light',
  persona TEXT,
  voice TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  project_id TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  attachments TEXT,
  model TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  extracted_text TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS library (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt TEXT,
  path TEXT,
  mime TEXT,
  meta TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  instructions TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id);
CREATE INDEX IF NOT EXISTS idx_chats_user ON chats(user_id);
`);

// ---- Lightweight migrations for existing databases ----
function ensureColumn(table, column, definition) {
  const stmt = db.prepare(`PRAGMA table_info(${table})`);
  const columns = [];
  try {
    while (stmt.step()) columns.push(stmt.getAsObject().name);
  } finally {
    stmt.free();
  }
  if (!columns.includes(column)) db.run(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
}

ensureColumn('users', 'background', 'background TEXT');
ensureColumn('chats', 'pinned', 'pinned INTEGER NOT NULL DEFAULT 0');
ensureColumn('chats', 'lock_hash', 'lock_hash TEXT');
ensureColumn('chats', 'share_id', 'share_id TEXT');

db.run(`
CREATE TABLE IF NOT EXISTS chat_unlocks (
  token_hash TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chats_share ON chats(share_id);
`);

let saveTimer = null;

function writeNow() {
  saveTimer = null;
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, Buffer.from(db.export()));
  fs.renameSync(tmp, DB_FILE);
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(writeNow, 150);
}

export function flush() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    writeNow();
  }
}

export function run(sql, params = []) {
  db.run(sql, params);
  scheduleSave();
}

export function all(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

export function get(sql, params = []) {
  const rows = all(sql, params);
  return rows.length ? rows[0] : null;
}

export const id = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

process.on('SIGTERM', () => {
  flush();
  process.exit(0);
});
process.on('SIGINT', () => {
  flush();
  process.exit(0);
});
