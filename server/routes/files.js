import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import express from 'express';
import multer from 'multer';
import mammoth from 'mammoth';
import { all, get, run, id, now, UPLOAD_DIR } from '../db.js';
import { requireAuth } from '../auth.js';
import { rateLimit } from '../limit.js';

const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse/lib/pdf-parse.js');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
const DOC_TYPES = ['application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'application/msword'];
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-m4a', 'audio/mp3'];

const MAX_TEXT = 120_000;

async function extractDocumentText(buffer, mime, name) {
  const lower = name.toLowerCase();
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
    const parsed = await pdfParse(buffer);
    return (parsed.text || '').trim();
  }
  if (mime === DOCX_TYPE || lower.endsWith('.docx')) {
    const parsed = await mammoth.extractRawText({ buffer });
    return (parsed.value || '').trim();
  }
  if (mime.startsWith('text/') || /\.(txt|md|markdown|csv|json)$/.test(lower)) {
    return buffer.toString('utf8').trim();
  }
  return '';
}

router.use(requireAuth);

router.post('/files', rateLimit({ key: 'upload', max: 40, windowMs: 60_000 }), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no_file', message: 'No file was received.' });
  const { buffer, mimetype, originalname, size } = req.file;
  const name = String(originalname || 'file').slice(0, 200);
  const isImage = IMAGE_TYPES.includes(mimetype) || /\.(png|jpe?g|webp|gif)$/i.test(name);
  const isAudio = AUDIO_TYPES.includes(mimetype) || /\.(webm|ogg|mp3|m4a|wav)$/i.test(name);
  const isDoc = DOC_TYPES.includes(mimetype) || mimetype === DOCX_TYPE || /\.(pdf|docx|txt|md|csv)$/i.test(name);

  if (!isImage && !isAudio && !isDoc) {
    return res.status(415).json({
      error: 'unsupported_type',
      message: 'Unsupported file type. Use an image, PDF, DOCX, TXT, MD or CSV file.',
    });
  }

  let text = '';
  if (isDoc) {
    try {
      text = (await extractDocumentText(buffer, mimetype, name)).slice(0, MAX_TEXT);
    } catch (err) {
      return res.status(422).json({
        error: 'extraction_failed',
        message: `Could not read the document text: ${String(err.message || err).slice(0, 160)}`,
      });
    }
  }

  const fileId = id();
  const ext = path.extname(name).slice(0, 12) || '';
  const storedPath = path.join(UPLOAD_DIR, `${fileId}${ext}`);
  fs.writeFileSync(storedPath, buffer);

  run('INSERT INTO files (id, user_id, name, mime, size, kind, path, extracted_text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
    fileId,
    req.user.id,
    name,
    mimetype || 'application/octet-stream',
    size,
    isImage ? 'image' : isAudio ? 'audio' : 'document',
    storedPath,
    text,
    now(),
  ]);

  res.status(201).json({
    file: {
      id: fileId,
      name,
      mime: mimetype,
      size,
      kind: isImage ? 'image' : isAudio ? 'audio' : 'document',
      chars: text.length,
      preview: text.slice(0, 400),
      url: `/api/files/${fileId}`,
    },
  });
});

router.get('/files/:id', (req, res) => {
  const file = get('SELECT * FROM files WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!file || !fs.existsSync(file.path)) return res.status(404).json({ error: 'file_not_found', message: 'File not found.' });
  res.setHeader('Content-Type', file.mime || 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.name)}"`);
  fs.createReadStream(file.path).pipe(res);
});

// ---- Library of generated and uploaded media ----
router.get('/library', (req, res) => {
  const kind = ['image', 'music', 'document'].includes(String(req.query.kind)) ? String(req.query.kind) : null;
  const rows = kind
    ? all('SELECT * FROM library WHERE user_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 200', [req.user.id, kind])
    : all('SELECT * FROM library WHERE user_id = ? ORDER BY created_at DESC LIMIT 200', [req.user.id]);
  res.json({
    items: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      prompt: r.prompt || '',
      mime: r.mime,
      meta: r.meta ? JSON.parse(r.meta) : {},
      url: `/api/library/${r.id}/file`,
      createdAt: r.created_at,
    })),
  });
});

router.get('/library/:id/file', (req, res) => {
  const item = get('SELECT * FROM library WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!item || !item.path || !fs.existsSync(item.path)) {
    return res.status(404).json({ error: 'file_not_found', message: 'Media file not found.' });
  }
  res.setHeader('Content-Type', item.mime || 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(item.title || item.id)}"`);
  fs.createReadStream(item.path).pipe(res);
});

router.delete('/library/:id', (req, res) => {
  const item = get('SELECT * FROM library WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!item) return res.status(404).json({ error: 'not_found', message: 'Item not found.' });
  if (item.path && fs.existsSync(item.path)) {
    try {
      fs.unlinkSync(item.path);
    } catch {
      /* ignore */
    }
  }
  run('DELETE FROM library WHERE id = ?', [item.id]);
  res.json({ ok: true, deletedId: item.id });
});

export default router;
