import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const GROQ_BASE = process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1';
const REPLICATE_BASE = process.env.REPLICATE_BASE_URL || 'https://api.replicate.com/v1';

export class AppError extends Error {
  constructor(status, code, message, detail) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export function config() {
  return {
    groqKey: process.env.GROQ_API_KEY || '',
    chatModel: process.env.GROQ_CHAT_MODEL || 'llama-3.3-70b-versatile',
    visionModel: process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct',
    sttModel: process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo',
    ttsModel: process.env.GROQ_TTS_MODEL || 'playai-tts',
    ttsVoice: process.env.GROQ_TTS_VOICE || 'Fritz-PlayAI',
    imageKey: process.env.IMAGE_API_KEY || '',
    imageUrl: (process.env.IMAGE_API_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    imageModel: process.env.IMAGE_MODEL || 'gpt-image-1',
    musicKey: process.env.MUSIC_API_KEY || '',
    musicModel: process.env.MUSIC_MODEL || 'meta/musicgen',
    musicMaxSeconds: MUSIC_MAX_SECONDS,
    musicSegmentSeconds: MUSIC_SEGMENT_SECONDS,
  };
}

export function providerStatus() {
  const c = config();
  return {
    groq: Boolean(c.groqKey),
    image: Boolean(c.imageKey),
    music: Boolean(c.musicKey),
    musicMaxSeconds: c.musicMaxSeconds,
    models: {
      chat: c.chatModel,
      vision: c.visionModel,
      transcription: c.sttModel,
      speech: c.ttsModel,
      image: c.imageModel,
      music: c.musicModel,
    },
  };
}

const TR_WORDS = ['ve', 'bir', 'bu', 'için', 'değil', 'nasıl', 'merhaba', 'teşekkür', 'çok', 'ben', 'sen', 'ama', 'ile', 'gibi', 'var', 'yok', 'lütfen', 'istiyorum', 'bana', 'daha', 'çünkü', 'şey', 'ne', 'mi', 'mı', 'evet', 'hayır'];
const DE_WORDS = ['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'du', 'mit', 'für', 'danke', 'hallo', 'wie', 'was', 'ein', 'eine', 'zu', 'auf', 'sich', 'auch', 'aber', 'bitte', 'mir', 'wir', 'sie', 'kann', 'haben', 'bin', 'sehr', 'guten', 'tag'];
const EN_WORDS = ['the', 'and', 'is', 'you', 'for', 'with', 'this', 'that', 'hello', 'thanks', 'what', 'how', 'are', 'not', 'have', 'can', 'please', 'would', 'about', 'they', 'from', 'your', 'will', 'there', 'was', 'been', 'need', 'want'];

export function detectLanguage(text = '') {
  const lower = String(text).toLowerCase();
  const words = lower.split(/[^\p{L}]+/u).filter(Boolean);
  let tr = 0;
  let de = 0;
  let en = 0;
  for (const w of words) {
    if (TR_WORDS.includes(w)) tr += 1;
    if (DE_WORDS.includes(w)) de += 1;
    if (EN_WORDS.includes(w)) en += 1;
  }
  for (const ch of lower) {
    if ('ğüşıöçâî'.includes(ch)) tr += 2;
    if ('äöüß'.includes(ch)) de += 2;
  }
  if (tr >= de && tr >= en && tr > 0) return 'tr';
  if (de >= tr && de >= en && de > 0) return 'de';
  if (en > 0) return 'en';
  return 'en';
}

const LANG_LABEL = { tr: 'Turkish', de: 'German', en: 'English' };

export function buildSystemPrompt({ language = 'auto', persona = '', projectInstructions = '', documents = [], hasImages = false }) {
  const parts = [];
  parts.push(
    persona && persona.trim()
      ? persona.trim()
      : 'You are S7KGBT, a friendly, precise multilingual AI assistant. You help with everyday questions, writing, coding, analysis of documents and images, and creative work.',
  );
  if (language === 'auto') {
    parts.push(
      'Language rule: detect the language of the user\'s latest message and always answer in that same language. The interface supports Turkish, German and English; other languages are also fine. Never answer in a different language than the user writes in, unless they explicitly ask you to.',
    );
  } else {
    parts.push(`Language rule: always answer in ${LANG_LABEL[language] || 'English'}, regardless of the language of the question.`);
  }
  parts.push('Style: be concise and well structured. Use Markdown (lists, bold, tables, fenced code blocks with a language tag) when it improves clarity. Ask a short clarifying question only when the request is genuinely ambiguous.');
  if (hasImages) parts.push('The user attached one or more images. Look at them carefully and describe, read or analyze exactly what is visible. Do not invent details you cannot see.');
  if (documents.length) {
    parts.push('The user attached documents. Their extracted text follows. Answer using that content, quote short relevant passages, and say clearly if the document does not contain the answer.');
    for (const doc of documents) {
      parts.push(`--- Document: ${doc.name} ---\n${doc.text}\n--- End of document: ${doc.name} ---`);
    }
  }
  if (projectInstructions) parts.push(`Project instructions from the user: ${projectInstructions}`);
  return parts.join('\n\n');
}

async function groqFetch(path, init) {
  const c = config();
  if (!c.groqKey) {
    throw new AppError(503, 'groq_not_configured', 'Groq is not connected yet. Add GROQ_API_KEY in Settings → Environment variables to enable AI chat.');
  }
  return fetch(`${GROQ_BASE}${path}`, init);
}

const MODEL_CACHE_TTL = 5 * 60_000;
let modelCache = { at: 0, ids: [] };

async function availableModelIds() {
  if (modelCache.ids.length && Date.now() - modelCache.at < MODEL_CACHE_TTL) return modelCache.ids;
  const c = config();
  if (!c.groqKey) return [];
  try {
    const res = await fetch(`${GROQ_BASE}/models`, {
      headers: { Authorization: `Bearer ${c.groqKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return modelCache.ids;
    const json = await res.json();
    const ids = Array.isArray(json?.data) ? json.data.map((m) => m?.id).filter(Boolean) : [];
    if (ids.length) modelCache = { at: Date.now(), ids };
    return ids;
  } catch {
    return modelCache.ids;
  }
}

const CHAT_PREFERENCES = [
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.1-8b-instant',
  'qwen/qwen3-32b',
  'moonshotai/kimi-k2-instruct',
  'gemma2-9b-it',
];

const VISION_PREFERENCES = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'llama-3.2-90b-vision-preview',
  'llama-3.2-11b-vision-preview',
];

/** Pick a model id this account can actually use, so a retired id never breaks chat. */
export async function resolveGroqModel(kind = 'chat') {
  const c = config();
  const configured = kind === 'vision' ? c.visionModel : c.chatModel;
  const ids = await availableModelIds();
  if (!ids.length) return configured;
  if (ids.includes(configured)) return configured;
  const prefs = kind === 'vision' ? VISION_PREFERENCES : CHAT_PREFERENCES;
  for (const candidate of prefs) {
    if (ids.includes(candidate)) return candidate;
  }
  const usable = ids.filter((id) => !/whisper|tts|guard|audio/i.test(id));
  const pattern =
    kind === 'vision' ? /vision|scout|maverick|llama-4/i : /llama|gpt-oss|qwen|mixtral|gemma|kimi/i;
  return usable.find((id) => pattern.test(id)) || usable[0] || configured;
}

export async function groqDiagnostics() {
  const c = config();
  if (!c.groqKey) return { configured: false };
  const started = Date.now();
  try {
    const res = await fetch(`${GROQ_BASE}/models`, {
      headers: { Authorization: `Bearer ${c.groqKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    return {
      configured: true,
      reachable: true,
      ok: res.ok,
      status: res.status,
      ms: Date.now() - started,
      detail: text.slice(0, 300),
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      ok: false,
      ms: Date.now() - started,
      detail: String(err?.message || err).slice(0, 300),
    };
  }
}

export async function groqChatStream({ model, messages, signal, temperature = 0.7, maxTokens = 2048 }) {
  const res = await groqFetch('/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config().groqKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      temperature,
      max_tokens: maxTokens,
    }),
    signal,
  });
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    throw new AppError(res.status === 429 ? 429 : 502, 'groq_error', groqErrorMessage(res.status, detail), detail.slice(0, 500));
  }
  return res.body;
}

function groqErrorMessage(status, detail) {
  if (status === 401) return 'The Groq API key was rejected. Check GROQ_API_KEY in Settings → Environment variables.';
  if (status === 429) return 'Groq rate limit reached. Please wait a moment and try again.';
  if (status === 404 || /model/i.test(detail)) return `Groq rejected the model. Check GROQ_CHAT_MODEL / GROQ_VISION_MODEL. (${detail.slice(0, 180)})`;
  return `Groq request failed (${status}). ${detail.slice(0, 180)}`;
}

export async function transcribeAudio({ buffer, mime, filename, language }) {
  const c = config();
  if (!c.groqKey) throw new AppError(503, 'groq_not_configured', 'Voice transcription needs GROQ_API_KEY in Settings → Environment variables.');
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mime || 'audio/webm' }), filename || 'voice.webm');
  form.append('model', c.sttModel);
  form.append('response_format', 'verbose_json');
  if (language && language !== 'auto') form.append('language', language);
  const res = await fetch(`${GROQ_BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.groqKey}` },
    body: form,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new AppError(502, 'transcription_failed', `Transcription failed (${res.status}). ${detail.slice(0, 200)}`);
  }
  const data = await res.json();
  return { text: (data.text || '').trim(), language: data.language || detectLanguage(data.text || '') };
}

