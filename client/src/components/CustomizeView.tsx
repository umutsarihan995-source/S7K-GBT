import { useEffect, useMemo, useState } from 'react';
import { api, type VoiceCatalog } from '../api';
import { useApp } from '../context';
import { LANG_OPTIONS, VOICES } from '../i18n';
import { SPEECH_RATES, getSpeechRate, setSpeechRate, type SpeechRate, primeSpeechUnlock } from '../speech';
import { IconCheck, IconGlobe, IconMoon, IconSun, IconVolume } from './icons';

export default function CustomizeView() {
  const app = useApp();
  const { t, uiLang } = app;
  const [persona, setPersona] = useState(app.user.persona || '');
  const [catalog, setCatalog] = useState<VoiceCatalog | null>(null);
  const [voice, setVoice] = useState(app.user.voice || '');
  const [rate, setRate] = useState<SpeechRate>(getSpeechRate());
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .voices()
      .then((data) => {
        if (cancelled) return;
        setCatalog(data);
        // Keep a saved voice that still exists; otherwise use the provider default.
        const usable = data.available && data.voices.some((option) => option.id === data.defaultVoice);
        if (!app.user.voice && usable) setVoice(data.defaultVoice);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [app.user.voice]);

  const voicesForLang = useMemo(() => {
    const all = catalog?.available ? catalog.voices : [];
    const matching = all.filter((option) => (option.languages || ['en']).includes(uiLang));
    if (matching.length) return matching;
    // English voices can still read English; show them instead of an empty list.
    return all.filter((option) => (option.languages || ['en']).includes('en'));
  }, [catalog, uiLang]);

  const selectedVoice = voicesForLang.some((option) => option.id === voice) ? voice : '';

  async function save() {
    setSaving(true);
    try {
      const data = await api.updateMe({ persona: persona.trim(), voice: selectedVoice || VOICES[0] });
      app.setUser(data.user);
      setSpeechRate(rate);
      app.toast(t('customize.saved'), 'success');
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function preview(voiceId: string) {
    primeSpeechUnlock();
    setPreviewError(null);
    setPreviewing(voiceId);
    try {
      const blob = await api.previewVoice(voiceId, uiLang);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPreviewing(null);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPreviewing(null);
        setPreviewError(t('voice.failAudio'));
      };
      await audio.play();
    } catch (err) {
      setPreviewing(null);
      setPreviewError(app.errorText(err));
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

        <div className="field">
          <span className="label">{t('customize.voice')}</span>
          {voicesForLang.length === 0 ? (
            <p className="muted">
              {catalog?.hint || t('voice.noneForLang')}
            </p>
          ) : (
            <div className="voice-list" role="radiogroup" aria-label={t('customize.voice')}>
              {voicesForLang.map((option) => {
                const active = selectedVoice === option.id;
                return (
                  <div key={option.id} className={`voice-row ${active ? 'active' : ''}`}>
                    <button
                      className="voice-pick"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setVoice(option.id)}
                    >
                      <span className={`voice-dot ${active ? 'on' : ''}`} />
                      <span className="voice-meta">
                        <strong>
                          {option.label}
                          {option.gender ? ` · ${option.gender === 'male' ? t('voice.male') : t('voice.female')}` : ''}
                        </strong>
                        <small>
                          {option.tone ? t(`tone.${option.tone}`) : ''}
                          {option.provider ? ` · ${option.provider}` : ''}
                        </small>
                      </span>
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => void preview(option.id)}
                      disabled={previewing === option.id}
                      aria-label={`${t('voice.preview')}: ${option.label}`}
                      title={t('voice.preview')}
                    >
                      {previewing === option.id ? <span className="spinner" /> : <IconVolume size={14} />}
                      {previewing === option.id ? t('voice.previewing') : t('voice.preview')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {previewError && <p className="error-text">{previewError}</p>}
          <p className="muted">{t('customize.voiceHint')}</p>
          {catalog && !catalog.available && (
            <p className="muted">{t('voice.needGemini')}</p>
          )}
        </div>

        <div className="field">
          <span className="label">{t('voice.speed')}</span>
          <div className="row">
            {SPEECH_RATES.map((value) => (
              <button
                key={value}
                className={`chip ${rate === value ? 'active' : ''}`}
                onClick={() => {
                  setRate(value);
                  setSpeechRate(value);
                }}
              >
                {value}x
              </button>
            ))}
          </div>
        </div>

        <div className="row">
          <button className="btn btn-primary" disabled={saving} onClick={() => void save()}>
            {saving ? <span className="spinner" /> : <IconCheck size={16} />} {t('customize.save')}
          </button>
        </div>
      </section>
    </div>
  );
}
