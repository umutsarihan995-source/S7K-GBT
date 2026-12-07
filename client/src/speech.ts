import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

export type SpeechState = 'idle' | 'loading' | 'playing' | 'paused';

export interface VoiceChoice {
  id: string;
  label: string;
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

function deviceVoices(lang: UiLang): VoiceChoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const prefix = lang;
  return window.speechSynthesis
    .getVoices()
    .filter((voice) => voice.lang.toLowerCase().startsWith(prefix))
    .slice(0, 8)
    .map((voice) => ({
      id: `device:${voice.name}`,
      label: voice.name,
      engine: 'device' as const,
      lang: voice.lang,
    }));
}

/**
 * Reads assistant replies aloud with a natural cloud voice where available and the
 * device speech engine otherwise. Supports pause / resume / stop.
 */
export function useSpeech(options: { lang: UiLang; voice: string; onError: (message: string) => void }) {
  const { lang, voice, onError } = options;
  const [state, setState] = useState<SpeechState>('idle');
  const [cloudVoices, setCloudVoices] = useState<VoiceChoice[]>([]);
  const [devices, setDevices] = useState<VoiceChoice[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const stopRequested = useRef(false);

  useEffect(() => {
    let cancelled = false;
    api
      .voices()
      .then((catalog) => {
        if (cancelled || !catalog.available) return;
        setCloudVoices(
          catalog.voices.map((item) => ({ id: item.id, label: item.label, engine: 'cloud' as const, lang: 'en' })),
        );
      })
      .catch(() => setCloudVoices([]));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const refresh = () => setDevices(deviceVoices(lang));
    refresh();
    window.speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, [lang]);

  const cleanup = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current = null;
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

  const speakWithDevice = useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        onError('Bu cihaz sesli okumayı desteklemiyor. Chrome veya Samsung Internet kullanabilirsin.');
        setState('idle');
        return;
      }
      const synth = window.speechSynthesis;
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text.slice(0, 3000));
      const locale = LOCALES[lang];
      utterance.lang = locale;
      const wanted = voice.startsWith('device:') ? voice.slice(7) : '';
      const all = synth.getVoices();
      const match =
        all.find((item) => wanted && item.name === wanted) ||
        all.find((item) => item.lang.toLowerCase() === locale.toLowerCase()) ||
        all.find((item) => item.lang.toLowerCase().startsWith(lang));
      if (match) utterance.voice = match;
      utterance.rate = 1;
      utterance.pitch = 1;
      utterance.onend = () => {
        if (!stopRequested.current) setState('idle');
      };
      utterance.onerror = (event) => {
        setState('idle');
        if (event.error !== 'interrupted' && event.error !== 'canceled') {
          onError('Sesli okuma başlatılamadı. Cihazın konuşma servisini kontrol et.');
        }
      };
      utterRef.current = utterance;
      setState('playing');
      synth.speak(utterance);
    },
    [lang, onError, voice],
  );

  const speak = useCallback(
    async (raw: string) => {
      const text = stripForSpeech(raw);
      if (!text) return;
      stopRequested.current = false;
      cleanup();
      setState('loading');
      const wantsCloud = voice && !voice.startsWith('device:') && lang === 'en';
      if (wantsCloud) {
        try {
          const blob = await api.tts(text.slice(0, 3500), voice, lang);
          if (stopRequested.current) return;
          const url = URL.createObjectURL(blob);
          urlRef.current = url;
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.onended = () => {
            setState('idle');
            if (urlRef.current === url) {
              URL.revokeObjectURL(url);
              urlRef.current = null;
            }
            audioRef.current = null;
          };
          audio.onerror = () => {
            setState('idle');
            onError('Ses dosyası oynatılamadı.');
          };
          await audio.play();
          setState('playing');
          return;
        } catch {
          /* fall through to the device engine so the reply is still read aloud */
        }
      }
      if (stopRequested.current) return;
      speakWithDevice(text);
    },
    [cleanup, lang, onError, speakWithDevice, voice],
  );

  const pause = useCallback(() => {
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
      setState('paused');
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
      setState('paused');
    }
  }, []);

  const resume = useCallback(() => {
    if (audioRef.current && audioRef.current.paused) {
      void audioRef.current.play();
      setState('playing');
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setState('playing');
    }
  }, []);

  useEffect(() => cleanup, [cleanup]);

  return {
    state,
    speaking: state === 'playing' || state === 'paused' || state === 'loading',
    voices: [...cloudVoices, ...devices],
    speak,
    pause,
    resume,
    stop,
  };
}
