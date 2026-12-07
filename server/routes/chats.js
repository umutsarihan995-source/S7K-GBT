import express from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { all, get, run, id, now } from '../db.js';
import { requireAuth } from '../auth.js';

const router = express.Router();
router.use(requireAuth);

const UNLOCK_TTL_MS = 12 * 60 * 60 * 1000;

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

const parseAttachments = (value) => {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export function messageView(row) {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    attachments: parseAttachments(row.attachments),
    model: row.model || null,
    createdAt: row.created_at,
  };
}

function chatView(row) {
  return {
    id: row.id,
    title: row.title,
    projectId: row.project_id || null,
    archived: Boolean(row.archived),
    pinned: Boolean(row.pinned),
    locked: Boolean(row.lock_hash),
    shareId: row.share_id || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    preview: row.preview || '',
    messageCount: Number(row.message_count || 0),
  };
}

/** Issues a short-lived unlock token so the owner can read a locked chat after entering the password. */
function issueUnlock(chatId, userId) {
  const token = crypto.randomBytes(24).toString('base64url');
  run('DELETE FROM chat_unlocks WHERE expires_at < ?', [now()]);
  run('INSERT INTO chat_unlocks (token_hash, chat_id, user_id, expires_at) VALUES (?, ?, ?, ?)', [
    sha256(token),
    chatId,
    userId,
    new Date(Date.now() + UNLOCK_TTL_MS).toISOString(),
  ]);
  return token;
}

function isUnlocked(req, chatId, userId) {
  const token = String(req.headers['x-chat-unlock'] || '').trim();
  if (!token) return false;
  const row = get('SELECT * FROM chat_unlocks WHERE token_hash = ? AND chat_id = ? AND user_id = ?', [
    sha256(token),
    chatId,
    userId,
  ]);
  return Boolean(row && new Date(row.expires_at).getTime() > Date.now());
}

function loadChat(req, chatId) {
  return get('SELECT * FROM chats WHERE id = ? AND user_id = ?', [chatId, req.user.id]);
}

const notFound = (res) => res.status(404).json({ error: 'chat_not_found', message: 'Sohbet bulunamadı.' });

router.get('/chats', (req, res) => {
  const archived = req.query.archived === '1' || req.query.archived === 'true' ? 1 : 0;
  const q = String(req.query.q || '').trim().slice(0, 120);
  const base = `SELECT c.*,
      (SELECT content FROM messages m WHERE m.chat_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS preview,
      (SELECT COUNT(*) FROM messages m2 WHERE m2.chat_id = c.id) AS message_count
    FROM chats c WHERE c.user_id = ? AND c.archived = ?`;
  const rows = q
    ? all(
        `${base} AND (c.title LIKE ? OR EXISTS (SELECT 1 FROM messages m3 WHERE m3.chat_id = c.id AND m3.content LIKE ?))
         ORDER BY c.pinned DESC, c.updated_at DESC LIMIT 200`,
        [req.user.id, archived, `%${q}%`, `%${q}%`],
      )
    : all(`${base} ORDER BY c.pinned DESC, c.updated_at DESC LIMIT 200`, [req.user.id, archived]);
  res.json({ chats: rows.map(chatView) });
});

router.post('/chats', (req, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 120) || 'New chat';
  const projectId = req.body?.projectId || null;
  if (projectId && !get('SELECT id FROM projects WHERE id = ? AND user_id = ?', [projectId, req.user.id])) {
    return res.status(404).json({ error: 'project_not_found', message: 'That project no longer exists.' });
  }
  const chatId = id();
  const ts = now();
  run('INSERT INTO chats (id, user_id, title, project_id, archived, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)', [
    chatId,
    req.user.id,
    title,
    projectId,
    ts,
    ts,
  ]);
  res.status(201).json({ chat: chatView(get('SELECT * FROM chats WHERE id = ?', [chatId])) });
});

router.get('/chats/:id', (req, res) => {
  const chat = loadChat(req, req.params.id);
  if (!chat) return notFound(res);
  if (chat.lock_hash && !isUnlocked(req, chat.id, req.user.id)) {
    return res.status(403).json({
      error: 'chat_locked',
      message: 'Bu sohbet kilitli. Açmak için parolanı gir.',
      chat: chatView(chat),
    });
  }
  const messages = all('SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC', [chat.id]);
  res.json({ chat: chatView(chat), messages: messages.map(messageView) });
});

