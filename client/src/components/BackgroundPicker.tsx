import { useRef, useState } from 'react';
import { api } from '../api';
import { useApp } from '../context';
import { PRESETS, parseBackground, serializeBackground, type Background } from '../background';

interface Props {
  open: boolean;
  onClose: () => void;
  raw: string;
  onChange: (raw: string) => void;
}

export default function BackgroundPicker({ open, onClose, raw, onChange }: Props) {
  const app = useApp();
  const { t } = app;
  const current = parseBackground(raw);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  async function save(next: Background) {
    setBusy(true);
    setError(null);
    try {
      const serialized = serializeBackground(next);
      await api.setBackground(serialized);
      onChange(serialized);
      app.setUser({ ...app.user, background: serialized });
      app.toast(next.kind === 'none' ? t('bg.removed') : t('bg.saved'), 'success');
    } catch (err) {
      setError(app.errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError(t('bg.onlyImages'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const uploaded = await api.uploadFile(file);
      await save({ kind: 'image', value: uploaded.url });
    } catch (err) {
      setError(app.errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop show" onClick={onClose}>
      <div className="modal bg-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h3>{t('bg.title')}</h3>
          <button className="btn-icon" onClick={onClose} aria-label={t('common.close')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <p className="muted">{t('bg.hint')}</p>
        {error && <div className="banner error">{error}</div>}
        {busy && <div className="banner"><span className="spinner" /> {t('bg.uploading')}</div>}

        <div className="bg-grid">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              className={`bg-swatch ${current.kind === 'preset' && current.value === preset.id ? 'active' : ''}`}
              style={{ backgroundImage: preset.css }}
              onClick={() => void save({ kind: 'preset', value: preset.id })}
              disabled={busy}
              aria-label={preset.label}
            >
              <span>{preset.label}</span>
            </button>
          ))}
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="visually-hidden"
          onChange={(event) => void upload(event.target.files?.[0])}
        />

        <div className="bg-actions">
          <button className="btn" onClick={() => inputRef.current?.click()} disabled={busy}>
            {t('bg.upload')}
          </button>
          <button className="btn ghost" onClick={() => void save({ kind: 'none' })} disabled={busy}>
            {t('bg.reset')}
          </button>
        </div>
        <p className="muted small">{t('bg.currentLabel')}: {current.kind === 'image' ? t('bg.photo') : current.kind === 'preset' ? current.value : t('bg.default')}</p>
      </div>
    </div>
  );
}
