import { useState } from 'react';
import { api } from '../api';
import { useApp } from '../context';
import { LANG_OPTIONS, VOICES } from '../i18n';
import { IconCheck, IconGlobe, IconMoon, IconSun } from './icons';

export default function CustomizeView() {
  const app = useApp();
  const { t } = app;
  const [persona, setPersona] = useState(app.user.persona || '');
  const [voice, setVoice] = useState(app.user.voice || VOICES[0]);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const data = await api.updateMe({ persona: persona.trim(), voice });
      app.setUser(data.user);
      app.toast(t('customize.saved'), 'success');
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('customize.title')}</h1>
          <p className="page-sub">{t('customize.sub')}</p>
        </div>
      </div>

      <section className="card form-stack">
        <div className="field">
          <span className="label">{t('customize.theme')}</span>
          <div className="row">
            <button
              className={`chip ${app.theme === 'light' ? 'active' : ''}`}
              onClick={() => void app.setTheme('light')}
            >
              <IconSun size={14} /> {t('customize.light')}
            </button>
            <button
              className={`chip ${app.theme === 'dark' ? 'active' : ''}`}
              onClick={() => void app.setTheme('dark')}
            >
              <IconMoon size={14} /> {t('customize.dark')}
            </button>
          </div>
        </div>

        <div className="field">
          <span className="label">{t('customize.language')}</span>
          <div className="row">
            {LANG_OPTIONS.map((option) => (
              <button
                key={option.value}
                className={`chip ${app.lang === option.value ? 'active' : ''}`}
                onClick={() => void app.setLanguage(option.value)}
              >
                {option.value === 'auto' ? <IconGlobe size={14} /> : null}
                {option.value === 'auto' ? t('customize.auto') : option.native}
                {app.lang === option.value ? <IconCheck size={13} /> : null}
              </button>
            ))}
          </div>
          <p className="muted">{t('customize.personaHint')}</p>
        </div>
      </section>

      <section className="card form-stack">
        <label className="field">
          <span className="label">{t('customize.persona')}</span>
          <textarea
            className="textarea"
            rows={5}
            maxLength={2000}
            value={persona}
            placeholder={t('customize.personaHint')}
            onChange={(event) => setPersona(event.target.value)}
          />
        </label>

        <label className="field">
          <span className="label">{t('customize.voice')}</span>
          <select className="select" value={voice} onChange={(event) => setVoice(event.target.value)}>
            {VOICES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <p className="muted">{t('customize.voiceHint')}</p>
        </label>

        <div className="row">
          <button className="btn btn-primary" disabled={saving} onClick={() => void save()}>
            {saving ? <span className="spinner" /> : <IconCheck size={16} />} {t('customize.save')}
          </button>
        </div>
      </section>
    </div>
  );
}