router.patch('/chats/:id', (req, res) => {
  const chat = loadChat(req, req.params.id);
  if (!chat) return notFound(res);
  const fields = [];
  const params = [];
  if (typeof req.body?.title === 'string' && req.body.title.trim()) {
    fields.push('title = ?');
    params.push(req.body.title.trim().slice(0, 120));
  }
  if (req.body?.archived !== undefined) {
    fields.push('archived = ?');
    params.push(req.body.archived ? 1 : 0);
  }
  if (req.body?.projectId !== undefined) {
    fields.push('project_id = ?');
    params.push(req.body.projectId || null);
  }
  if (!fields.length) return res.status(400).json({ error: 'nothing_to_update', message: 'Nothing to update.' });
  fields.push('updated_at = ?');
  params.push(now(), chat.id);
  run(`UPDATE chats SET ${fields.join(', ')} WHERE id = ?`, params);
  res.json({ chat: chatView(get('SELECT * FROM chats WHERE id = ?', [chat.id])) });
});

router.delete('/chats/:id', (req, res) => {
  const chat = loadChat(req, req.params.id);
  if (!chat) return notFound(res);
  run('DELETE FROM messages WHERE chat_id = ?', [chat.id]);
  run('DELETE FROM chat_unlocks WHERE chat_id = ?', [chat.id]);
  run('DELETE FROM chats WHERE id = ?', [chat.id]);
  res.json({ ok: true, deletedId: chat.id });
});

// ---- Pin / unpin ----
router.post('/chats/:id/pin', (req, res) => {
  const chat = loadChat(req, req.params.id);
  if (!chat) return notFound(res);
  const pinned = req.body?.pinned === undefined ? !chat.pinned : Boolean(req.body.pinned);
  run('UPDATE chats SET pinned = ? WHERE id = ?', [pinned ? 1 : 0, chat.id]);
  res.json({ chat: chatView(get('SELECT * FROM chats WHERE id = ?', [chat.id])) });
});

// ---- Lock / unlock with a password ----
router.post('/chats/:id/lock', async (req, res) => {
  const chat = loadChat(req, req.params.id);
  if (!chat) return notFound(res);
  const password = String(req.body?.password || '');
  if (password.length < 4) {
    return res.status(400).json({ error: 'weak_password', message: 'Parola en az 4 karakter olmalı.' });
  }
  if (password.length > 128) {
    return res.status(400).json({ error: 'password_too_long', message: 'Parola çok uzun.' });
  }
  const hash = await bcrypt.hash(password, 10);
  run('UPDATE chats SET lock_hash = ?, share_id = NULL WHERE id = ?', [hash, chat.id]);
  run('DELETE FROM chat_unlocks WHERE chat_id = ?', [chat.id]);
  res.json({ chat: chatView(get('SELECT * FROM chats WHERE id = ?', [chat.id])), unlockToken: issueUnlock(chat.id, req.user.id) });
});

router.post('/chats/:id/unlock', async (req, res) => {
  const chat = loadChat(req, req.params.id);
  if (!chat) return notFound(res);
  if (!chat.lock_hash) return res.json({ chat: chatView(chat), unlockToken: null });
  const password = String(req.body?.password || '');
  const ok = password ? await bcrypt.compare(password, chat.lock_hash) : false;
  if (!ok) {
    return res.status(401).json({ error: 'wrong_password', message: 'Parola yanlış. Tekrar dene.' });
  }
  res.json({ chat: chatView(chat), unlockToken: issueUnlock(chat.id, req.user.id) });
});

router.post('/chats/:id/lock/remove', async (req, res) => {
  const chat = loadChat(req, req.params.id);
  if (!chat) return notFound(res);
  if (!chat.lock_hash) return res.json({ chat: chatView(chat) });
  const password = String(req.body?.password || '');
  const ok = password ? await bcrypt.compare(password, chat.lock_hash) : false;
  if (!ok) {
    return res.status(401).json({ error: 'wrong_password', message: 'Parola yanlış. Tekrar dene.' });
  }
  run('UPDATE chats SET lock_hash = NULL WHERE id = ?', [chat.id]);
  run('DELETE FROM chat_unlocks WHERE chat_id = ?', [chat.id]);
  res.json({ chat: chatView(get('SELECT * FROM chats WHERE id = ?', [chat.id])) });
});

