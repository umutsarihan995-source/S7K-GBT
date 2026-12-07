import { useCallback, useEffect, useRef, useState } from 'react';
import { api, streamChat, type Message, type UploadedFile } from '../api';
import { useApp } from '../context';
import MessageBubble from './MessageBubble';
import * as I from './icons';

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
  const [duration, setDuration] = useState(15);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [playing, setPlaying] = useState(false);

  const activeId = useRef<string | null>(chatId);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraFileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sendRef = useRef<(text?: string) => void>(() => {});

  const speak = useCallback(
    async (text: string) => {
      const clean = text.replace(/```[\s\S]*?```/g, '').replace(/[*_#>`]/g, '').trim();
      if (!clean) return;
      try {
        const blob = await api.tts(clean.slice(0, 3500), app.user.voice || undefined);
        const url = URL.createObjectURL(blob);
        audioRef.current?.pause();
        const audio = new Audio(url);
        audioRef.current = audio;
        setPlaying(true);
        audio.onended = () => {
          setPlaying(false);
          URL.revokeObjectURL(url);
        };
        await audio.play();
      } catch {
        if ('speechSynthesis' in window) {
          const utterance = new SpeechSynthesisUtterance(clean.slice(0, 600));
          utterance.lang = app.uiLang === 'tr' ? 'tr-TR' : app.uiLang === 'de' ? 'de-DE' : 'en-US';
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(utterance);
        } else {
          app.toast(app.errorText(new Error('speech')), 'error');
        }
      }
    },
    [app],
  );

  useEffect(() => {
    activeId.current = chatId;
    if (!chatId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getChat(chatId)
      .then((data) => {
        if (!cancelled) setMessages(data.messages);
      })
      .catch((err) => {
        if (!cancelled) setError(app.errorText(err));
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
      audioRef.current?.pause();
      abortRef.current?.abort();
    },
    [],
  );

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
              if (voiceOn) void speak(payload.message.content);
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
    } catch {
      setError(t('chat.micDenied'));
    }
  }

  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraFileRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      }, 60);
    } catch {
      setError(t('chat.cameraDenied'));
      cameraFileRef.current?.click();
    }
  }

  function closeCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
  }

  async function capturePhoto() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    closeCamera();
    if (blob) await addFiles([new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' })]);
  }

  function stopStreaming() {
    abortRef.current?.abort();
    setSending(false);
    setStreamText('');
  }

  const placeholder =
    mode === 'image' ? t('chat.imagePrompt') : mode === 'music' ? t('chat.musicPrompt') : t('chat.placeholder');
  const isEmpty = messages.length === 0 && !loading && !streamText;

  return (
    <div className="chat-shell">
      <div className="chat-scroll">
        <div className="chat-thread">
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

          {messages.map((message) => (
            <MessageBubble key={message.id} message={message} onSpeak={speak} />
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
              aria-label={sending ? t('chat.stop') : t('chat.send')}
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
                <select className="select" value={imageSize} onChange={(event) => setImageSize(event.target.value)}>
                  <option value="1024x1024">{t('chat.square')}</option>
                  <option value="1024x1536">{t('chat.portrait')}</option>
                  <option value="1536x1024">{t('chat.landscape')}</option>
                </select>
              )}

              {mode === 'music' && (
                <select className="select" value={duration} onChange={(event) => setDuration(Number(event.target.value))}>
                  {[10, 15, 20, 30].map((value) => (
                    <option key={value} value={value}>
                      {value} {t('chat.seconds')}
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
              {playing && <span className="badge ok">{t('chat.speak')}</span>}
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
      </div>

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
              <video ref={videoRef} playsInline muted />
            </div>
            <div className="row">
              <button className="btn btn-primary" onClick={() => void capturePhoto()}>
                <I.IconCamera size={16} /> {t('chat.capture')}
              </button>
              <button className="btn btn-ghost" onClick={closeCamera}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
