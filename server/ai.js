import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const GROQ_BASE = process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1';
const REPLICATE_BASE = process.env.REPLICATE_BASE_URL || 'https://api.replicate.com/v1';
const GEMINI_BASE = process.env.GEMINI_API_URL || 'https://generativelanguage.googleapis.com/v1beta';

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
    visionModel: process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b',
    sttModel: process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo',
    ttsModel: process.env.GROQ_TTS_MODEL || 'canopylabs/orpheus-v1-english',
    ttsVoice: process.env.GROQ_TTS_VOICE || 'troy',
    imageKey: process.env.IMAGE_API_KEY || '',
    imageAccountId: (process.env.IMAGE_ACCOUNT_ID || '').trim(),
    imageUrl: (process.env.IMAGE_API_URL || 'https://api.cloudflare.com/client/v4').replace(/\/+$/, ''),
    imageModel: process.env.IMAGE_MODEL || '@cf/black-forest-labs/flux-1-schnell',
    imageEditModel: process.env.IMAGE_EDIT_MODEL || '@cf/black-forest-labs/flux-2-klein-4b',
    geminiKey: process.env.GEMINI_API_KEY || '',
    geminiTtsModel: process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts',
    geminiVoice: process.env.GEMINI_TTS_VOICE || 'Kore',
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
    geminiTts: Boolean(c.geminiKey),
    tts: Boolean(c.geminiKey || c.groqKey),
    image: Boolean(c.imageKey),
    imageEdit: Boolean(c.imageKey),
    music: Boolean(c.musicKey),
    musicMaxSeconds: c.musicMaxSeconds,
    models: {
      chat: c.chatModel,
      vision: c.visionModel,
      transcription: c.sttModel,
      speech: c.ttsModel,
      image: c.imageModel,
      imageEdit: c.imageEditModel,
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
let modelCache = { at: 0, models: [] };

/** Models this Groq account can actually use, with the input modalities Groq reports. */
async function availableModels() {
  if (modelCache.models.length && Date.now() - modelCache.at < MODEL_CACHE_TTL) return modelCache.models;
  const c = config();
  if (!c.groqKey) return [];
  try {
    const res = await fetch(`${GROQ_BASE}/models`, {
      headers: { Authorization: `Bearer ${c.groqKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return modelCache.models;
    const json = await res.json();
    const models = Array.isArray(json?.data)
      ? json.data
          .filter((m) => m?.id)
          .map((m) => ({
            id: m.id,
            inputs: Array.isArray(m.input_modalities)
              ? m.input_modalities.map((v) => String(v).toLowerCase())
              : Array.isArray(m.modalities)
                ? m.modalities.map((v) => String(v).toLowerCase())
                : [],
          }))
      : [];
    if (models.length) modelCache = { at: Date.now(), models };
    return models;
  } catch {
    return modelCache.models;
  }
}

async function availableModelIds() {
  return (await availableModels()).map((m) => m.id);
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
  'qwen/qwen3.8-27b',
  'meta-models/muse-spark-open',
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

const VISION_CAPABLE = /vision|scout|maverick|llama-4|llava|pixtral|qwen.*vl|qwen3\.8|qwen.*27b|internvl|muse-spark|gemma3|gpt-4o|gpt-4\.1|o4|gemini/i;

/** True when the model accepts image input either by Groq's reported modalities or known ids. */
export function supportsVision(modelId, inputs) {
  if (Array.isArray(inputs) && inputs.length) {
    return inputs.some((v) => /image|vision/i.test(String(v)));
  }
  return VISION_CAPABLE.test(String(modelId || ''));
}

/** How many photos one request may carry for this model (Groq's published limits). */
export function maxImagesForModel(modelId) {
  if (/qwen3\.8/i.test(String(modelId || ''))) return 3;
  if (/muse-spark/i.test(String(modelId || ''))) return 5;
  return 5;
}

/**
 * Pick a vision-capable model this account can actually use. Returns null when the
 * account has none, so callers can report a clear error instead of sending a photo
 * to a text-only model (which silently produces no useful answer).
 */
export async function resolveVisionModel() {
  const c = config();
  const models = await availableModels();
  const ids = models.map((m) => m.id);
  const metaVision = models.filter((m) => supportsVision(m.id, m.inputs)).map((m) => m.id);
  const accepts = (id) => supportsVision(id) || metaVision.includes(id);
  const ordered = [c.visionModel, ...VISION_PREFERENCES, ...metaVision, ...ids.filter((id) => supportsVision(id))];
  const seen = new Set();
  for (const candidate of ordered) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    if (!accepts(candidate)) continue;
    if (!ids.length || ids.includes(candidate)) return candidate;
  }
  return null;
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
  const body = {
    model,
    messages,
    stream: true,
    temperature,
    max_tokens: maxTokens,
  };
  // Qwen 3.8 defaults to a thinking mode; keep direct answers in instruct mode and
  // hide reasoning tokens so only the visible answer reaches the chat stream.
  if (/qwen3\.8/i.test(String(model || ''))) {
    body.reasoning_effort = 'none';
    body.reasoning_format = 'hidden';
  }
  const res = await groqFetch('/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config().groqKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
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
 * Real prebuilt Gemini TTS voices (multilingual: Turkish, German, English).
 */
const GEMINI_VOICES = [
  { voice: 'Kore', label: 'Kore', tone: 'calm', gender: 'female' },
  { voice: 'Aoede', label: 'Aoede', tone: 'warm', gender: 'female' },
  { voice: 'Leda', label: 'Leda', tone: 'soft', gender: 'female' },
  { voice: 'Zephyr', label: 'Zephyr', tone: 'energetic', gender: 'female' },
  { voice: 'Callirrhoe', label: 'Callirrhoe', tone: 'professional', gender: 'female' },
  { voice: 'Charon', label: 'Charon', tone: 'deep', gender: 'male' },
  { voice: 'Orus', label: 'Orus', tone: 'professional', gender: 'male' },
  { voice: 'Puck', label: 'Puck', tone: 'energetic', gender: 'male' },
  { voice: 'Fenrir', label: 'Fenrir', tone: 'energetic', gender: 'male' },
  { voice: 'Schedar', label: 'Schedar', tone: 'calm', gender: 'male' },
  { voice: 'Enceladus', label: 'Enceladus', tone: 'soft', gender: 'male' },
  { voice: 'Iapetus', label: 'Iapetus', tone: 'deep', gender: 'male' },
];

/**
 * Groq Orpheus voices (canopylabs/orpheus-v1-english) — English only. PlayAI was
 * decommissioned by Groq, so these are the currently served real TTS voices.
 */
const GROQ_VOICES = [
  { id: 'autumn', label: 'Autumn', tone: 'warm', gender: 'female' },
  { id: 'diana', label: 'Diana', tone: 'friendly', gender: 'female' },
  { id: 'hannah', label: 'Hannah', tone: 'calm', gender: 'female' },
  { id: 'austin', label: 'Austin', tone: 'energetic', gender: 'male' },
  { id: 'daniel', label: 'Daniel', tone: 'professional', gender: 'male' },
  { id: 'troy', label: 'Troy', tone: 'deep', gender: 'male' },
];
const GROQ_VOICE_IDS = new Set(GROQ_VOICES.map((v) => v.id));
const GROQ_TTS_MAX_CHARS = 190; // Orpheus accepts at most 200 characters per request.

/**
 * Voices the signed-in user can actually play. Only providers whose key is present
 * are listed, so no option is ever shown that would fail when selected.
 */
export function voiceCatalog() {
  const c = config();
  const gemini = Boolean(c.geminiKey);
  const groq = Boolean(c.groqKey);
  const voices = [];
  if (gemini) {
    for (const v of GEMINI_VOICES) {
      voices.push({
        id: `gemini:${v.voice}`,
        label: v.label,
        tone: v.tone,
        gender: v.gender,
        provider: 'gemini',
        languages: ['tr', 'en', 'de'],
      });
    }
  }
  if (groq) {
    for (const v of GROQ_VOICES) {
      voices.push({ ...v, provider: 'groq', languages: ['en'] });
    }
  }
  return {
    available: voices.length > 0,
    providers: { gemini, groq, device: true },
    provider: gemini ? 'google-gemini-tts' : groq ? 'groq-orpheus' : 'none',
    model: gemini ? c.geminiTtsModel : groq ? c.ttsModel : null,
    defaultVoice: gemini ? `gemini:${c.geminiVoice}` : groq ? c.ttsVoice : '',
    languages: gemini ? ['tr', 'en', 'de'] : groq ? ['en'] : [],
    voices,
    hint: gemini
      ? null
      : 'Natural Turkish, German and English voices need GEMINI_API_KEY from Google AI Studio (https://aistudio.google.com/apikey). Add it in Settings → Environment variables.',
  };
}

/** Short human-readable TTS state for the diagnostics endpoint. */
export function ttsStatus() {
  const c = config();
  return {
    gemini: Boolean(c.geminiKey),
    groq: Boolean(c.groqKey),
    geminiModel: c.geminiTtsModel,
    groqModel: c.ttsModel,
    multilingual: Boolean(c.geminiKey),
  };
}

function pcmToWav(pcm, sampleRate, channels = 1, bitsPerSample = 16) {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE((channels * bitsPerSample) / 8, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Split long replies on sentence boundaries so no part is ever cut off mid-sentence. */
function splitForTts(text, maxLen = 1400) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];
  const sentences = clean.match(/[^.!?\u2026]+[.!?\u2026]+\s*|[^.!?\u2026]+$/g) || [clean];
  const chunks = [];
  let current = '';
  for (const sentence of sentences) {
    if ((current + sentence).length > maxLen && current) {
      chunks.push(current.trim());
      current = sentence;
      if (sentence.length > maxLen) {
        for (let i = 0; i < sentence.length; i += maxLen) {
          chunks.push(sentence.slice(i, i + maxLen).trim());
        }
        current = '';
      }
    } else {
      current += sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.filter(Boolean);
}

async function geminiSpeechChunk(text, voiceName) {
  const c = config();
  const url = `${GEMINI_BASE}/models/${encodeURIComponent(c.geminiTtsModel)}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.geminiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
      },
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new AppError(
        503,
        'tts_auth_failed',
        `Gemini TTS rejected the request (${res.status}). Check GEMINI_API_KEY and GEMINI_TTS_MODEL. ${detail.slice(0, 180)}`,
      );
    }
    if (res.status === 429) throw new AppError(429, 'tts_rate_limited', 'Gemini TTS rate limit reached. Please wait a moment and try again.');
    throw new AppError(503, 'tts_failed', `Gemini TTS failed (${res.status}). ${detail.slice(0, 180)}`);
  }
  const data = await res.json().catch(() => null);
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((part) => part?.inlineData?.data);
  if (!audioPart) throw new AppError(503, 'tts_empty', 'Gemini TTS returned no audio for that text.');
  const mime = String(audioPart.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000');
  const rate = Number((/rate=(\d+)/.exec(mime) || [])[1] || 24000);
  return { pcm: Buffer.from(audioPart.inlineData.data, 'base64'), rate };
}

export async function geminiSpeak(text, voiceName) {
  const voice = voiceName || config().geminiVoice;
  const chunks = splitForTts(text);
  if (!chunks.length) throw new AppError(400, 'empty_speech', 'There is no text to read aloud.');
  const buffers = [];
  let rate = 24000;
  for (const chunk of chunks) {
    const out = await geminiSpeechChunk(chunk, voice);
    rate = out.rate || rate;
    buffers.push(out.pcm);
  }
  return {
    buffer: pcmToWav(Buffer.concat(buffers), rate),
    mime: 'audio/wav',
    provider: 'gemini',
    model: config().geminiTtsModel,
    voice,
    chunks: chunks.length,
  };
}

/** Read the fmt/data chunks of a WAV buffer so several Orpheus parts can be joined. */
function parseWav(buffer) {
  if (!buffer || buffer.length < 44 || buffer.slice(0, 4).toString('ascii') !== 'RIFF') return null;
  let offset = 12;
  let format = null;
  let data = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.slice(offset, offset + 4).toString('ascii');
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'fmt ' && start + 16 <= buffer.length) {
      format = {
        channels: buffer.readUInt16LE(start + 2),
        rate: buffer.readUInt32LE(start + 4),
        bits: buffer.readUInt16LE(start + 14),
      };
    } else if (id === 'data') {
      data = buffer.slice(start, Math.min(start + size, buffer.length));
      break;
    }
    offset = start + size + (size % 2);
  }
  if (!format || !data) return null;
  return { ...format, pcm: data };
}

async function groqSpeechChunk(text, voice, model) {
  const c = config();
  const res = await fetch(`${GROQ_BASE}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.groqKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, voice, input: text, response_format: 'wav' }),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 240);
    if (res.status === 401 || res.status === 403) {
      throw new AppError(503, 'tts_auth_failed', `Groq TTS rejected the request (${res.status}). Check GROQ_API_KEY. ${detail}`);
    }
    if (res.status === 429) {
      throw new AppError(429, 'tts_rate_limited', 'Groq TTS rate limit reached. Please wait a moment and try again.');
    }
    throw new AppError(503, 'tts_failed', `Groq TTS failed (${res.status}). ${detail}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) throw new AppError(503, 'tts_empty', 'Groq TTS returned no audio for that text.');
  return buffer;
}

/**
 * Groq Orpheus TTS: limited to 200 chars per call, so long replies are split and
 * the resulting WAV parts are merged into one continuous audio file.
 */
async function groqSpeak(text, voice) {
  const c = config();
  const model = c.ttsModel;
  const voiceId = GROQ_VOICE_IDS.has(voice) ? voice : GROQ_VOICE_IDS.has(c.ttsVoice) ? c.ttsVoice : 'troy';
  const chunks = splitForTts(text, GROQ_TTS_MAX_CHARS);
  if (!chunks.length) throw new AppError(400, 'empty_speech', 'There is no text to read aloud.');
  const parts = [];
  for (const chunk of chunks) {
    parts.push(parseWav(await groqSpeechChunk(chunk, voiceId, model)));
  }
  const valid = parts.filter(Boolean);
  if (!valid.length) throw new AppError(503, 'tts_empty', 'Groq TTS returned no playable audio for that text.');
  const first = valid[0];
  const sameFormat = valid.every(
    (p) => p.rate === first.rate && p.channels === first.channels && p.bits === first.bits,
  );
  const buffer = sameFormat
    ? pcmToWav(Buffer.concat(valid.map((p) => p.pcm)), first.rate, first.channels, first.bits)
    : pcmToWav(valid[0].pcm, first.rate, first.channels, first.bits);
  return {
    buffer,
    mime: 'audio/wav',
    provider: 'groq',
    model,
    voice: voiceId,
    chunks: chunks.length,
  };
}

/**
 * Generate speech with a real provider. Gemini TTS is used when configured (the only
 * option that speaks Turkish, German and English naturally); Groq PlayAI stays as an
 * English fallback. Returns { buffer, mime, provider, model, voice, chunks }.
 */
export async function speak(text, voice = '', lang = 'en') {
  const c = config();
  const input = String(text || '').trim();
  if (!input) throw new AppError(400, 'empty_speech', 'There is no text to read aloud.');
  const requested = String(voice || '');
  const wantsGemini = requested.startsWith('gemini:');
  const wantsGroq = GROQ_VOICE_IDS.has(requested);

  if (c.geminiKey && !wantsGroq) {
    const voiceName = wantsGemini ? requested.slice('gemini:'.length) : c.geminiVoice;
    return geminiSpeak(input, voiceName);
  }

  if (c.groqKey) {
    return groqSpeak(input, requested);
  }

  throw new AppError(
    503,
    'tts_not_configured',
    'Natural speech is not connected. Add GEMINI_API_KEY (Google AI Studio, https://aistudio.google.com/apikey) in Settings → Environment variables to enable Turkish, German and English voices.',
  );
}

const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4';
const CF_MODEL_DEFAULT = '@cf/black-forest-labs/flux-1-schnell';
const CF_EDIT_MODEL_DEFAULT = '@cf/black-forest-labs/flux-2-klein-4b';

let cachedAccountId = '';
let cachedEditField = '';

function sniffImageMime(buffer) {
  if (!buffer || buffer.length < 12) return 'image/png';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buffer.slice(0, 3).toString('ascii') === 'GIF') return 'image/gif';
  return 'image/png';
}

