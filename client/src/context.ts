import { createContext, useContext } from 'react';
import type { Chat, Providers, User } from './api';
import type { Lang, TFunc, UiLang } from './i18n';

export type View = 'chat' | 'history' | 'library' | 'projects' | 'explore' | 'customize' | 'profile';

export interface AppContextValue {
  t: TFunc;
  lang: Lang;
  uiLang: UiLang;
  setLanguage: (lang: Lang) => void;
  theme: 'light' | 'dark';
  setTheme: (theme: 'light' | 'dark') => void;
  user: User;
  setUser: (user: User) => void;
  providers: Providers;
  refreshProviders: () => Promise<void>;
  chats: Chat[];
  refreshChats: () => Promise<void>;
  activeChatId: string | null;
  openChat: (id: string | null, projectId?: string | null) => void;
  newChat: (projectId?: string | null) => void;
  projectId: string | null;
  view: View;
  go: (view: View) => void;
  signOut: () => Promise<void>;
  startPrompt: (text: string) => void;
  toast: (message: string, kind?: 'error' | 'success') => void;
  errorText: (err: unknown) => string;
}

export const AppCtx = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error('AppCtx missing');
  return ctx;
}