// ---- Share link ----
router.post('/chats/:id/share', (req, res) => {
  const chat = loadChat(req, req.params.id);
  if (!chat) return notFound(res);
  if (chat.lock_hash) {
    return res.status(409).json({ error: 'chat_locked', message: 'Kilitli bir sohbet paylaşılamaz. Önce kilidi aç.' });
  }
  let shareId = chat.share_id;
  if (!shareId) {
    shareId = crypto.randomBytes(9).toString('base64url');
    run('UPDATE chats SET share_id = ? WHERE id = ?', [shareId, chat.id]);
  }
  const count = Number(get('SELECT COUNT(*) AS c FROM messages WHERE chat_id = ?', [chat.id]).c || 0);
  res.json({ shareId, path: `/s/${shareId}`, messages: count });
});

router.delete('/chats/:id/share', (req, res) => {
  const chat = loadChat(req, req.params.id);
  if (!chat) return notFound(res);
  run('UPDATE chats SET share_id = NULL WHERE id = ?', [chat.id]);
  res.json({ ok: true });
});

// ---- Files uploaded into this chat ----
router.get('/chats/:id/files', (req, res) => {
  const chat = loadChat(req, req.params.id);
  if (!chat) return notFound(res);
  const rows = all('SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC', [chat.id]);
  const files = [];
  for (const row of rows) {
    for (const att of parseAttachments(row.attachments)) {
      files.push({
        id: att.id || `${row.id}-${files.length}`,
        name: att.name || 'Dosya',
        kind: att.kind || 'document',
        mime: att.mime || '',
        url: att.url || '',
        messageId: row.id,
        createdAt: row.created_at,
      });
    }
  }
  res.json({ files });
});

// ---- Account chat background ----
router.patch('/preferences/background', (req, res) => {
  const raw = req.body?.background;
  const value = typeof raw === 'string' ? raw.slice(0, 2000) : '';
  run('UPDATE users SET background = ? WHERE id = ?', [value, req.user.id]);
  res.json({ background: value });
});

// ---- Projects ----
router.get('/projects', (req, res) => {
  const rows = all(
    `SELECT p.*, (SELECT COUNT(*) FROM chats c WHERE c.project_id = p.id) AS chat_count
     FROM projects p WHERE p.user_id = ? ORDER BY p.created_at DESC`,
    [req.user.id],
  );
  res.json({
    projects: rows.map((r) => ({
      id: r.id,
      name: r.name,
      instructions: r.instructions || '',
      chatCount: Number(r.chat_count || 0),
      createdAt: r.created_at,
    })),
  });
});

router.post('/projects', (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  if (!name) return res.status(400).json({ error: 'invalid_name', message: 'Please give the project a name.' });
  const projectId = id();
  run('INSERT INTO projects (id, user_id, name, instructions, created_at) VALUES (?, ?, ?, ?, ?)', [
    projectId,
    req.user.id,
    name,
    String(req.body?.instructions || '').slice(0, 4000),
    now(),
  ]);
  const row = get('SELECT * FROM projects WHERE id = ?', [projectId]);
  res.status(201).json({ project: { id: row.id, name: row.name, instructions: row.instructions, chatCount: 0, createdAt: row.created_at } });
});

router.patch('/projects/:id', (req, res) => {
  const project = get('SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project) return res.status(404).json({ error: 'project_not_found', message: 'Project not found.' });
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim().slice(0, 80) : project.name;
  const instructions =
    typeof req.body?.instructions === 'string' ? req.body.instructions.slice(0, 4000) : project.instructions;
  run('UPDATE projects SET name = ?, instructions = ? WHERE id = ?', [name, instructions, project.id]);
  res.json({ project: { id: project.id, name, instructions, createdAt: project.created_at } });
});

router.delete('/projects/:id', (req, res) => {
  const project = get('SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project) return res.status(404).json({ error: 'project_not_found', message: 'Project not found.' });
  run('UPDATE chats SET project_id = NULL WHERE project_id = ? AND user_id = ?', [project.id, req.user.id]);
  run('DELETE FROM projects WHERE id = ?', [project.id]);
  res.json({ ok: true, deletedId: project.id });
});

export default router;