function cloudflareError(status, detail) {
  const msg = String(detail || '').slice(0, 240);
  if (status === 401 || status === 403) {
    return new AppError(503, 'image_auth_failed', `Cloudflare Workers AI rejected the token (${status}): ${msg} Create an API token with the "Workers AI" permission at https://dash.cloudflare.com/profile/api-tokens and save it as IMAGE_API_KEY.`);
  }
  if (status === 404) {
    return new AppError(503, 'image_model_missing', `Cloudflare Workers AI could not find that model or account (404): ${msg} Check IMAGE_MODEL and the Cloudflare account ID.`);
  }
  if (status === 429) {
    return new AppError(503, 'image_rate_limited', `Cloudflare Workers AI rate limit reached (429): ${msg}`);
  }
  if (status === 400 || status === 422) {
    return new AppError(503, 'image_bad_request', `Cloudflare Workers AI rejected the request (${status}): ${msg}`);
  }
  return new AppError(503, 'image_failed', `Cloudflare Workers AI error (${status}): ${msg}`);
}

/** The REST endpoint needs the Cloudflare account ID: /accounts/{id}/ai/run/{model}. */
async function resolveImageAccountId(c) {
  if (cachedAccountId) return cachedAccountId;
  if (c.imageAccountId) {
    cachedAccountId = c.imageAccountId;
    return cachedAccountId;
  }
  const fromUrl = /accounts\/([A-Za-z0-9]{32})/.exec(c.imageUrl);
  if (fromUrl) {
    cachedAccountId = fromUrl[1];
    return cachedAccountId;
  }
  const res = await fetch(`${c.imageUrl}/accounts?per_page=50`, {
    headers: { Authorization: `Bearer ${c.imageKey}` },
  });
  const data = await res.json().catch(() => null);
  const list = Array.isArray(data?.result) ? data.result : [];
  const found = list.find((item) => item && typeof item.id === 'string' && item.id.length === 32);
  if (!found) {
    const detail = Array.isArray(data?.errors) && data.errors.length
      ? data.errors.map((e) => e?.message || '').filter(Boolean).join('; ')
      : `HTTP ${res.status}`;
    throw new AppError(503, 'image_account_missing', `Cloudflare Workers AI needs your account ID. Add IMAGE_ACCOUNT_ID (the 32-character ID in your Cloudflare dashboard URL) in Settings → Environment variables. Details: ${detail}`);
  }
  cachedAccountId = found.id;
  return cachedAccountId;
}

