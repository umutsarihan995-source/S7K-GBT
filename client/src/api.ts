export type Lang = 'auto' | 'tr' | 'de' | 'en';
export type Theme = 'light' | 'dark';

export interface User {
  id: string;
  email: string;
  name: string;
  language: Lang;
  theme: Theme;
  persona: string;
  voice: string;
  background: string;
  createdAt: string;
}

export interface Providers {
  groq: boolean;
  image: boolean;
  music: boolean;
  models: {
    chat: string;
    vision: string;
    transcription: string;
    speech: string;
    image: string;
    music: string;
  };
}

export interface Attachment {
  id: string;
  kind: 'image' | 'document' | 'audio' | 'music';
  name: string;
  mime?: string;
  url: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments: Attachment[];
  model?: string | null;
  createdAt: string;
}

export interface Chat {
  id: string;
  title: string;
  projectId: string | null;
  archived: boolean;
  pinned: boolean;
  locked: boolean;
  shareId: string | null;
  createdAt: string;
  updatedAt: string;
  preview?: string;
  messageCount?: number;
}

export interface ChatFile {
  id: string;
  name: string;
  kind: string;
  mime: string;
  url: string;
  messageId: string;
  createdAt: string;
}

export interface VoiceOption {
  id: string;
  label: string;
  tone: string;
  gender: string;
  provider?: string;
  languages?: string[];
}

export interface VoiceCatalog {
  available: boolean;
  provider: string;
  model: string;
  defaultVoice: string;
  languages: string[];
  hint?: string;
  providers?: string[];
  voices: VoiceOption[];
}

export interface Project {
  id: string;
  name: string;
  instructions: string;
  chatCount?: number;
  createdAt: string;
}

export interface LibraryItem {
  id: string;
  kind: 'image' | 'music' | 'document';
  title: string;
  prompt: string;
  mime: string;
  meta: Record<string, unknown>;
  url: string;
  createdAt: string;
}

export interface UploadedFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: 'image' | 'document' | 'audio';
  chars: number;
  preview: string;
  url: string;
}

export class ApiError extends Error {
  code: string;
  status: number;
  payload: unknown;

  constructor(message: string, code: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.payload = payload;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      headers: {
        ...(isForm ? {} : { 'Content-Type': 'application/json' }),
        ...(init.headers || {}),
      },
    });
  } catch {
    throw new ApiError('Network error', 'network', 0);
  }
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new ApiError(
      (data as { message?: string })?.message || 'Request failed',
      (data as { error?: string })?.error || 'http_error',
      res.status,
      data,
    );
  }
  return data as T;
}

export interface ChatRequest {
  chatId?: string | null;
  message: string;
  mode: 'chat' | 'image' | 'music';
  language: Lang;
  attachments?: string[];
  projectId?: string | null;
  size?: string;
  duration?: number;
}

export interface ChatResponse {
  chatId: string;
  title: string;
  userMessage: Message;
  assistantMessage: Message;
}

export async function streamChat(
  body: ChatRequest,
  handlers: {
    onMeta?: (meta: { chatId: string; title: string; userMessage: Message; model: string }) => void;
    onDelta?: (text: string) => void;
    onDone?: (payload: { message: Message; title: string }) => void;
    onError?: (payload: { error: string; message: string }) => void;
  },
  signal?: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return;
    throw new ApiError('Network error', 'network', 0);
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => null);
    throw new ApiError(
      (data as { message?: string })?.message || 'Request failed',
      (data as { error?: string })?.error || 'http_error',
      res.status,
      data,
    );
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index: number;
    while ((index = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      const line = chunk.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      try {
        const evt = JSON.parse(line.slice(5).trim());
        if (evt.type === 'meta') handlers.onMeta?.(evt);
        else if (evt.type === 'delta') handlers.onDelta?.(evt.text || '');
        else if (evt.type === 'done') handlers.onDone?.(evt);
        else if (evt.type === 'error') handlers.onError?.(evt);
      } catch {
        /* ignore partial frames */
      }
    }
  }
}

