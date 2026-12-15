import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, streamChat, type Chat, type Message, type UploadedFile } from '../api';
import { useApp } from '../context';
import MessageBubble from './MessageBubble';
import ChatMenu from './ChatMenu';
import BackgroundPicker from './BackgroundPicker';
import { backgroundStyle, parseBackground } from '../background';
import { SPEECH_RATES, getSpeechRate, onSpeechRateChange, setSpeechRate, useSpeech, type SpeechRate } from '../speech';
import { unlockStore } from '../unlock';
import * as I from './icons';

function micErrorText(err: unknown, t: (key: string) => string): string {
  const name = (err as { name?: string } | null)?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return t('mic.denied');
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return t('mic.missing');
  if (typeof window !== 'undefined' && !window.isSecureContext) return t('mic.insecure');
  return t('mic.failed');
}

const LockGlyph = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M9 11V8a3 3 0 0 1 6 0v3" />
  </svg>
);

type Mode = 'chat' | 'image' | 'music';

const SUGGESTIONS: Record<'tr' | 'de' | 'en', string[]> = {
  tr: [
    'Bana bu hafta için basit bir çalışma planı hazırla.',
    'Kısa ve profesyonel bir iş e-postası yaz.',
    'Bir metni madde madde özetle.',
    'Gün batımında dağ manzarası görseli oluştur.',
  ],
  de: [
    'Erstelle mir einen einfachen Lernplan für diese Woche.',
    'Schreibe eine kurze, professionelle E-Mail.',
    'Fasse einen Text in Stichpunkten zusammen.',
    'Erstelle ein Bild: Berglandschaft bei Sonnenuntergang.',
  ],
  en: [
    'Create a simple study plan for this week.',
    'Write a short professional email.',
    'Summarize a text into bullet points.',
    'Generate an image: mountain landscape at sunset.',
  ],
};

interface Props {
  chatId: string | null;
  projectId: string | null;
  initialPrompt: string | null;
  onPromptUsed: () => void;
}