function imageRunUrl(c, accountId, model) {
  return `${c.imageUrl}/accounts/${accountId}/ai/run/${model}`;
}

async function readImageResult(res) {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.startsWith('image/')) {
    if (!res.ok) throw cloudflareError(res.status, `HTTP ${res.status}`);
    return { buffer: Buffer.from(await res.arrayBuffer()), mime: contentType.split(';')[0].trim() };
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.success === false) {
    const detail = Array.isArray(data?.errors) && data.errors.length
      ? data.errors.map((e) => e?.message || JSON.stringify(e)).filter(Boolean).join('; ')
      : JSON.stringify(data ?? {}).slice(0, 240);
    throw cloudflareError(res.status, detail);
  }
  const raw = data?.result?.image || (typeof data?.result === 'string' ? data.result : '');
  const b64 = typeof raw === 'string' ? raw.replace(/^data:image\/[a-z]+;base64,/, '') : '';
  if (!b64) {
    throw new AppError(503, 'image_failed', 'Cloudflare Workers AI returned no image data.');
  }
  const buffer = Buffer.from(b64, 'base64');
  return { buffer, mime: sniffImageMime(buffer) };
}

/**
 * Image generation and editing are served by Cloudflare Workers AI.
 * IMAGE_API_KEY must hold a Cloudflare API token with the Workers AI permission;
 * the key is only ever read here on the server.
 */
