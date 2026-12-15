import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type VoiceCatalog } from './api';

export type SpeechState = 'idle' | 'loading' | 'playing' | 'paused';

export const SPEECH_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

export type SpeechRate = (typeof SPEECH_RATES)[number];

const RATE_KEY = 's7k.speechRate';
const RATE_EVENT = 's7k-rate-change';

export function getSpeechRate(): SpeechRate {
  try {
    const raw = Number(localStorage.getItem(RATE_KEY));
    if ((SPEECH_RATES as readonly number[]).includes(raw)) return raw as SpeechRate;
  } catch {
    /* storage unavailable */
  }
  return 1;
}

export function setSpeechRate(rate: SpeechRate): void {
  try {
    localStorage.setItem(RATE_KEY, String(rate));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new CustomEvent(RATE_EVENT, { detail: rate }));
}

export function onSpeechRateChange(handler: (rate: SpeechRate) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<SpeechRate>).detail);
  window.addEventListener(RATE_EVENT, listener);
  return () => window.removeEventListener(RATE_EVENT, listener);
}

export interface VoiceChoice {
  id: string;
  label: string;
  tone?: string;
  gender?: string;
  provider: string;
  languages: string[];
  engine: 'cloud' | 'device';
  lang: string;
}

type UiLang = 'tr' | 'de' | 'en';

const LOCALES: Record<UiLang, string> = { tr: 'tr-TR', de: 'de-DE', en: 'en-US' };

function stripForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Split long text so device speech does not stop after the browser's short cutoff. */
function chunkForDevice(text: string, maxLen = 220): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];
  const sentences = clean.match(/[^.!?\u2026]+[.!?\u2026]+\s*|[^.!?\u2026]+$/g) || [clean];
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if ((current + sentence).length > maxLen && current) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.filter(Boolean);
}

function getDeviceVoices(lang: UiLang): VoiceChoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const all = window.speechSynthesis.getVoices();
  return all
    .filter((voice) => voice.lang.toLowerCase().startsWith(lang))
    .slice(0, 8)
    .map((voice) => ({
      id: `device:${voice.name}`,
      label: voice.name,
      engine: 'device' as const,
      lang: voice.lang,
      provider: 'device',
      languages: [lang],
    }));
}

/**
 * One shared <audio> element that is unlocked by a user gesture. Chrome on Android
 * blocks unmuted autoplay when playback is triggered later (after a reply streams),
 * so unlocking once on a tap keeps real voice output working.
 */
let sharedAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;
const SPLIT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

export function primeSpeechUnlock(): void {
  if (typeof window === 'undefined' || audioUnlocked) return;
  try {
    if (!sharedAudio) sharedAudio = new Audio();
    sharedAudio.muted = true;
    sharedAudio.src = SPLIT_WAV;
    const played = sharedAudio.play();
    if (played && typeof played.then === 'function') {
      void played
        .then(() => {
          sharedAudio?.pause();
          if (sharedAudio) sharedAudio.muted = false;
          audioUnlocked = true;
        })
        .catch(() => undefined);
    }
  } catch {
    /* ignore — retry on the next gesture */
  }
}

function ensureAudio(): HTMLAudioElement {
  if (!sharedAudio) sharedAudio = new Audio();
  sharedAudio.muted = false;
  return sharedAudio;
}

export interface UseSpeechOptions {
  lang: UiLang;
  voice: string;
  rate: number;
  onError: (message: string) => void;
  messages: {
    deviceUnsupported: string;
    deviceFailed: string;
    audioFailed: string;
    audioBlocked: string;
    cloudFailed: string;
  };
}

/**
 * Reads assistant replies aloud with a real neural voice (Gemini TTS / Groq Orpheus)
 * or the device speech engine when explicitly chosen. Supports 0.75x–2x speed,
 * pause, resume, stop and replay, and keeps long replies playing to the end.
 */
