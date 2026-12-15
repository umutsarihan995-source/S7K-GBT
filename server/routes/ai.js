import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { all, get, run, id, now, GENERATED_DIR } from '../db.js';
import { requireAuth } from '../auth.js';
import { rateLimit } from '../limit.js';
import {
  AppError,
  buildSystemPrompt,
  config,
  detectLanguage,
  generateImage,
  generateMusic,
  imageDiagnostics,
  musicDiagnostics,
  groqChatStream,
  groqDiagnostics,
  maxImagesForModel,
  providerStatus,
  resolveGroqModel,
  resolveVisionModel,
  speak,
  transcribeAudio,
  ttsStatus,
} from '../ai.js';

const router = express.Router();
const audioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });

router.get('/config', (req, res) => {
  res.json({ providers: providerStatus() });
});

router.use(requireAuth);

const MAX_DOC_CHARS = 12_000;

function ensureChat(user, { chatId, title, projectId }) {
  if (chatId) {
    const chat = get('SELECT * FROM chats WHERE id = ? AND user_id = ?', [chatId, user.id]);
    if (!chat) throw new AppError(404, 'chat_not_found', 'Chat not found.');
    return chat;
  }
  const newId = id();
  const ts = now();
  run('INSERT INTO chats (id, user_id, title, project_id, archived, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)', [
    newId,
    user.id,
    title,
    projectId || null,
    ts,
    ts,
  ]);
  return get('SELECT * FROM chats WHERE id = ?', [newId]);
}

function attachmentMeta(file) {
  return {
    id: file.id,
    kind: file.kind,
    name: file.name,
    mime: file.mime,
    url: `/api/files/${file.id}`,
  };
}

function insertMessage({ chatId, userId, role, content, attachments = [], model = null }) {
  const messageId = id();
  const ts = now();
  run('INSERT INTO messages (id, chat_id, user_id, role, content, attachments, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    messageId,
    chatId,
    userId,
    role,
    content,
    JSON.stringify(attachments),
    model,
    ts,
  ]);
  run('UPDATE chats SET updated_at = ? WHERE id = ?', [ts, chatId]);
  return {
    id: messageId,
    role,
    content,
    attachments,
    model,
    createdAt: ts,
  };
}

function loadAttachments(userId, ids) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const unique = [...new Set(ids.filter((v) => typeof v === 'string'))].slice(0, 6);
  if (!unique.length) return [];
  const placeholders = unique.map(() => '?').join(',');
  return all(`SELECT * FROM files WHERE user_id = ? AND id IN (${placeholders})`, [userId, ...unique]);
}

function musicLength(seconds) {
  if (!Number.isFinite(seconds)) return null;
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return minutes > 0 ? `${minutes}:${String(rest).padStart(2, '0')}` : `${rest}s`;
}

/**
 * Describes a generated track using its measured length only. When the provider
 * produced less audio than requested the message says so instead of implying a
 * three-minute track exists.
 */
function musicSummary(gen, text) {
  const actual = musicLength(gen.seconds);
  if (!actual) {
    return `Generated a music track for the prompt: ${text}. Its exact length could not be measured, so no duration is claimed.`;
  }
  const requested = musicLength(gen.requestedSeconds);
  const base = `Generated a ${actual} music track for the prompt: ${text}`;
  if (gen.seconds + 2 < gen.requestedSeconds) {
    const how = gen.extended ? ' even after extending it' : '';
    return `${base}. You asked for ${requested}, but the provider only produced ${actual}${how}.`;
  }
  return `${base}${gen.extended ? ` (extended from ${gen.segments} clips)` : ''}.`;
}

const MAX_VISION_IMAGE_BYTES = 20 * 1024 * 1024;
const VISION_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Base64 data URL for a stored photo. JPEG, PNG and WebP are sent as-is with the
 * right MIME type. Oversized photos raise a clear error instead of being dropped,
 * because dropping the image produced a reply that ignored the photo entirely.
 */