export async function generateImage({ prompt, image, imageMime, steps }) {
  const c = config();
  if (!c.imageKey) {
    throw new AppError(503, 'image_not_configured', 'Image generation is not connected. Add IMAGE_API_KEY (a Cloudflare Workers AI token) in Settings → Environment variables.');
  }
  const text = String(prompt || '').trim();
  if (!text) throw new AppError(400, 'empty_prompt', 'Please describe the image you want.');

  const accountId = await resolveImageAccountId(c);
  const source = Buffer.isBuffer(image) && image.length ? image : null;
  if (source) return editImage({ c, accountId, prompt: text, source, imageMime });

  const stepCount = Number.isFinite(Number(steps)) ? Math.min(8, Math.max(1, Math.round(Number(steps)))) : 4;
  const res = await fetch(imageRunUrl(c, accountId, c.imageModel), {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.imageKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: text.slice(0, 2048), steps: stepCount }),
  });
  const out = await readImageResult(res);
  return { ...out, provider: 'cloudflare-workers-ai', model: c.imageModel, edited: false };
}

/**
 * Image-to-image editing uses FLUX.2 [klein], which accepts multipart input with a
 * source image plus a text instruction. The multipart field name is not published in
 * the machine-readable schema, so the known variants are tried in order and the
 * working one is remembered for the process lifetime.
 */
