import { useState } from 'react';
import { api, ApiError, type User } from '../api';
import { useApp } from '../context';
import { resolveUiLang, type UiLang } from '../i18n';
import { IconCheck, IconGlobe, IconMoon, IconSun } from './icons';

export default function AuthScreen({ onAuthed }: { onAuthed: (user: User) => void }) {
  const app = useApp();
  const { t } = app;
  const [mode, setMode] = useState<'signin' | 'signup'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uiLangs: { value: UiLang; label: string }[] = [
    { value: 'tr', label: 'Türkçe' },
    { value: 'de', label: 'Deutsch' },
    { value: 'en', label: 'English' },
  ];

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result =
        mode === 'signup'
          ? await api.register({
              name,
              email,
              password,
              language: app.lang,
              theme: app.theme,
            })
          : await api.login({ email, password });
      onAuthed(result.user);
    } catch (err) {
      setError(err instanceof ApiError ? t(`err.${err.code}`) === `err.${err.code}` ? err.message : t(`err.${err.code}`) : t('auth.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <aside className="auth-aside">
        <div className="brand">
          <span className="brand-mark">S7</span>
          <div>
            <div className="brand-name">S7KGBT</div>
            <div className="brand-tag">{t('app.tagline')}</div>
          </div>
        </div>
        <h1>{t('auth.welcome')}</h1>
        <p className="muted">{t('auth.welcomeSub')}</p>
        <ul className="feature-list">
          <li className="feature">
            <IconCheck size={16} /> {t('chat.modeChat')} · Groq
          </li>
          <li className="feature">
            <IconCheck size={16} /> {t('chat.visionHint')}
          </li>
          <li className="feature">
            <IconCheck size={16} /> {t('chat.mic')} · {t('chat.voiceOn')}
          </li>
          <li className="feature">
            <IconCheck size={16} /> {t('chat.modeImage')} · {t('chat.modeMusic')}
          </li>
        </ul>
        <p className="auth-note">{t('auth.secure')}</p>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="row-between">
            <div className="tabs" role="tablist">
              <button
                type="button"
                className={`tab ${mode === 'signup' ? 'active' : ''}`}
                onClick={() => {
                  setMode('signup');
                  setError(null);
                }}
              >
                {t('auth.signUp')}
              </button>
              <button
                type="button"
                className={`tab ${mode === 'signin' ? 'active' : ''}`}
                onClick={() => {
                  setMode('signin');
                  setError(null);
                }}
              >
                {t('auth.signIn')}
              </button>
            </div>
            <button
              type="button"
              className="btn-icon"
              aria-label={t('customize.theme')}
              onClick={() => app.setTheme(app.theme === 'light' ? 'dark' : 'light')}
            >
              {app.theme === 'light' ? <IconMoon /> : <IconSun />}
            </button>
          </div>

          <form className="stack" onSubmit={submit}>
            {mode === 'signup' && (
              <label className="field">
                <span className="label">{t('auth.name')}</span>
                <input
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  required
                  minLength={2}
                />
              </label>
            )}
            <label className="field">
              <span className="label">{t('auth.email')}</span>
              <input
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </label>
            <label className="field">
              <span className="label">{t('auth.password')}</span>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                required
                minLength={8}
              />
              <span className="muted">{t('auth.passwordHint')}</span>
            </label>

            {mode === 'signup' && (
              <div className="field">
                <span className="label">
                  <IconGlobe size={14} /> {t('customize.language')}
                </span>
                <div className="row">
                  {uiLangs.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`btn btn-sm ${resolveUiLang(app.lang) === option.value ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => app.setLanguage(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`btn btn-sm ${app.lang === 'auto' ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => app.setLanguage('auto')}
                  >
                    {t('customize.auto')}
                  </button>
                </div>
              </div>
            )}

            {error && <div className="form-error">{error}</div>}

            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {busy ? t('common.loading') : mode === 'signup' ? t('auth.signUpCta') : t('auth.signInCta')}
            </button>
            <button
              className="auth-switch"
              type="button"
              onClick={() => {
                setMode(mode === 'signup' ? 'signin' : 'signup');
                setError(null);
              }}
            >
              {mode === 'signup' ? t('auth.toSignIn') : t('auth.toSignUp')}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
