import express from 'express';
import { all, get } from '../db.js';
import { messageView } from './chats.js';

const router = express.Router();

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function loadShare(shareId) {
  const id = String(shareId || '').trim();
  if (!id) return null;
  const chat = get(
    `SELECT c.*, u.name AS owner_name FROM chats c JOIN users u ON u.id = c.user_id WHERE c.share_id = ?`,
    [id],
  );
  if (!chat) return null;
  const messages = all('SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC', [chat.id]);
  return { chat, messages };
}

/** Public JSON transcript for a share link (no account needed, no private data). */
router.get('/shared/:shareId', (req, res) => {
  const data = loadShare(req.params.shareId);
  if (!data) return res.status(404).json({ error: 'share_not_found', message: 'Bu paylaşım bağlantısı geçersiz veya kaldırılmış.' });
  res.json({
    share: {
      title: data.chat.title,
      owner: String(data.chat.owner_name || '').split(' ')[0],
      createdAt: data.chat.created_at,
      messages: data.messages.map((row) => {
        const view = messageView(row);
        return { role: view.role, content: view.content, attachments: view.attachments, createdAt: view.createdAt };
      }),
    },
  });
});

/** Server-rendered public page so a shared link opens on any phone without logging in. */
export function renderSharePage(shareId) {
  const data = loadShare(shareId);
  if (!data) return null;
  const rows = data.messages
    .map((row) => {
      const view = messageView(row);
      const who = view.role === 'user' ? 'Kullanıcı' : 'S7KGBT';
      const files = view.attachments.length
        ? `<div class="files">${view.attachments
            .map((att) => `<span class="file">${escapeHtml(att.name || att.kind)}</span>`)
            .join('')}</div>`
        : '';
      return `<article class="msg ${view.role}"><div class="who">${who}</div><div class="body">${escapeHtml(
        view.content,
      ).replace(/\n/g, '<br>')}</div>${files}</article>`;
    })
    .join('');
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0f172a">
<title>${escapeHtml(data.chat.title)} — S7KGBT</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin:0; padding:16px; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background:#f7f8fa; color:#111827; line-height:1.55; }
  header { max-width:720px; margin:0 auto 16px; }
  h1 { font-size:1.25rem; margin:0 0 4px; }
  .meta { color:#6b7280; font-size:.85rem; }
  main { max-width:720px; margin:0 auto; display:flex; flex-direction:column; gap:10px; }
  .msg { background:#fff; border:1px solid #e5e7eb; border-radius:14px; padding:12px 14px; }
  .msg.user { background:#eef2ff; border-color:#dfe3fb; }
  .who { font-size:.72rem; font-weight:700; letter-spacing:.04em; text-transform:uppercase; color:#6b7280; margin-bottom:4px; }
  .body { white-space:pre-wrap; word-break:break-word; font-size:.95rem; }
  .files { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
  .file { font-size:.75rem; background:#f3f4f6; border-radius:8px; padding:3px 8px; color:#374151; }
  footer { max-width:720px; margin:22px auto 0; color:#6b7280; font-size:.8rem; text-align:center; }
  a { color:#4f46e5; }
  @media (prefers-color-scheme: dark) {
    body { background:#0b1120; color:#e5e7eb; }
    .msg { background:#111827; border-color:#1f2937; }
    .msg.user { background:#1e1b4b; border-color:#312e81; }
    .file { background:#1f2937; color:#d1d5db; }
  }
</style></head>
<body>
  <header>
    <h1>${escapeHtml(data.chat.title)}</h1>
    <div class="meta">${escapeHtml(String(data.chat.owner_name || '').split(' ')[0])} tarafından paylaşıldı · ${data.messages.length} mesaj</div>
  </header>
  <main>${rows || '<p class="meta">Bu sohbette henüz mesaj yok.</p>'}</main>
  <footer>Bu sohbet S7KGBT üzerinde herkese açık olarak paylaşıldı. <a href="/">S7KGBT</a></footer>
</body></html>`;
}

export default router;