function imageDataUrl(file) {
  const buffer = fs.readFileSync(file.path);
  if (buffer.length > MAX_VISION_IMAGE_BYTES) {
    throw new AppError(
      413,
      'image_too_large',
      `The photo "${file.name}" is ${(buffer.length / (1024 * 1024)).toFixed(1)} MB. Image analysis accepts photos up to 20 MB — please choose a smaller one.`,
    );
  }
  const mime = VISION_IMAGE_MIMES.has(file.mime) ? file.mime : (file.mime || 'image/jpeg');
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

router.post('/chat', rateLimit({ key: 'chat', max: 60, windowMs: 60_000 }), async (req, res) => {
  const user = req.user;
  const mode = ['chat', 'image', 'music'].includes(req.body?.mode) ? req.body.mode : 'chat';
  const requestedLanguage = ['auto', 'tr', 'de', 'en'].includes(req.body?.language) ? req.body.language : user.language || 'auto';
  const text = String(req.body?.message || '').trim().slice(0, 12_000);
  const files = loadAttachments(user.id, req.body?.attachments);
  const projectId = req.body?.projectId || null;

  if (!text && !files.length) {
    return res.status(400).json({ error: 'empty_message', message: 'Please write a message or attach a file.' });
  }
  if (mode !== 'chat' && !text) {
    return res.status(400).json({ error: 'empty_prompt', message: 'Please describe what you want to create.' });
  }

  const title = (text || files[0]?.name || 'New chat').slice(0, 70);
  const chat = ensureChat(user, { chatId: req.body?.chatId, title, projectId });
  const attachments = files.map(attachmentMeta);
  const userMessage = insertMessage({
    chatId: chat.id,
    userId: user.id,
    role: 'user',
    content: text,
    attachments,
    model: null,
  });

  try {
    if (mode === 'image') {
      const source = files.find((file) => String(file.mime || '').startsWith('image/'));
      const gen = await generateImage({
        prompt: text,
        image: source ? fs.readFileSync(source.path) : null,
        imageMime: source?.mime,
        steps: req.body?.steps,
      });
      const libId = id();
      const ext = gen.mime.includes('jpeg') ? '.jpg' : gen.mime.includes('webp') ? '.webp' : '.png';
      const filePath = path.join(GENERATED_DIR, `${libId}${ext}`);
      fs.writeFileSync(filePath, gen.buffer);
      run('INSERT INTO library (id, user_id, kind, title, prompt, path, mime, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
        libId,
        user.id,
        'image',
        text.slice(0, 90),
        text,
        filePath,
        gen.mime,
        JSON.stringify({
          model: gen.model,
          provider: gen.provider,
          edited: Boolean(gen.edited),
          sourceFileId: source?.id || null,
        }),
        now(),
      ]);
      const assistantMessage = insertMessage({
        chatId: chat.id,
        userId: user.id,
        role: 'assistant',
        content: gen.edited ? `Edited image with the instruction: ${text}` : `Generated image for the prompt: ${text}`,
        attachments: [{ id: libId, kind: 'image', name: text.slice(0, 60), mime: gen.mime, url: `/api/library/${libId}/file` }],
        model: gen.model,
      });
      return res.json({ chatId: chat.id, title: chat.title, userMessage, assistantMessage });
    }

    if (mode === 'music') {
      const gen = await generateMusic({ prompt: text, duration: req.body?.duration });
      const libId = id();
      const ext = gen.mime.includes('wav') ? '.wav' : gen.mime.includes('ogg') ? '.ogg' : '.mp3';
      const filePath = path.join(GENERATED_DIR, `${libId}${ext}`);
      fs.writeFileSync(filePath, gen.buffer);
      run('INSERT INTO library (id, user_id, kind, title, prompt, path, mime, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
        libId,
        user.id,
        'music',
        text.slice(0, 90),
        text,
        filePath,
        gen.mime,
        JSON.stringify({
          model: gen.model,
          provider: gen.provider,
          seconds: gen.seconds,
          requestedSeconds: gen.requestedSeconds,
          segments: gen.segments,
          extended: gen.extended,
          measured: gen.measured,
        }),
        now(),
      ]);
      const assistantMessage = insertMessage({
        chatId: chat.id,
        userId: user.id,
        role: 'assistant',
        content: musicSummary(gen, text),
        attachments: [{ id: libId, kind: 'music', name: text.slice(0, 60), mime: gen.mime, url: `/api/library/${libId}/file` }],
        model: gen.model,
      });
      return res.json({ chatId: chat.id, title: chat.title, userMessage, assistantMessage });
    }

    // ---- Regular chat with Groq ----
    const documents = files
      .filter((f) => f.kind === 'document' && f.extracted_text)
      .map((f) => ({ name: f.name, text: f.extracted_text.slice(0, MAX_DOC_CHARS) }));
    const images = files.filter((f) => f.kind === 'image');
    const project = chat.project_id ? get('SELECT * FROM projects WHERE id = ? AND user_id = ?', [chat.project_id, user.id]) : null;

    // A photo must only ever reach a vision-capable model. When this Groq account has
    // none, fail with a clear message before streaming instead of sending the image
    // to a text-only model (which answered without looking at it).
    let model;
    let visionImages = [];
    if (images.length) {
      model = await resolveVisionModel();
      if (!model) {
        throw new AppError(
          503,
          'vision_model_missing',
          'Photo analysis needs a vision-capable Groq model, but none is available for this account. Set GROQ_VISION_MODEL to a vision model such as qwen/qwen3.8-27b.',
        );
      }
      visionImages = images.slice(0, maxImagesForModel(model));
    } else {
      model = await resolveGroqModel('chat');
    }

    let systemPrompt = buildSystemPrompt({
      language: requestedLanguage,
      persona: user.persona || '',
      projectInstructions: project?.instructions || '',
      documents,
      hasImages: images.length > 0,
    });
    if (visionImages.length < images.length) {
      systemPrompt += `\nOnly ${visionImages.length} of the ${images.length} attached images were sent because the vision model accepts at most ${visionImages.length} per request. Tell the user briefly that the remaining images could not be analyzed.`;
    }

    const history = all('SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC', [chat.id]).slice(-20);
    const groqMessages = [{ role: 'system', content: systemPrompt }];

    for (const m of history) {
      if (m.id === userMessage.id && visionImages.length) {
        // The user's question travels together with the photo to the vision model.
        const parts = [{ type: 'text', text: m.content || 'Please look at the attached image and describe it in detail.' }];
        for (const image of visionImages) {
          parts.push({ type: 'image_url', image_url: { url: imageDataUrl(image) } });
        }
        groqMessages.push({ role: 'user', content: parts });
      } else if (m.content) {
        groqMessages.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
      }
    }
    const controller = new AbortController();
    let clientGone = false;
    // Watch the response, not the request: Node emits 'close' on the request as
    // soon as the body has been consumed, which would abort every reply.
    res.on('close', () => {
      if (!res.writableEnded) {
        clientGone = true;
        controller.abort();
      }
    });

    // Start the stream before calling Groq so the client gets the chat id at
    // once and any upstream failure arrives as an SSE error event.
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    const send = (payload) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };
    send({ type: 'meta', chatId: chat.id, title: chat.title, userMessage, model });

    const body = await groqChatStream({ model, messages: groqMessages, signal: controller.signal });

    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIndex;
      while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const json = JSON.parse(payload);
          const delta = json?.choices?.[0]?.delta?.content || '';
          if (delta) {
            full += delta;
            send({ type: 'delta', text: delta });
          }
        } catch {
          /* ignore keep-alive fragments */
        }
      }
    }

    if (clientGone) {
      if (full.trim()) {
        insertMessage({ chatId: chat.id, userId: user.id, role: 'assistant', content: full, model });
      }
      return;
    }

    const assistantMessage = insertMessage({
      chatId: chat.id,
      userId: user.id,
      role: 'assistant',
      content: full || '(no response)',
      model,
    });
    send({ type: 'done', message: assistantMessage, title: chat.title });
    res.end();
  } catch (err) {
    if (res.headersSent) {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: err.code || 'chat_failed', message: err.message || 'The response failed.' })}\n\n`);
        res.end();
      }
      return;
    }
    const status = err instanceof AppError ? err.status : 500;
    res.status(status).json({
      error: err.code || 'chat_failed',
      message: err.message || 'Something went wrong while generating the answer.',
      chatId: chat.id,
      userMessage,
    });
  }
});

router.get('/diagnostics', async (req, res) => {
  res.json({
    groq: {
      ...(await groqDiagnostics()),
      resolvedChatModel: await resolveGroqModel('chat'),
      resolvedVisionModel: await resolveVisionModel(),
    },
    tts: ttsStatus(),
    music: await musicDiagnostics({ probe: req.query?.probe === '1' }),
    image: await imageDiagnostics({ probe: req.query?.probe === '1' || req.query?.probe === 'image' }),
    providers: providerStatus(),
  });
});

router.post('/voice/transcribe', rateLimit({ key: 'stt', max: 40, windowMs: 60_000 }), audioUpload.single('audio'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no_audio', message: 'No audio was received.' });
  const language = ['tr', 'de', 'en'].includes(String(req.body?.language)) ? String(req.body.language) : undefined;
  const result = await transcribeAudio({
    buffer: req.file.buffer,
    mime: req.file.mimetype,
    filename: req.file.originalname || 'voice.webm',
    language,
  });
  if (!result.text) return res.status(422).json({ error: 'empty_transcript', message: 'No speech was detected in that recording.' });
  res.json({ text: result.text, language: result.language || detectLanguage(result.text) });
});

router.post('/voice/tts', rateLimit({ key: 'tts', max: 60, windowMs: 60_000 }), async (req, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 12_000);
  if (!text) return res.status(400).json({ error: 'empty_text', message: 'There is nothing to read aloud.' });
  const language = ['tr', 'de', 'en'].includes(String(req.body?.language)) ? String(req.body.language) : 'en';
  const out = await speak(text, String(req.body?.voice || ''), language);
  res.setHeader('Content-Type', out.mime);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-TTS-Provider', out.provider);
  res.setHeader('X-TTS-Model', out.model || '');
  res.setHeader('X-TTS-Voice', out.voice || '');
  res.setHeader('Content-Length', String(out.buffer.length));
  res.send(out.buffer);
});

export default router;