async function editImage({ c, accountId, prompt, source, imageMime }) {
  const url = imageRunUrl(c, accountId, c.imageEditModel);
  const mime = imageMime && imageMime.startsWith('image/') ? imageMime : sniffImageMime(source);
  const fields = cachedEditField ? [cachedEditField] : ['input_image', 'image', 'input_image_0'];
  let lastError = null;

  for (const field of fields) {
    const form = new FormData();
    form.append('prompt', prompt.slice(0, 2048));
    form.append(field, new Blob([source], { type: mime }), 'input.png');
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${c.imageKey}` },
      body: form,
    });
    try {
      const out = await readImageResult(res);
      cachedEditField = field;
      return { ...out, provider: 'cloudflare-workers-ai', model: c.imageEditModel, edited: true };
    } catch (err) {
      lastError = err;
      if (err.code === 'image_auth_failed' || err.code === 'image_rate_limited' || err.code === 'image_model_missing') {
        throw err;
      }
    }
  }

  const detail = lastError?.message ? ` Last provider response: ${lastError.message}` : '';
  throw new AppError(
    503,
    'image_edit_unsupported',
    `Image editing could not be completed with the connected model (${c.imageEditModel}). Cloudflare Workers AI did not accept the image-plus-instruction request, so editing is unavailable with this model. Text-to-image generation still works.${detail}`,
  );
}

export async function imageDiagnostics({ probe = false } = {}) {
  const c = config();
  const result = {
    provider: 'cloudflare-workers-ai',
    configured: Boolean(c.imageKey),
    endpoint: `${c.imageUrl}/accounts/{account_id}/ai/run/{model}`,
    model: c.imageModel || CF_MODEL_DEFAULT,
    editModel: c.imageEditModel || CF_EDIT_MODEL_DEFAULT,
  };
  if (!c.imageKey) {
    return { ...result, reachable: false, code: 'image_not_configured', message: 'IMAGE_API_KEY is not set.' };
  }
  try {
    const accountId = await resolveImageAccountId(c);
    result.accountIdResolved = true;
    result.accountIdSource = c.imageAccountId ? 'IMAGE_ACCOUNT_ID' : 'discovered';
    const verify = await fetch(`${c.imageUrl}/accounts/${accountId}/tokens/verify`, {
      headers: { Authorization: `Bearer ${c.imageKey}` },
    });
    result.tokenVerifyStatus = verify.status;
    result.reachable = true;
    if (probe) {
      try {
        const gen = await generateImage({ prompt: 'a small red apple on a white table, product photo', steps: 4 });
        result.probe = { ok: true, bytes: gen.buffer.length, mime: gen.mime, model: gen.model };
      } catch (err) {
        result.probe = { ok: false, code: err.code || 'image_failed', status: err.status || 0, message: err.message };
      }
    }
    return result;
  } catch (err) {
    return { ...result, reachable: false, code: err.code || 'image_failed', message: err.message };
  }
}


const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Music generation is served by Replicate (https://replicate.com) running Meta's
 * MusicGen model. MUSIC_API_KEY must hold a Replicate API token.
 *
 * The model generates one clip per prediction, so anything longer than a single
 * clip is produced by chaining predictions with MusicGen's `continuation` input
 * and joining the real audio. The returned `seconds` value is measured from the
 * produced file, never assumed from the requested duration.
 */
export const MUSIC_MIN_SECONDS = 5;
export const MUSIC_MAX_SECONDS = 180;
const MUSIC_DEFAULT_SECONDS = 30;
// MusicGen is trained on a 30s window, so one prediction cannot exceed that. Longer
// tracks are built from real chained predictions and joined audio.
const MUSIC_SEGMENT_SECONDS = Math.min(Math.max(Number(process.env.MUSIC_SEGMENT_SECONDS) || 30, 5), 30);
// A continuation segment reuses a short tail of the previous clip as its prompt.
const MUSIC_CONTINUATION_TAIL_SECONDS = 10;
const MUSIC_CONTINUATION_SECONDS = 30;
const MUSIC_TOTAL_DEADLINE_MS = Math.min(Math.max(Number(process.env.MUSIC_TOTAL_DEADLINE_MS) || 480_000, 60_000), 540_000);

export function normaliseMusicDuration(value) {
  const requested = Math.round(Number(value));
  if (!Number.isFinite(requested) || requested <= 0) return MUSIC_DEFAULT_SECONDS;
  return Math.min(Math.max(requested, MUSIC_MIN_SECONDS), MUSIC_MAX_SECONDS);
}

/** Real duration of an audio file, read with ffprobe. Null when it cannot be measured. */
export async function measureAudioSeconds(filePath) {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', filePath],
    { timeout: 30_000 },
  );
  const seconds = Number.parseFloat(String(stdout).trim());
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/** Joins audio segments into one file so an extended track is a single real recording. */
export async function concatAudioFiles(files, outPath) {
  const listPath = `${outPath}.txt`;
  await fs.promises.writeFile(listPath, files.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join('\n'));
  try {
    await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outPath], { timeout: 120_000 });
  } catch {
    await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listPath, '-c:a', 'libmp3lame', '-q:a', '2', outPath], { timeout: 180_000 });
  }
  return outPath;
}

const musicVersionCache = new Map();

/**
 * meta/musicgen is a versioned community model, so it cannot be run through the
 * official-model endpoint (that returns 404). Resolve its current version hash and run
 * through POST /v1/predictions instead. An `owner/name:version` value is used as-is.
 */
async function resolveMusicVersion(key, model) {
  if (model.includes(':')) return { version: model.split(':').pop(), official: false };
  const cached = musicVersionCache.get(model);
  if (cached && cached.expires > Date.now()) return cached.value;
  let value = { version: null, official: false };
  try {
    const res = await fetch(`${REPLICATE_BASE}/models/${model}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.latest_version?.id) value = { version: data.latest_version.id, official: false };
    else if (res.ok) value = { version: null, official: true };
  } catch {
    // fall through: try the official-model endpoint and report its answer
  }
  musicVersionCache.set(model, { value, expires: Date.now() + 10 * 60_000 });
  return value;
}