export default function ChatView({ chatId, projectId, initialPrompt, onPromptUsed }: Props) {
  const app = useApp();
  const { t } = app;
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<Mode>('chat');
  const [attachments, setAttachments] = useState<UploadedFile[]>([]);
  const [sending, setSending] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [voiceOn, setVoiceOn] = useState(false);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [imageSize, setImageSize] = useState('1024x1024');
  const [duration, setDuration] = useState(60);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [captured, setCaptured] = useState<{ blob: Blob; url: string } | null>(null);
  const [rate, setRate] = useState<SpeechRate>(getSpeechRate());
  const [chatMeta, setChatMeta] = useState<Chat | null>(null);
  const [bgOpen, setBgOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [lockPassword, setLockPassword] = useState('');
  const [lockError, setLockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const activeId = useRef<string | null>(chatId);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraFileRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const replacePhotoRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const sendRef = useRef<(text?: string) => void>(() => {});

  const speech = useSpeech({
    lang: app.uiLang,
    voice: app.user.voice || '',
    rate,
    messages: {
      deviceUnsupported: t('voice.failDevice'),
      deviceFailed: t('voice.failDevicePlay'),
      audioFailed: t('voice.failAudio'),
      audioBlocked: t('voice.blocked'),
      cloudFailed: t('voice.failCloud'),
    },
    onError: (message: string) => app.toast(message, 'error'),
  });
  const speakAloud = useCallback((text: string) => void speech.speak(text), [speech]);

  async function saveVoice(next: string) {
    try {
      const data = await api.updateMe({ voice: next });
      app.setUser(data.user);
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    }
  }

  useEffect(() => {
    activeId.current = chatId;
    setFindOpen(false);
    setFindQuery('');
    setLocked(false);
    setLockError(null);
    if (!chatId) {
      setMessages([]);
      setChatMeta(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getChat(chatId, unlockStore.get(chatId))
      .then((data) => {
        if (cancelled) return;
        setMessages(data.messages);
        setChatMeta(data.chat);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.code === 'chat_locked') {
          setMessages([]);
          setLocked(true);
        } else {
          setError(app.errorText(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [chatId, app]);

  useEffect(() => {
    if (initialPrompt) {
      setInput(initialPrompt);
      onPromptUsed();
    }
  }, [initialPrompt, onPromptUsed]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, streamText, busy, sending]);

  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      abortRef.current?.abort();
    },
    [],
  );

  useEffect(() => onSpeechRateChange(setRate), []);

  useEffect(() => {
    if (!cameraOpen) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
  }, [cameraOpen]);

  async function addFiles(files: File[]) {
    for (const file of files) {
      if (file.size > 25 * 1024 * 1024) {
        setError(t('chat.uploadFailed'));
        continue;
      }
      setBusy(t('chat.uploading'));
      try {
        const uploaded = await api.uploadFile(file);
        setAttachments((prev) => [...prev, uploaded]);
      } catch (err) {
        setError(app.errorText(err));
      } finally {
        setBusy(null);
      }
    }
  }

  async function pickImage(files: File[]) {
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (!images.length) return;
    if (replacePhotoRef.current) {
      setAttachments((prev) => prev.filter((item) => item.kind !== 'image'));
      replacePhotoRef.current = false;
    }
    await addFiles(images);
  }

  async function send(override?: string) {
    if (sending) return;
    const text = (override ?? input).trim();
    if (mode !== 'chat' && !text) return;
    if (!text && attachments.length === 0) return;
    const attachedIds = attachments.map((file) => file.id);
    const optimistic: Message = {
      id: `local-${Date.now()}`,
      role: 'user',
      content: text,
      attachments: attachments.map((file) => ({ id: file.id, kind: file.kind, name: file.name, mime: file.mime, url: file.url })),
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setInput('');
    setAttachments([]);
    setError(null);
    setSending(true);
    setStreamText('');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (mode === 'chat') {
        let streamed = '';
        await streamChat(
          {
            chatId: activeId.current,
            message: text,
            mode,
            language: app.lang,
            attachments: attachedIds,
            projectId,
          },
          {
            onMeta: (meta) => {
              if (!activeId.current) activeId.current = meta.chatId;
            },
            onDelta: (delta) => {
              streamed += delta;
              setStreamText(streamed);
            },
            onDone: (payload) => {
              setStreamText('');
              setMessages((prev) => [...prev, payload.message]);
              if (voiceOn) void speech.speak(payload.message.content);
            },
            onError: (payload) => {
              const key = `err.${payload.error}`;
              const translated = t(key);
              setError(translated === key ? payload.message : translated);
            },
          },
          controller.signal,
        );
      } else {
        const result = await api.sendMessage({
          chatId: activeId.current,
          message: text,
          mode,
          language: app.lang,
          attachments: attachedIds,
          projectId,
          size: imageSize,
          duration,
        });
        if (!activeId.current) activeId.current = result.chatId;
        setMessages((prev) => [...prev.filter((m) => m.id !== optimistic.id), result.userMessage, result.assistantMessage]);
      }
      if (activeId.current && activeId.current !== chatId) app.openChat(activeId.current, projectId);
      await app.refreshChats();
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      setInput(text);
      setAttachments(attachments);
      setError(app.errorText(err));
    } finally {
      setSending(false);
      setStreamText('');
      abortRef.current = null;
    }
  }
  sendRef.current = send;

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(t('chat.micDenied'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 1200) return;
        setBusy(t('chat.transcribing'));
        try {
          const result = await api.transcribe(blob, app.lang);
          const text = (result.text || '').trim();
          if (!text) {
            setError(t('err.generic'));
            return;
          }
          if (voiceOn) {
            await sendRef.current(text);
          } else {
            setInput((prev) => (prev ? `${prev} ${text}` : text));
          }
        } catch (err) {
          setError(app.errorText(err));
        } finally {
          setBusy(null);
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
      setError(null);
    } catch (err) {
      setError(micErrorText(err, t));
    }
  }

  function closeCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
    setCameraStarting(false);
  }

  function closeCaptured() {
    if (captured) URL.revokeObjectURL(captured.url);
    setCaptured(null);
  }

  async function openCamera() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(t('chat.cameraUnsupported'));
      return;
    }
    closeCamera();
    setCameraStarting(true);
    // Prefer the rear camera at the highest practical resolution, then fall back.
    const attempts: MediaStreamConstraints[] = [
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 2304 } }, audio: false },
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
      { video: { facingMode: { ideal: 'environment' } }, audio: false },
      { video: true, audio: false },
    ];
    let stream: MediaStream | null = null;
    let blocked = false;
    for (const constraints of attempts) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        const name = (err as { name?: string } | null)?.name || '';
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          blocked = true;
          break;
        }
      }
    }
    if (!stream) {
      setCameraStarting(false);
      setError(blocked ? t('chat.cameraDenied') : t('chat.cameraFailed'));
      return;
    }
    // Continuous autofocus and exposure when the device exposes them.
    const track = stream.getVideoTracks()[0];
    if (track && typeof track.getCapabilities === 'function' && typeof track.applyConstraints === 'function') {
      try {
        const caps = track.getCapabilities() as Record<string, unknown>;
        const focus = caps.focusMode as string[] | undefined;
        const exposure = caps.exposureMode as string[] | undefined;
        const advanced: Record<string, unknown>[] = [];
        if (Array.isArray(focus) && focus.includes('continuous')) advanced.push({ focusMode: 'continuous' });
        if (Array.isArray(exposure) && exposure.includes('continuous')) advanced.push({ exposureMode: 'continuous' });
        if (advanced.length) await track.applyConstraints({ advanced } as MediaTrackConstraints);
      } catch {
        /* optional camera enhancements are not supported everywhere */
      }
    }
    streamRef.current = stream;
    setCameraStarting(false);
    setCameraOpen(true);
  }

  async function capturePhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
    closeCamera();
    if (!blob) return;
    setCaptured({ blob, url: URL.createObjectURL(blob) });
  }

  async function useCapturedPhoto() {
    if (!captured) return;
    const file = new File([captured.blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
    closeCaptured();
    await addFiles([file]);
  }

  async function retakePhoto() {
    closeCaptured();
    await openCamera();
  }

  function stopStreaming() {
    abortRef.current?.abort();
    setSending(false);
    setStreamText('');
  }

  const placeholder =
    mode === 'image' ? t('chat.imagePrompt') : mode === 'music' ? t('chat.musicPrompt') : t('chat.placeholder');
  const isEmpty = messages.length === 0 && !loading && !streamText && !locked;
  const bg = parseBackground(app.user.background);
  const bgStyle = backgroundStyle(bg, app.theme === 'dark');
  const needle = findQuery.trim().toLowerCase();
  const matches = needle ? messages.filter((message) => message.content.toLowerCase().includes(needle)) : [];

  function jumpTo(index: number) {
    if (matches.length === 0) return;
    const bounded = ((index % matches.length) + matches.length) % matches.length;
    setFindIndex(bounded);
    setHighlightId(matches[bounded].id);
    document.getElementById(`msg-${matches[bounded].id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  async function submitUnlock(event: React.FormEvent) {
    event.preventDefault();
    if (!chatId) return;
    setUnlocking(true);
    setLockError(null);
    try {
      const result = await api.unlockChat(chatId, lockPassword);
      if (result.unlockToken) unlockStore.set(chatId, result.unlockToken);
      setChatMeta(result.chat);
      const data = await api.getChat(chatId, result.unlockToken || unlockStore.get(chatId));
      setMessages(data.messages);
      setLocked(false);
      setLockPassword('');
    } catch {
      setLockError(t('lock.wrong'));
    } finally {
      setUnlocking(false);
    }
  }

  return (
    <div className="chat-shell">
      {bgStyle && <div className="chat-bg" style={bgStyle} aria-hidden="true" />}

      <div className="chat-topbar">
        <div className="chat-topbar-main">
          <span className="chat-topbar-title">{chatMeta?.title || t('nav.chat')}</span>
          {chatMeta?.pinned && <span className="chip">{t('menu.pinnedChip')}</span>}
          {chatMeta?.locked && <span className="chip">{t('menu.lockedChip')}</span>}
        </div>
        <div className="chat-topbar-actions">
          <button className="btn-icon" aria-label={t('bg.title')} title={t('bg.title')} onClick={() => setBgOpen(true)}>
            <I.IconImage size={17} />
          </button>
          <button
            className={`btn-icon ${voiceOn ? 'active' : ''}`}
            aria-label={t('voice.title')}
            aria-pressed={voiceOn}
            title={voiceOn ? t('voice.conversationOn') : t('voice.conversation')}
            onClick={() => {
              const next = !voiceOn;
              setVoiceOn(next);
              if (!next) speech.stop();
            }}
          >
            <I.IconVolume size={17} />
          </button>
          <ChatMenu
            chat={chatMeta}
            onChanged={(next) => {
              setChatMeta(next);
              void app.refreshChats();
            }}
            onArchived={() => {
              void app.refreshChats();
              app.newChat();
            }}
            onDeleted={() => {
              void app.refreshChats();
              app.newChat();
            }}
            onFind={() => setFindOpen(true)}
          />
        </div>
      </div>

      <div className="chat-scroll">
        <div className="chat-thread">
          {locked && (
            <form className="lock-gate" onSubmit={submitUnlock}>
              <div className="lock-gate-icon"><LockGlyph /></div>
              <h2>{t('lock.lockedTitle')}</h2>
              <p className="muted">{t('lock.lockedHint')}</p>
              {lockError && <div className="banner error">{lockError}</div>}
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                placeholder={t('lock.password')}
                value={lockPassword}
                onChange={(event) => setLockPassword(event.target.value)}
              />
              <button className="btn btn-primary" type="submit" disabled={unlocking || lockPassword.length === 0}>
                {unlocking ? t('common.loading') : t('lock.open')}
              </button>
            </form>
          )}

          {loading && (
            <div className="empty">
              <span className="spinner" /> {t('common.loading')}
            </div>
          )}

          {isEmpty && (
            <div className="hero">
              <div className="hero-mark">S7</div>
              <h1>{t('chat.emptyTitle')}</h1>
              <p className="muted">{t('chat.emptySub')}</p>
              <div className="suggestion-grid">
                {SUGGESTIONS[app.uiLang].map((suggestion) => (
                  <button key={suggestion} className="suggestion" onClick={() => setInput(suggestion)}>
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((message, index) => (
            <div
              key={message.id}
              id={`msg-${message.id}`}
              className={`msg-anchor ${highlightId === message.id ? 'hl' : ''}`}
            >
              <MessageBubble
                message={message}
                onSpeak={speakAloud}
                onRegenerate={
                  mode === 'image' && message.role === 'assistant' && message.attachments?.some((item) => item.kind === 'image')
                    ? () => {
                        const prior = [...messages.slice(0, index)].reverse().find((item) => item.role === 'user' && item.content);
                        if (prior) void send(prior.content);
                      }
                    : undefined
                }
              />
            </div>
          ))}

          {streamText && (
            <div className="msg assistant">
              <div className="msg-avatar">S7</div>
              <div className="msg-body">
                <div className="msg-role">S7KGBT</div>
                <div className="prose">{streamText}</div>
                <span className="caret" />
              </div>
            </div>
          )}

          {sending && !streamText && (
            <div className="msg assistant">
              <div className="msg-avatar">S7</div>
              <div className="msg-body">
                <div className="msg-role">S7KGBT</div>
                <div className="typing">
                  <span />
                  <span />
                  <span />
                </div>
                <div className="muted">
                  {mode === 'image' ? t('chat.generatingImage') : mode === 'music' ? t('chat.generatingMusic') : t('chat.thinking')}
                </div>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {findOpen && (
        <div className="find-bar">
          <input
            className="input find-input"
            autoFocus
            value={findQuery}
            placeholder={t('find.placeholder')}
            aria-label={t('menu.find')}
            onChange={(event) => {
              setFindQuery(event.target.value);
              setFindIndex(0);
              setHighlightId(null);
            }}
          />
          <span className="find-count">
            {needle ? (matches.length ? `${findIndex + 1}/${matches.length}` : t('find.none')) : ''}
          </span>
          <button className="btn-icon" aria-label={t('find.prev')} onClick={() => jumpTo(findIndex - 1)} disabled={!matches.length}>
            ↑
          </button>
          <button className="btn-icon" aria-label={t('find.next')} onClick={() => jumpTo(findIndex + 1)} disabled={!matches.length}>
            ↓
          </button>
          <button className="btn-icon" aria-label={t('find.close')} onClick={() => setFindOpen(false)}>
            <I.IconX size={14} />
          </button>
        </div>
      )}

      {(speech.speaking || speech.canReplay) && (
        <div className="voice-bar">
          <span className="voice-bar-label">
            {speech.state === 'loading' ? t('voice.loading') : t('voice.title')}
          </span>
          <div className="voice-bar-actions">
            {speech.state === 'playing' && (
              <button className="btn ghost" onClick={speech.pause}>{t('voice.pause')}</button>
            )}
            {(speech.state === 'paused' || speech.state === 'loading') && (
              <button className="btn ghost" onClick={speech.resume} disabled={speech.state === 'loading'}>
                {t('voice.resume')}
              </button>
            )}
            {speech.canReplay && (
              <button className="btn ghost" onClick={speech.replay}>{t('voice.replay')}</button>
            )}
            {speech.speaking && (
              <button className="btn ghost" onClick={speech.stop}>{t('voice.stop')}</button>
            )}
            <select
              className="select voice-rate"
              aria-label={t('voice.speed')}
              title={t('voice.speed')}
              value={rate}
              onChange={(event) => {
                const next = Number(event.target.value) as SpeechRate;
                setRate(next);
                setSpeechRate(next);
              }}
            >
              {SPEECH_RATES.map((value) => (
                <option key={value} value={value}>{value}x</option>
              ))}
            </select>
          </div>
        </div>
      )}

      <div className="composer-wrap">
        <div className="composer">
          {error && (
            <div className="banner error">
              <I.IconAlert size={15} /> <span>{error}</span>
              <button className="btn-icon" onClick={() => setError(null)} aria-label={t('common.close')}>
                <I.IconX size={14} />
              </button>
            </div>
          )}

          {busy && (
            <div className="banner">
              <span className="spinner" /> <span>{busy}</span>
            </div>
          )}

          {attachments.some((file) => file.kind === 'image') && (
            <div className="photo-preview-row">
              {attachments
                .filter((file) => file.kind === 'image')
                .map((file) => (
                  <div key={file.id} className="photo-thumb-wrap">
                    <img className="photo-thumb" src={file.url} alt={file.name} />
                    <div className="photo-thumb-actions">
                      <button
                        className="photo-action"
                        onClick={() => {
                          replacePhotoRef.current = true;
                          galleryRef.current?.click();
                        }}
                        aria-label={t('chat.replacePhoto')}
                        title={t('chat.replacePhoto')}
                      >
                        <I.IconImage size={14} /> {t('chat.replacePhoto')}
                      </button>
                      <button
                        className="photo-action"
                        onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== file.id))}
                        aria-label={t('chat.removePhoto')}
                        title={t('chat.removePhoto')}
                      >
                        <I.IconX size={14} /> {t('chat.removePhoto')}
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}

          {attachments.length > 0 && (
            <div className="attachment-bar">
              {attachments.map((file) => (
                <span key={file.id} className="attach-chip">
                  {file.kind === 'image' ? <I.IconImage size={14} /> : file.kind === 'audio' ? <I.IconMic size={14} /> : <I.IconFile size={14} />}
                  <span className="name">{file.name}</span>
                  <button
                    className="chip-x"
                    onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== file.id))}
                    aria-label={t('chat.remove')}
                  >
                    <I.IconX size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {recording && (
            <div className="banner recording">
              <span className="dot" /> {t('chat.recording')} · {t('chat.tapStop')}
            </div>
          )}

          <div className="composer-row">
            <textarea
              className="textarea"
              rows={1}
              value={input}
              placeholder={placeholder}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
            />
            <button
              className={`send-btn ${sending ? 'stop' : ''}`}
              onClick={() => (sending ? stopStreaming() : void send())}
              disabled={!sending && !input.trim() && attachments.length === 0}
              aria-label={sending ? t('chat.stop') : mode === 'image' ? t('chat.generateImage') : t('chat.send')}
              title={sending ? t('chat.stop') : mode === 'image' ? t('chat.generateImage') : t('chat.send')}
            >
              {sending ? <I.IconStop size={18} /> : <I.IconSend size={18} />}
            </button>
          </div>

          <div className="composer-bar">
            <div className="mode-switch" role="tablist">
              {(['chat', 'image', 'music'] as Mode[]).map((value) => (
                <button
                  key={value}
                  className={`mode-btn ${mode === value ? 'active' : ''}`}
                  onClick={() => setMode(value)}
                >
                  {value === 'chat' ? <I.IconChat size={14} /> : value === 'image' ? <I.IconImage size={14} /> : <I.IconMusic size={14} />}
                  {value === 'chat' ? t('chat.modeChat') : value === 'image' ? t('chat.modeImage') : t('chat.modeMusic')}
                </button>
              ))}
            </div>

            <div className="row">
              {mode === 'chat' && (
                <>
                  <button className="btn-icon" onClick={() => fileRef.current?.click()} aria-label={t('chat.attach')} title={t('chat.attach')}>
                    <I.IconPaperclip />
                  </button>
                  <button className="btn-icon" onClick={() => void openCamera()} aria-label={t('chat.camera')} title={t('chat.camera')}>
                    <I.IconCamera />
                  </button>
                  <button
                    className="btn-icon tool-labeled"
                    onClick={() => {
                      replacePhotoRef.current = attachments.some((file) => file.kind === 'image');
                      galleryRef.current?.click();
                    }}
                    aria-label={t('chat.gallery')}
                    title={t('chat.gallery')}
                  >
                    <I.IconImage size={16} />
                    <span className="tool-label">{t('chat.gallery')}</span>
                  </button>
                  <button
                    className={`btn-icon ${recording ? 'active' : ''}`}
                    onClick={() => void toggleRecording()}
                    aria-label={t('chat.mic')}
                    title={t('chat.mic')}
                  >
                    <I.IconMic />
                  </button>
                </>
              )}

              {mode === 'image' && (
                <>
                  <button
                    className="btn-icon"
                    onClick={() => fileRef.current?.click()}
                    aria-label={t('chat.attach')}
                    title={t('chat.attach')}
                  >
                    <I.IconImage />
                  </button>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: 1.25, opacity: 0.72 }}>
                    {attachments.some((file) => file.kind === 'image') ? t('chat.editHint') : t('chat.imagePrompt')}
                  </span>
                </>
              )}

              {mode === 'music' && (
                <select className="select" value={duration} onChange={(event) => setDuration(Number(event.target.value))}>
                  {[15, 30, 60, 90, 120, 180].map((value) => (
                    <option key={value} value={value}>
                      {value % 60 === 0 ? `${value / 60} ${t('chat.minutes')}` : `${value} ${t('chat.seconds')}`}
                    </option>
                  ))}
                </select>
              )}

              <button
                className={`mode-btn ${voiceOn ? 'active' : ''}`}
                onClick={() => setVoiceOn((prev) => !prev)}
                title={voiceOn ? t('chat.voiceOn') : t('chat.voiceOff')}
              >
                <I.IconVolume size={14} />
                {voiceOn ? t('chat.voiceOn') : t('chat.voiceOff')}
              </button>
              <select
                className="select voice-select"
                value={app.user.voice || ''}
                aria-label={t('voice.pick')}
                title={t('voice.pick')}
                onChange={(event) => void saveVoice(event.target.value)}
              >
                <option value="">{t('voice.device')}</option>
                {speech.voices.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}{option.engine === 'cloud' ? ` · ${t('voice.cloud')}` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <input
          ref={fileRef}
          type="file"
          className="sr-only"
          accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/markdown,text/csv,.docx,.doc"
          multiple
          onChange={(event) => {
            const files = Array.from(event.target.files || []);
            event.target.value = '';
            void addFiles(files);
          }}
        />
        <input
          ref={cameraFileRef}
          type="file"
          className="sr-only"
          accept="image/*"
          capture="environment"
          onChange={(event) => {
            const files = Array.from(event.target.files || []);
            event.target.value = '';
            void addFiles(files);
          }}
        />
        <input
          ref={galleryRef}
          type="file"
          className="sr-only"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            const files = Array.from(event.target.files || []);
            event.target.value = '';
            void pickImage(files);
          }}
        />
      </div>

      <BackgroundPicker
        open={bgOpen}
        onClose={() => setBgOpen(false)}
        raw={app.user.background || ''}
        onChange={() => undefined}
      />

      {cameraOpen && (
        <div className="modal-backdrop show" onClick={closeCamera}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <strong>{t('chat.cameraTitle')}</strong>
              <button className="btn-icon" onClick={closeCamera} aria-label={t('common.close')}>
                <I.IconX />
              </button>
            </div>
            <div className="camera-stage">
              {cameraStarting ? (
                <div className="empty"><span className="spinner" /> {t('chat.cameraStarting')}</div>
              ) : (
                <video ref={videoRef} playsInline muted autoPlay />
              )}
            </div>
            <div className="row">
              <button className="btn btn-primary" onClick={() => void capturePhoto()} disabled={cameraStarting}>
                <I.IconCamera size={16} /> {t('chat.capture')}
              </button>
              <button className="btn btn-ghost" onClick={closeCamera}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {captured && (
        <div className="modal-backdrop show" onClick={closeCaptured}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <strong>{t('chat.photo')}</strong>
              <button className="btn-icon" onClick={closeCaptured} aria-label={t('common.close')}>
                <I.IconX />
              </button>
            </div>
            <p className="muted">{t('chat.captureReview')}</p>
            <div className="camera-review">
              <img src={captured.url} alt={t('chat.photo')} />
            </div>
            <div className="row">
              <button className="btn btn-primary" onClick={() => void useCapturedPhoto()}>
                <I.IconCheck size={16} /> {t('chat.usePhoto')}
              </button>
              <button className="btn btn-ghost" onClick={() => void retakePhoto()}>
                <I.IconCamera size={16} /> {t('chat.retake')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
