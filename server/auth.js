import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { get, run, id, now } from './db.js';

const COOKIE = 's7_session';
const SESSION_DAYS = 30;

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function cookieOptions(req) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
  };
}

export async function hashPassword(password) {
  return bcrypt.hash(password, 11);
}

export async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

export function createSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [
    hashToken(token),
    userId,
    now(),
    expires,
  ]);
  res.cookie(COOKIE, token, cookieOptions(req));
}

export function destroySession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]);
  res.clearCookie(COOKIE, { ...cookieOptions(req), maxAge: undefined });
}

export function currentUser(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return null;
  const session = get('SELECT * FROM sessions WHERE token_hash = ?', [hashToken(token)]);
  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    run('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]);
    return null;
  }
  const user = get('SELECT * FROM users WHERE id = ?', [session.user_id]);
  return user || null;
}

export function requireAuth(req, res, next) {
  const user = currentUser(req);
  if (!user) {
    res.status(401).json({ error: 'unauthorized', message: 'Please sign in to continue.' });
    return;
  }
  req.user = user;
  next();
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    language: row.language || 'auto',
    theme: row.theme || 'light',
    persona: row.persona || '',
    voice: row.voice || '',
    background: row.background || '',
    createdAt: row.created_at,
  };
}

export function createUser({ email, name, passwordHash, language = 'auto', theme = 'light' }) {
  const userId = id();
  run(
    'INSERT INTO users (id, email, name, password_hash, language, theme, persona, voice, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [userId, email, name, passwordHash, language, theme, '', '', now()],
  );
  return get('SELECT * FROM users WHERE id = ?', [userId]);
}