async function runMusicPrediction({ key, model, input, deadline, segmentIndex }) {
  const resolved = await resolveMusicVersion(key, model);
  const url = resolved.version
    ? `${REPLICATE_BASE}/predictions`
    : `${REPLICATE_BASE}/models/${model}/predictions`;
  const body = resolved.version ? { version: resolved.version, input } : { input };
  const create = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'wait=60',
    },
    body: JSON.stringify(body),
  });
  let data = await create.json().catch(() => ({}));
  if (!create.ok) {
    const msg = data?.detail || data?.error || JSON.stringify(data).slice(0, 220);
    // A rejected token or exhausted credit is a configuration problem the user can fix,
    // so it gets its own actionable code instead of a generic provider failure.
    if (create.status === 401 || create.status === 403) {
      throw new AppError(
        503,
        'music_auth_failed',
        `Music provider rejected the API token (${create.status}): ${msg}. Create a new Replicate token at https://replicate.com/account/api-tokens and save it as MUSIC_API_KEY.`,
      );
    }
    if (create.status === 402) {
      throw new AppError(
        503,
        'music_billing',
        `Music provider reports no remaining credit (402): ${msg}. Add billing or credit to your Replicate account, then try again.`,
      );
    }
    throw new AppError(502, 'music_failed', `Music provider error (${create.status}): ${msg}`);
  }
  while (data.status && ['starting', 'processing'].includes(data.status)) {
    if (Date.now() > deadline) break;
    await sleep(3000);
    const poll = await fetch(`${REPLICATE_BASE}/predictions/${data.id}`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    data = await poll.json().catch(() => ({}));
  }
  if (data.status !== 'succeeded') {
    throw new AppError(
      504,
      'music_failed',
      `Music clip ${segmentIndex + 1} did not finish (status: ${data.status || 'unknown'}). ${String(data.error || '').slice(0, 200)}`,
    );
  }
  const output = Array.isArray(data.output) ? data.output[data.output.length - 1] : data.output;
  if (!output) throw new AppError(502, 'music_failed', 'The music provider returned no audio file.');
  const audio = await fetch(output);
  if (!audio.ok) throw new AppError(502, 'music_failed', 'Could not download the generated track.');
  return Buffer.from(await audio.arrayBuffer());
}