/**
 * Curated PlayAI voices exposed to the UI. Groq's PlayAI TTS model speaks English;
 * for Turkish/German the client uses the device speech engine instead of faking it.
 */
export function voiceCatalog() {
  const c = config();
  return {
    available: Boolean(c.groqKey),
    provider: 'groq-playai',
    model: c.ttsModel,
    defaultVoice: c.ttsVoice,
    languages: ['en'],
    voices: [
      { id: 'Fritz-PlayAI', label: 'Fritz', tone: 'energetic', gender: 'male' },
      { id: 'Diana-PlayAI', label: 'Diana', tone: 'friendly', gender: 'female' },
      { id: 'Celeste-PlayAI', label: 'Celeste', tone: 'warm', gender: 'female' },
      { id: 'Arista-PlayAI', label: 'Arista', tone: 'clear', gender: 'female' },
      { id: 'Mitch-PlayAI', label: 'Mitch', tone: 'calm', gender: 'male' },
      { id: 'Atlas-PlayAI', label: 'Atlas', tone: 'deep', gender: 'male' },
      { id: 'Judy-PlayAI', label: 'Judy', tone: 'bright', gender: 'female' },
    ],
  };
}

export async function speak(text, voice) {
  const c = config();
  if (!c.groqKey) throw new AppError(503, 'groq_not_configured', 'Speech output needs GROQ_API_KEY in Settings → Environment variables.');
  const res = await fetch(`${GROQ_BASE}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.groqKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: c.ttsModel,
      voice: voice || c.ttsVoice,
      input: text.slice(0, 4000),
      response_format: 'wav',
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new AppError(502, 'speech_failed', `Speech generation failed (${res.status}). ${detail.slice(0, 200)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

export async function generateImage({ prompt, size = '1024x1024' }) {
  const c = config();
  if (!c.imageKey) {
    throw new AppError(503, 'image_not_configured', 'Image generation is not connected. Add IMAGE_API_KEY (an OpenAI-compatible images API key) in Settings → Environment variables.');
  }
  const res = await fetch(`${c.imageUrl}/images/generations`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.imageKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: c.imageModel, prompt, size, n: 1 }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || JSON.stringify(data).slice(0, 220);
    throw new AppError(502, 'image_failed', `Image provider error (${res.status}): ${msg}`);
  }
  const item = Array.isArray(data.data) ? data.data[0] : null;
  if (!item) throw new AppError(502, 'image_failed', 'The image provider returned no image.');
  if (item.b64_json) return { buffer: Buffer.from(item.b64_json, 'base64'), mime: 'image/png', revisedPrompt: item.revised_prompt };
  if (item.url) {
    const img = await fetch(item.url);
    if (!img.ok) throw new AppError(502, 'image_failed', 'Could not download the generated image.');
    const mime = img.headers.get('content-type') || 'image/png';
    return { buffer: Buffer.from(await img.arrayBuffer()), mime, revisedPrompt: item.revised_prompt };
  }
  throw new AppError(502, 'image_failed', 'The image provider response was not understood.');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function generateMusic({ prompt, duration = 15 }) {
  const c = config();
  if (!c.musicKey) {
    throw new AppError(503, 'music_not_configured', 'Music generation is not connected. Add MUSIC_API_KEY (a Replicate API token) in Settings → Environment variables.');
  }
  const seconds = Math.min(Math.max(Number(duration) || 15, 5), 30);
  const create = await fetch(`https://api.replicate.com/v1/models/${c.musicModel}/predictions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${c.musicKey}`,
      'Content-Type': 'application/json',
      Prefer: 'wait=60',
    },
    body: JSON.stringify({
      input: { prompt, duration: seconds, output_format: 'mp3', normalization: 'peak', model_version: 'stereo-large' },
    }),
  });
  let data = await create.json().catch(() => ({}));
  if (!create.ok) {
    const msg = data?.detail || data?.error || JSON.stringify(data).slice(0, 220);
    throw new AppError(502, 'music_failed', `Music provider error (${create.status}): ${msg}`);
  }
  const deadline = Date.now() + 90_000;
  while (data.status && ['starting', 'processing'].includes(data.status) && Date.now() < deadline) {
    await sleep(2500);
    const poll = await fetch(`https://api.replicate.com/v1/predictions/${data.id}`, {
      headers: { Authorization: `Bearer ${c.musicKey}` },
    });
    data = await poll.json().catch(() => ({}));
  }
  if (data.status !== 'succeeded') {
    throw new AppError(504, 'music_failed', `Music generation did not finish (status: ${data.status || 'unknown'}). ${String(data.error || '').slice(0, 200)}`);
  }
  const url = Array.isArray(data.output) ? data.output[0] : data.output;
  if (!url) throw new AppError(502, 'music_failed', 'The music provider returned no audio file.');
  const audio = await fetch(url);
  if (!audio.ok) throw new AppError(502, 'music_failed', 'Could not download the generated track.');
  return { buffer: Buffer.from(await audio.arrayBuffer()), mime: audio.headers.get('content-type') || 'audio/mpeg', seconds };
}
