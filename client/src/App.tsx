import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, type Chat, type Providers, type User } from './api';
import { AppCtx, type AppContextValue, type View } from './context';
import { detectBrowserLang, makeT, resolveUiLang, type Lang } from './i18n';
import AuthScreen from './components/AuthScreen';
import Sidebar from './components/Sidebar';
import ChatView from './components/ChatView';
import HistoryView from './components/HistoryView';
import LibraryView from './components/LibraryView';
import ProjectsView from './components/ProjectsView';
import ExploreView from './components/ExploreView';
import CustomizeView from './components/CustomizeView';
import ProfileView from './components/ProfileView';
import SettingsModal from './components/SettingsModal';
import { IconMenu, IconMoon, IconSettings, IconSun } from './components/icons';

const EMPTY_PROVIDERS: Providers = {
  groq: false,
  image: false,
  music: false,
  models: { chat: '—', vision: '—', transcription: '—', speech: '—', image: '—', music: '—' },
};

const VIEW_TITLE: Record<View, string> = {
  chat: 'nav.chat',
  history: 'nav.history',
  library: 'nav.library',
  projects: 'nav.projects',
  explore: 'nav.explore',
  customize: 'nav.customize',
  profile: 'nav.profile',
};

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUserState] = useState<User | null>(null);
  const [providers, setProviders] = useState<Providers>(EMPTY_PROVIDERS);
  const [chats, setChats] = useState<Chat[]>([]);
  const [view, setView] = useState<View>('chat');
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; message: string; kind: 'error' | 'success' } | null>(null);

  const uiLang = useMemo(() => (user ? resolveUiLang(user.language) : detectBrowserLang()), [user]);
  const t = useMemo(() => makeT(uiLang), [uiLang]);
  const lang: Lang = user?.language ?? 'auto';
  const theme = user?.theme ?? 'light';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = uiLang;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0d10' : '#ffffff');
  }, [theme, uiLang]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshChats = useCallback(async () => {
    try {
      const data = await api.chats();
      setChats(data.chats);
    } catch {
      setChats([]);
    }
  }, []);

  const refreshProviders = useCallback(async () => {
    try {
      const data = await api.config();
      setProviders(data.providers);
    } catch {
      setProviders(EMPTY_PROVIDERS);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((data) => {
        if (!cancelled) setUserState(data.user);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    void refreshChats();
    void refreshProviders();
  }, [user, refreshChats, refreshProviders]);

  const setUser = useCallback((next: User) => setUserState(next), []);

  const errorText = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError) {
        const key = `err.${err.code}`;
        const translated = t(key);
        if (translated !== key) return translated;
        return err.message;
      }
      return t('err.generic');
    },
    [t],
  );

  const notify = useCallback((message: string, kind: 'error' | 'success' = 'error') => {
    setToast({ id: Date.now(), message, kind });
  }, []);

  const go = useCallback((next: View) => {
    setView(next);
    setSidebarOpen(false);
  }, []);

  const openChat = useCallback(
    (id: string | null, nextProjectId?: string | null) => {
      setActiveChatId(id);
      if (nextProjectId !== undefined) setProjectId(nextProjectId);
      setView('chat');
      setSidebarOpen(false);
    },
    [],
  );

  const newChat = useCallback(
    (nextProjectId?: string | null) => {
      setActiveChatId(null);
      setProjectId(nextProjectId ?? null);
      setView('chat');
      setSidebarOpen(false);
    },
    [],
  );

  const setLanguage = useCallback(
    async (next: Lang) => {
      if (!user) return;
      setUserState({ ...user, language: next });
      try {
        const data = await api.updateMe({ language: next });
        setUserState(data.user);
      } catch (err) {
        notify(errorText(err));
      }
    },
    [user, notify, errorText],
  );

  const setTheme = useCallback(
    async (next: 'light' | 'dark') => {
      if (!user) return;
      setUserState({ ...user, theme: next });
      try {
        const data = await api.updateMe({ theme: next });
        setUserState(data.user);
      } catch (err) {
        notify(errorText(err));
      }
    },
    [user, notify, errorText],
  );

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* session may already be gone */
    }
    setUserState(null);
    setChats([]);
    setActiveChatId(null);
    setView('chat');
  }, []);

  const startPrompt = useCallback((text: string) => {
    setActiveChatId(null);
    setPrompt(text);
  }, []);

  const ctx: AppContextValue = useMemo(
    () => ({
      t,
      lang,
      uiLang,
      setLanguage,
      theme,
      setTheme,
      user: user as User,
      setUser,
      providers,
      refreshProviders,
      chats,
      refreshChats,
      activeChatId,
      openChat,
      newChat,
      projectId,
      view,
      go,
      signOut,
      startPrompt,
      toast: notify,
      errorText,
    }),
    [
      t,
      lang,
      uiLang,
      setLanguage,
      theme,
      setTheme,
      user,
      setUser,
      providers,
      refreshProviders,
      chats,
      refreshChats,
      activeChatId,
      openChat,
      newChat,
      projectId,
      view,
      go,
      signOut,
      startPrompt,
      notify,
      errorText,
    ],
  );

  if (booting) {
    return (
      <div className="splash">
        <div className="brand-mark">S7</div>
        <span className="spinner" />
      </div>
    );
  }

  if (!user) {
    return (
      <AppCtx.Provider value={ctx}>
        <AuthScreen onAuthed={setUserState} />
      </AppCtx.Provider>
    );
  }

  const initials = user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} onSettings={() => setSettingsOpen(true)} />
        {sidebarOpen && <div className="sidebar-scrim" onClick={() => setSidebarOpen(false)} />}

        <main className="main">
          <header className="topbar">
            <button
              className="btn-icon menu-toggle"
              onClick={() => setSidebarOpen(true)}
              aria-label={t('nav.chat')}
            >
              <IconMenu />
            </button>
            <div className="topbar-title">{t(VIEW_TITLE[view])}</div>
            <div className="row">
              <button
                className="btn-icon"
                onClick={() => void setTheme(theme === 'dark' ? 'light' : 'dark')}
                aria-label={t('customize.theme')}
                title={t('customize.theme')}
              >
                {theme === 'dark' ? <IconSun /> : <IconMoon />}
              </button>
              <button
                className="btn-icon"
                onClick={() => setSettingsOpen(true)}
                aria-label={t('nav.settings')}
                title={t('nav.settings')}
              >
                <IconSettings />
              </button>
              <button className="avatar" onClick={() => go('profile')} aria-label={t('nav.profile')}>
                {initials || 'S7'}
              </button>
            </div>
          </header>

          {view === 'chat' && (
            <ChatView
              key={`${activeChatId ?? 'new'}-${projectId ?? 'none'}`}
              chatId={activeChatId}
              projectId={projectId}
              initialPrompt={prompt}
              onPromptUsed={() => setPrompt(null)}
            />
          )}
          {view === 'history' && <HistoryView />}
          {view === 'library' && <LibraryView />}
          {view === 'projects' && <ProjectsView />}
          {view === 'explore' && <ExploreView />}
          {view === 'customize' && <CustomizeView />}
          {view === 'profile' && <ProfileView />}
        </main>

        {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}

        {toast && (
          <div className="toast-wrap">
            <div className={`toast ${toast.kind}`}>{toast.message}</div>
          </div>
        )}
      </div>
    </AppCtx.Provider>
  );
}