/** Cuts the last seconds of a track so the provider can continue from that tail. */
async function tailClip(file, outPath, seconds) {
  await execFileAsync(
    'ffmpeg',
    ['-y', '-v', 'error', '-sseof', `-${seconds}`, '-i', file, '-c:a', 'libmp3lame', '-q:a', '4', outPath],
    { timeout: 60_000 },
  );
  return outPath;
}

/**
 * Reports whether the configured music token is actually accepted by the provider, without
 * ever returning the token itself. With probe=true it also performs one real prediction so a
 * rejected prediction is visible as JSON (a 5xx from /api/chat is masked by the proxy).
 */
export async function musicDiagnostics({ probe = false } = {}) {
  const c = config();
  if (!c.musicKey) {
    return { configured: false, reachable: false, model: c.musicModel, detail: 'MUSIC_API_KEY is not set.' };
  }
  let result;
  try {
    const res = await fetch(`${REPLICATE_BASE}/account`, {
      headers: { Authorization: `Bearer ${c.musicKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      result = { configured: true, reachable: true, status: res.status, model: c.musicModel, account: data?.username || null };
    } else {
      result = {
        configured: true,
        reachable: false,
        status: res.status,
        model: c.musicModel,
        detail: String(data?.detail || data?.title || data?.error || '').slice(0, 200) || `Provider answered ${res.status}.`,
      };
    }
  } catch (error) {
    result = { configured: true, reachable: false, status: null, model: c.musicModel, detail: String(error?.message || error).slice(0, 200) };
  }
  if (probe && result.reachable) {
    try {
      const started = Date.now();
      const buffer = await runMusicPrediction({
        key: c.musicKey,
        model: c.musicModel,
        input: { prompt: 'solo piano', duration: 5, output_format: 'mp3', normalization_strategy: 'peak', model_version: 'stereo-large' },
        deadline: Date.now() + 120_000,
        segmentIndex: 0,
      });
      result.prediction = { ok: true, bytes: buffer.length, ms: Date.now() - started };
    } catch (error) {
      result.prediction = { ok: false, code: error?.code || null, status: error?.status || null, message: String(error?.message || error).slice(0, 300) };
    }
  }
  return result;
}

/** Publishes a clip so the provider can continue from it. */
async function uploadForContinuation(key, buffer, mime) {
  const form = new FormData();
  form.append('content', new Blob([buffer], { type: mime }), 'segment.mp3');
  const res = await fetch(`${REPLICATE_BASE}/files`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  const url = data?.urls?.get || data?.url || null;
  if (!res.ok || !url) throw new Error(data?.detail || `continuation upload failed (${res.status})`);
  return url;
}

export async function generateMusic({ prompt, duration = MUSIC_DEFAULT_SECONDS }) {
  const c = config();
  if (!c.musicKey) {
    throw new AppError(
      503,
      'music_not_configured',
      'Music generation is not connected. Add MUSIC_API_KEY (a Replicate API token from https://replicate.com/account/api-tokens) in Settings → Environment variables.',
    );
  }
  const requestedSeconds = normaliseMusicDuration(duration);
  const deadline = Date.now() + MUSIC_TOTAL_DEADLINE_MS;
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 's7kgbt-music-'));
  try {
    const segments = [];
    let remaining = requestedSeconds;
    let continuationUrl = null;
    while (remaining > 0) {
      const direct = segments.length === 0;
      const length = direct
        ? Math.min(MUSIC_SEGMENT_SECONDS, remaining)
        : Math.min(MUSIC_CONTINUATION_SECONDS, remaining);
      const input = {
        prompt,
        duration: length,
        output_format: 'mp3',
        normalization_strategy: 'peak',
        model_version: 'stereo-large',
      };
      if (continuationUrl) {
        input.input_audio = continuationUrl;
        input.continuation = true;
      }
      let buffer;
      try {
        buffer = await runMusicPrediction({
          key: c.musicKey,
          model: c.musicModel,
          input,
          deadline,
          segmentIndex: segments.length,
        });
      } catch (error) {
        if (!segments.length) throw error;
        break; // keep the audio that really exists instead of claiming a longer track
      }
      const file = path.join(dir, `segment-${segments.length}.mp3`);
      await fs.promises.writeFile(file, buffer);
      segments.push(file);
      // Decrement by the measured length, so audio the provider really returned is never
      // counted as more than it is. A short clip triggers genuine continuation.
      const measuredSegment = await measureAudioSeconds(file).catch(() => null);
      remaining -= measuredSegment && measuredSegment > 0.5 ? measuredSegment : length;
      if (remaining <= 0.5) break;
      if (segments.length >= 8) break;
      try {
        const tail = await tailClip(file, path.join(dir, `tail-${segments.length}.mp3`), MUSIC_CONTINUATION_TAIL_SECONDS);
        continuationUrl = await uploadForContinuation(c.musicKey, await fs.promises.readFile(tail), 'audio/mpeg');
      } catch {
        break; // the provider cannot continue from this clip, so the track stays at its real length
      }
    }

    const outPath = path.join(dir, 'track.mp3');
    let finalPath = segments[0];
    if (segments.length > 1) {
      try {
        finalPath = await concatAudioFiles(segments, outPath);
      } catch {
        finalPath = segments[0]; // no join tool: return one real clip and report its measured length
      }
    }
    const buffer = await fs.promises.readFile(finalPath);
    const seconds = await measureAudioSeconds(finalPath).catch(() => null);
    const joined = finalPath === outPath;
    return {
      buffer,
      mime: 'audio/mpeg',
      seconds,
      requestedSeconds,
      segments: joined ? segments.length : 1,
      extended: joined && segments.length > 1,
      measured: seconds !== null,
      provider: 'replicate',
      model: c.musicModel,
    };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
