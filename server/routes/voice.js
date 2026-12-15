import express from 'express';
import { AppError, speak, voiceCatalog } from '../ai.js';
import { requireAuth } from '../auth.js';
import { rateLimit } from '../limit.js';

const router = express.Router();
router.use(requireAuth);

/** Natural TTS voices available to the signed-in user (real provider catalog). */
router.get('/voice/voices', (_req, res) => {
  res.json(voiceCatalog());
});

const PREVIEW_SAMPLES = {
  tr: 'Merhaba, ben S7K yapay zekâsıyım. Türkçe konuşmayı doğal ve akıcı bir sesle yapıyorum.',
  de: 'Hallo, ich bin die KI von S7K. Ich spreche Deutsch in einer natürlichen, klaren Stimme.',
  en: 'Hello, I am the S7K AI assistant. This is how natural speech sounds in my voice.',
};

/**
 * Audition a single voice so the user can hear it before choosing. Uses the real
 * provider — a voice is only offered in the catalog when its provider key exists.
 */
router.post('/voice/preview', rateLimit({ key: 'tts', max: 60, windowMs: 60_000 }), async (req, res) => {
  const voice = String(req.body?.voice || '');
  const language = ['tr', 'de', 'en'].includes(String(req.body?.language)) ? String(req.body.language) : 'en';
  if (!voice) return res.status(400).json({ error: 'no_voice', message: 'Choose a voice to preview.' });
  if (!voice.startsWith('gemini:') && /^[a-z]{2}$/i.test(voice)) {
    // A language code passed as voice — use the sample text for that language.
    const sample = PREVIEW_SAMPLES[voice] || PREVIEW_SAMPLES.en;
    const out = await speak(sample, '', voice);
    return sendAudio(res, out);
  }
  const sample = PREVIEW_SAMPLES[language] || PREVIEW_SAMPLES.en;
  const out = await speak(sample, voice, language);
  sendAudio(res, out);
});

function sendAudio(res, out) {
  res.setHeader('Content-Type', out.mime);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-TTS-Provider', out.provider);
  res.setHeader('X-TTS-Model', out.model || '');
  res.setHeader('X-TTS-Voice', out.voice || '');
  res.setHeader('Content-Length', String(out.buffer.length));
  res.send(out.buffer);
}

export default router;
