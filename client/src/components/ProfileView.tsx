import { useState } from 'react';
import { api } from '../api';
import { useApp } from '../context';
import { IconCheck, IconLogout, IconTrash, IconUser } from './icons';

export default function ProfileView() {
  const app = useApp();
  const { t } = app;
  const [name, setName] = useState(app.user.name);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [saving, setSaving] = useState(false);
  const [changing, setChanging] = useState(false);

  async function saveProfile() {
    setSaving(true);
    try {
      const data = await api.updateMe({ name: name.trim() });
      app.setUser(data.user);
      app.toast(t('profile.saved'), 'success');
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function changePassword() {
    if (next.length < 8) {
      app.toast(t('auth.passwordHint'), 'error');
      return;
    }
    setChanging(true);
    try {
      await api.changePassword({ current, next });
      setCurrent('');
      setNext('');
      app.toast(t('profile.passwordChanged'), 'success');
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    } finally {
      setChanging(false);
    }
  }

  async function deleteAccount() {
    if (!window.confirm(t('profile.deleteConfirm'))) return;
    try {
      await api.deleteAccount();
      await app.signOut();
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    }
  }

  const initials = app.user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  return (
    <div className="page">
      <div className="page-head">
        <div className="row">
          <div className="avatar" style={{ width: 52, height: 52, fontSize: 18 }}>
            {initials || <IconUser size={20} />}
          </div>
          <div>
            <h1 className="page-title">{app.user.name}</h1>
            <p className="page-sub">{app.user.email}</p>
          </div>
        </div>
      </div>

      <section className="card form-stack">
        <label className="field">
          <span className="label">{t('profile.name')}</span>
          <input className="input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span className="label">{t('profile.email')}</span>
          <input className="input" value={app.user.email} readOnly disabled />
        </label>
        <p className="muted">
          {t('profile.memberSince')}: {new Date(app.user.createdAt).toLocaleDateString(app.uiLang)}
        </p>
        <div className="row">
          <button className="btn btn-primary" disabled={saving || !name.trim()} onClick={() => void saveProfile()}>
            {saving ? <span className="spinner" /> : <IconCheck size={16} />} {t('profile.update')}
          </button>
        </div>
      </section>

      <section className="card form-stack">
        <span className="label">{t('profile.password')}</span>
        <div className="field-row">
          <label className="field">
            <span className="label">{t('profile.currentPassword')}</span>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="label">{t('profile.newPassword')}</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(event) => setNext(event.target.value)}
            />
          </label>
        </div>
        <div className="row">
          <button
            className="btn btn-ghost"
            disabled={changing || !current || next.length < 8}
            onClick={() => void changePassword()}
          >
            {changing ? <span className="spinner" /> : null} {t('profile.update')}
          </button>
        </div>
      </section>

      <section className="danger-zone">
        <strong>{t('profile.signOut')}</strong>
        <div className="row">
          <button className="btn btn-ghost" onClick={() => void app.signOut()}>
            <IconLogout size={16} /> {t('profile.signOut')}
          </button>
          <button className="btn btn-danger" onClick={() => void deleteAccount()}>
            <IconTrash size={16} /> {t('profile.deleteAccount')}
          </button>
        </div>
      </section>
    </div>
  );
}
