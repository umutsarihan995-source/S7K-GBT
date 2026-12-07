import { useApp } from '../context';
import { LANG_OPTIONS } from '../i18n';
import { IconAlert, IconCheck, IconGlobe, IconKey, IconMoon, IconSun, IconX } from './icons';

export default function SettingsModal({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const { t } = app;
  const providers = app.providers;

  return (
    <div className="modal-backdrop show" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <strong>{t('settings.title')}</strong>
          <button className="btn-icon" onClick={onClose} aria-label={t('settings.close')}>
            <IconX />
          </button>
        </div>

        <div className="modal-body">
          <div className="field">
            <span className="label">{t('customize.theme')}</span>
            <div className="row">
              <button className={`chip ${app.theme === 'light' ? 'active' : ''}`} onClick={() => void app.setTheme('light')}>
                <IconSun size={14} /> {t('customize.light')}
              </button>
              <button className={`chip ${app.theme === 'dark' ? 'active' : ''}`} onClick={() => void app.setTheme('dark')}>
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
          </div>

          <div className="field">
            <span className="label">{t('settings.providers')}</span>
            <div>
              <div className="status-row">
                <span className="provider-name">
                  <IconKey size={15} /> {t('settings.groq')}
                </span>
                {providers?.groq ? (
                  <span className="badge ok">
                    <IconCheck size={12} /> {t('settings.connected')}
                  </span>
                ) : (
                  <span className="badge warn">
                    <IconAlert size={12} /> {t('settings.missing')}
                  </span>
                )}
              </div>
              <div className="status-row">
                <span className="provider-name">
                  <IconKey size={15} /> {t('settings.image')}
                </span>
                {providers?.image ? (
                  <span className="badge ok">
                    <IconCheck size={12} /> {t('settings.connected')}
                  </span>
                ) : (
                  <span className="badge warn">
                    <IconAlert size={12} /> {t('settings.missing')}
                  </span>
                )}
              </div>
              <div className="status-row">
                <span className="provider-name">
                  <IconKey size={15} /> {t('settings.music')}
                </span>
                {providers?.music ? (
                  <span className="badge ok">
                    <IconCheck size={12} /> {t('settings.connected')}
                  </span>
                ) : (
                  <span className="badge warn">
                    <IconAlert size={12} /> {t('settings.missing')}
                  </span>
                )}
              </div>
            </div>
            <p className="muted">{t('settings.keyHint')}</p>
            {providers && (
              <p className="mono">
                {t('settings.models')}: {providers.models.chat} · {providers.models.vision} · {providers.models.image} ·{' '}
                {providers.models.music}
              </p>
            )}
          </div>

          <div className="row">
            <button className="btn btn-primary" onClick={onClose}>
              {t('settings.close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