export function useSpeech(options: UseSpeechOptions) {
  const { lang, voice, rate, onError, messages } = options;
  const [state, setState] = useState<SpeechState>('idle');
  const [catalog, setCatalog] = useState<VoiceCatalog | null>(null);
  const [devices, setDevices] = useState<VoiceChoice[]>([]);
  const urlRef = useRef<string | null>(null);
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const stopRequested = useRef(false);
  const lastTextRef = useRef('');
  const rateRef = useRef(rate);
  rateRef.current = rate;

  useEffect(() => {
    let cancelled = false;
    api
      .voices()
      .then((data) => {
        if (!cancelled) setCatalog(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const refresh = () => setDevices(getDeviceVoices(lang));
    refresh();
    window.speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, [lang]);

  const cloudVoices = useMemo<VoiceChoice[]>(() => {
    if (!catalog?.available) return [];
    return catalog.voices
      .filter((item) => {
        const langs = item.languages || ['en'];
        return langs.includes(lang);
      })
      .map((item) => ({
        id: item.id,
        label: item.label,
        tone: item.tone,
        gender: item.gender,
        provider: item.provider || catalog.provider,
        languages: item.languages || ['en'],
        engine: 'cloud' as const,
        lang,
      }));
  }, [catalog, lang]);

  const voices = useMemo(
    () => [...cloudVoices, ...devices],
    [cloudVoices, devices],
  );

  const cleanup = useCallback(() => {
    if (sharedAudio) {
      sharedAudio.onended = null;
      sharedAudio.onerror = null;
      try {
        sharedAudio.pause();
      } catch {
        /* ignore */
      }
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    utterRef.current = null;
  }, []);

  const stop = useCallback(() => {
    stopRequested.current = true;
    cleanup();
    setState('idle');
  }, [cleanup]);

  const applyRate = useCallback(() => {
    if (sharedAudio) {
      try {
        sharedAudio.playbackRate = rateRef.current;
      } catch {
        /* ignore */
      }
    }
  }, []);

  useEffect(() => {
    applyRate();
  }, [rate, applyRate]);

  const speakWithDevice = useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        onError(messages.deviceUnsupported);
        setState('idle');
        return;
      }
      const synth = window.speechSynthesis;
      synth.cancel();
      const locale = LOCALES[lang];
      const wanted = voice.startsWith('device:') ? voice.slice(7) : '';
      const all = synth.getVoices();
      const match =
        all.find((item) => wanted && item.name === wanted) ||
        all.find((item) => item.lang.toLowerCase() === locale.toLowerCase()) ||
        all.find((item) => item.lang.toLowerCase().startsWith(lang));
      const chunks = chunkForDevice(text);
      if (!chunks.length) {
        setState('idle');
        return;
      }
      setState('playing');
      let index = 0;
      const speakNext = () => {
        if (stopRequested.current || index >= chunks.length) {
          if (!stopRequested.current) setState('idle');
          return;
        }
        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        index += 1;
        utterance.lang = locale;
        if (match) utterance.voice = match;
        utterance.rate = rateRef.current;
        utterance.pitch = 1;
        utterance.onend = () => speakNext();
        utterance.onerror = (event) => {
          if (event.error === 'interrupted' || event.error === 'canceled') return;
          setState('idle');
          onError(messages.deviceFailed);
        };
        utterRef.current = utterance;
        synth.speak(utterance);
      };
      speakNext();
    },
    [lang, messages.deviceFailed, messages.deviceUnsupported, onError, voice],
  );

  const playCloud = useCallback(
    async (text: string, voiceId: string) => {
      const blob = await api.tts(text, voiceId, lang);
      if (stopRequested.current) return;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      const audio = ensureAudio();
      audio.onended = () => {
        if (urlRef.current === url) {
          URL.revokeObjectURL(url);
          urlRef.current = null;
        }
        if (!stopRequested.current) setState('idle');
      };
      audio.onerror = () => {
        setState('idle');
        onError(messages.audioFailed);
      };
      audio.playbackRate = rateRef.current;
      audio.src = url;
      try {
        await audio.play();
      } catch (err) {
        const name = (err as { name?: string } | null)?.name;
        if (name === 'NotAllowedError') {
          primeSpeechUnlock();
          setState('idle');
          onError(messages.audioBlocked);
          return;
        }
        throw err;
      }
      if (!stopRequested.current) setState('playing');
    },
    [lang, messages.audioBlocked, messages.audioFailed, onError],
  );

  const speakWithDeviceRef = useRef(speakWithDevice);
  speakWithDeviceRef.current = speakWithDevice;

  const speak = useCallback(
    async (raw: string) => {
      const text = stripForSpeech(raw);
      if (!text) return;
      lastTextRef.current = text;
      stopRequested.current = false;
      cleanup();
      setState('loading');

      const usesDevice = !voice || voice.startsWith('device:');
      if (usesDevice) {
        speakWithDeviceRef.current(text);
        return;
      }

      try {
        await playCloud(text.slice(0, 12000), voice);
      } catch (err) {
        if (stopRequested.current) return;
        setState('idle');
        const detail = err instanceof Error && err.message ? err.message : '';
        onError(detail ? `${messages.cloudFailed} ${detail}` : messages.cloudFailed);
      }
    },
    [cleanup, messages.cloudFailed, onError, playCloud, voice],
  );

  /** Read the same reply again with the current voice and speed. */
  const replay = useCallback(() => {
    if (!lastTextRef.current) return;
    void speak(lastTextRef.current);
  }, [speak]);

  /** Audition a voice with a short real sample from the provider. */
  const preview = useCallback(
    async (voiceId: string) => {
      if (!voiceId || voiceId.startsWith('device:')) return;
      stopRequested.current = false;
      cleanup();
      setState('loading');
      try {
        const blob = await api.previewVoice(voiceId, lang);
        if (stopRequested.current) return;
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        const audio = ensureAudio();
        audio.onended = () => {
          if (urlRef.current === url) {
            URL.revokeObjectURL(url);
            urlRef.current = null;
          }
          if (!stopRequested.current) setState('idle');
        };
        audio.onerror = () => {
          setState('idle');
          onError(messages.audioFailed);
        };
        audio.playbackRate = 1;
        audio.src = url;
        await audio.play();
        if (!stopRequested.current) setState('playing');
      } catch (err) {
        if (stopRequested.current) return;
        setState('idle');
        const detail = err instanceof Error && err.message ? err.message : '';
        onError(detail ? `${messages.cloudFailed} ${detail}` : messages.cloudFailed);
      }
    },
    [cleanup, lang, messages.audioFailed, messages.cloudFailed, onError],
  );

  const pause = useCallback(() => {
    if (sharedAudio && !sharedAudio.paused && sharedAudio.src) {
      sharedAudio.pause();
      setState('paused');
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
      setState('paused');
    }
  }, []);

  const resume = useCallback(() => {
    if (sharedAudio && sharedAudio.paused && sharedAudio.src) {
      void sharedAudio.play();
      setState('playing');
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setState('playing');
    }
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && sharedAudio && state === 'playing') {
        try {
          sharedAudio.playbackRate = rateRef.current;
        } catch {
          /* ignore */
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [state]);

  useEffect(() => cleanup, [cleanup]);

  return {
    state,
    speaking: state === 'playing' || state === 'paused' || state === 'loading',
    canReplay: Boolean(lastTextRef.current) && state === 'idle',
    voices,
    catalog,
    cloudAvailable: Boolean(catalog?.available),
    speak,
    replay,
    preview,
    pause,
    resume,
    stop,
  };
}