export const api = {
  me: () => request<{ user: User }>('/api/auth/me'),
  register: (payload: { email: string; name: string; password: string; language: Lang; theme: Theme }) =>
    request<{ user: User }>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: { email: string; password: string }) =>
    request<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  updateMe: (payload: Partial<Pick<User, 'name' | 'language' | 'theme' | 'persona' | 'voice'>>) =>
    request<{ user: User }>('/api/auth/me', { method: 'PATCH', body: JSON.stringify(payload) }),
  changePassword: (payload: { current: string; next: string }) =>
    request<{ ok: boolean }>('/api/auth/password', { method: 'POST', body: JSON.stringify(payload) }),
  deleteAccount: () => request<{ ok: boolean }>('/api/auth/me', { method: 'DELETE' }),

  config: () => request<{ providers: Providers }>('/api/config'),

  chats: (params: { archived?: boolean; q?: string } = {}) => {
    const search = new URLSearchParams();
    if (params.archived) search.set('archived', '1');
    if (params.q) search.set('q', params.q);
    const qs = search.toString();
    return request<{ chats: Chat[] }>(`/api/chats${qs ? `?${qs}` : ''}`);
  },
  createChat: (payload: { title?: string; projectId?: string | null }) =>
    request<{ chat: Chat }>('/api/chats', { method: 'POST', body: JSON.stringify(payload) }),
  getChat: (chatId: string, unlockToken?: string | null) =>
    request<{ chat: Chat; messages: Message[] }>(
      `/api/chats/${chatId}`,
      unlockToken ? { headers: { 'x-chat-unlock': unlockToken } } : {},
    ),
  patchChat: (chatId: string, payload: { title?: string; archived?: boolean; projectId?: string | null }) =>
    request<{ chat: Chat }>(`/api/chats/${chatId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteChat: (chatId: string) => request<{ ok: boolean }>(`/api/chats/${chatId}`, { method: 'DELETE' }),

  pinChat: (chatId: string, pinned?: boolean) =>
    request<{ chat: Chat }>(`/api/chats/${chatId}/pin`, {
      method: 'POST',
      body: JSON.stringify(pinned === undefined ? {} : { pinned }),
    }),
  lockChat: (chatId: string, password: string) =>
    request<{ chat: Chat; unlockToken: string }>(`/api/chats/${chatId}/lock`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  unlockChat: (chatId: string, password: string) =>
    request<{ chat: Chat; unlockToken: string | null }>(`/api/chats/${chatId}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  removeLock: (chatId: string, password: string) =>
    request<{ chat: Chat }>(`/api/chats/${chatId}/lock/remove`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  shareChat: (chatId: string) =>
    request<{ shareId: string; path: string; messages: number }>(`/api/chats/${chatId}/share`, { method: 'POST' }),
  unshareChat: (chatId: string) => request<{ ok: boolean }>(`/api/chats/${chatId}/share`, { method: 'DELETE' }),
  chatFiles: (chatId: string) => request<{ files: ChatFile[] }>(`/api/chats/${chatId}/files`),
  setBackground: (background: string) =>
    request<{ background: string }>('/api/preferences/background', {
      method: 'PATCH',
      body: JSON.stringify({ background }),
    }),

  voices: () => request<VoiceCatalog>('/api/voice/voices'),

  projects: () => request<{ projects: Project[] }>('/api/projects'),
  createProject: (payload: { name: string; instructions?: string }) =>
    request<{ project: Project }>('/api/projects', { method: 'POST', body: JSON.stringify(payload) }),
  updateProject: (id: string, payload: { name?: string; instructions?: string }) =>
    request<{ project: Project }>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteProject: (id: string) => request<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),

  library: (kind?: string) =>
    request<{ items: LibraryItem[] }>(`/api/library${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`),
  deleteLibraryItem: (id: string) => request<{ ok: boolean }>(`/api/library/${id}`, { method: 'DELETE' }),

  uploadFile: async (file: File): Promise<UploadedFile> => {
    const form = new FormData();
    form.append('file', file);
    const data = await request<{ file: UploadedFile }>('/api/files', { method: 'POST', body: form });
    return data.file;
  },

  transcribe: async (blob: Blob, language?: string): Promise<{ text: string; language: string }> => {
    const form = new FormData();
    form.append('audio', blob, 'voice.webm');
    if (language && language !== 'auto') form.append('language', language);
    return request<{ text: string; language: string }>('/api/voice/transcribe', { method: 'POST', body: form });
  },

  /** Non-streaming path used for image and music generation. */
  sendMessage: (payload: ChatRequest) =>
    request<{ chatId: string; title: string; userMessage: Message; assistantMessage: Message }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  tts: async (text: string, voice?: string, language?: string): Promise<Blob> => {
    let res: Response;
    try {
      res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ text, voice, language }),
      });
    } catch {
      throw new ApiError('Network error', 'network', 0);
    }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new ApiError(
        (data as { message?: string })?.message || 'Speech failed',
        (data as { error?: string })?.error || 'speech_failed',
        res.status,
      );
    }
    return res.blob();
  },

  previewVoice: async (voice: string, language?: string): Promise<Blob> => {
    let res: Response;
    try {
      res = await fetch('/api/voice/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ voice, language }),
      });
    } catch {
      throw new ApiError('Network error', 'network', 0);
    }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new ApiError(
        (data as { message?: string })?.message || 'Voice preview failed',
        (data as { error?: string })?.error || 'speech_failed',
        res.status,
      );
    }
    return res.blob();
  },
};
