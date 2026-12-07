import express from 'express';
import { get, run, id, now } from '../db.js';
import {
  createSession,
  createUser,
  destroySession,
  hashPassword,
  publicUser,
  requireAuth,
  verifyPassword,
} from '../auth.js';
import { rateLimit } from '../limit.js';

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validateLanguage(value) {
  return ['auto', 'tr', 'de', 'en'].includes(value) ? value : 'auto';
}
function validateTheme(value) {
  return value === 'dark' ? 'dark' : 'light';
}

router.post('/register', rateLimit({ key: 'register', max: 12, windowMs: 10 * 60_000 }), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const name = String(req.body?.name || '').trim();
  const password = String(req.body?.password || '');
  const language = validateLanguage(req.body?.language);
  const theme = validateTheme(req.body?.theme);

  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'invalid_email', message: 'Please enter a valid email address.' });
  if (name.length < 2) return res.status(400).json({ error: 'invalid_name', message: 'Please enter your name (at least 2 characters).' });
  if (password.length < 8) return res.status(400).json({ error: 'weak_password', message: 'The password must be at least 8 characters long.' });
  if (get('SELECT id FROM users WHERE email = ?', [email])) {
    return res.status(409).json({ error: 'email_taken', message: 'An account with this email already exists. Try signing in.' });
  }

  const user = createUser({ email, name, passwordHash: await hashPassword(password), language, theme });
  createSession(req, res, user.id);
  res.status(201).json({ user: publicUser(user) });
});

router.post('/login', rateLimit({ key: 'login', max: 20, windowMs: 10 * 60_000 }), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const user = get('SELECT * FROM users WHERE email = ?', [email]);
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return res.status(401).json({ error: 'bad_credentials', message: 'Email or password is incorrect.' });
  }
  createSession(req, res, user.id);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

router.patch('/me', requireAuth, (req, res) => {
  const fields = [];
  const params = [];
  if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
    fields.push('name = ?');
    params.push(req.body.name.trim().slice(0, 80));
  }
  if (req.body?.language !== undefined) {
    fields.push('language = ?');
    params.push(validateLanguage(req.body.language));
  }
  if (req.body?.theme !== undefined) {
    fields.push('theme = ?');
    params.push(validateTheme(req.body.theme));
  }
  if (typeof req.body?.persona === 'string') {
    fields.push('persona = ?');
    params.push(req.body.persona.slice(0, 4000));
  }
  if (typeof req.body?.voice === 'string') {
    fields.push('voice = ?');
    params.push(req.body.voice.slice(0, 60));
  }
  if (!fields.length) return res.status(400).json({ error: 'nothing_to_update', message: 'No valid fields were provided.' });
  params.push(req.user.id);
  run(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, params);
  res.json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', [req.user.id])) });
});

router.post('/password', requireAuth, rateLimit({ key: 'password', max: 10, windowMs: 10 * 60_000 }), async (req, res) => {
  const current = String(req.body?.current || '');
  const next = String(req.body?.next || '');
  if (!(await verifyPassword(current, req.user.password_hash))) {
    return res.status(401).json({ error: 'bad_credentials', message: 'Your current password is incorrect.' });
  }
  if (next.length < 8) return res.status(400).json({ error: 'weak_password', message: 'The new password must be at least 8 characters long.' });
  run('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(next), req.user.id]);
  run('DELETE FROM sessions WHERE user_id = ?', [req.user.id]);
  createSession(req, res, req.user.id);
  res.json({ ok: true });
});

router.delete('/me', requireAuth, (req, res) => {
  const userId = req.user.id;
  run('DELETE FROM messages WHERE user_id = ?', [userId]);
  run('DELETE FROM chats WHERE user_id = ?', [userId]);
  run('DELETE FROM files WHERE user_id = ?', [userId]);
  run('DELETE FROM library WHERE user_id = ?', [userId]);
  run('DELETE FROM projects WHERE user_id = ?', [userId]);
  run('DELETE FROM sessions WHERE user_id = ?', [userId]);
  run('DELETE FROM users WHERE id = ?', [userId]);
  destroySession(req, res);
  res.json({ ok: true, deletedAt: now(), id: id() });
});

export default router;
