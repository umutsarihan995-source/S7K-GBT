import { useEffect, useRef, useState } from 'react';
import { api, ApiError, type Chat, type ChatFile, type Project } from '../api';
import { useApp } from '../context';
import { unlockStore } from '../unlock';
import { canInstall, isStandalone, promptInstall } from '../pwa';

interface Props {
  chat: Chat | null;
  onChanged: (chat: Chat) => void;
  onArchived: () => void;
  onDeleted: () => void;
  onFind: () => void;
}

type Modal = null | 'share' | 'lock' | 'unlock' | 'removeLock' | 'project' | 'files' | 'delete' | 'install';

const Icon = ({ path }: { path: string }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
);

const ICONS = {
  share: 'M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M12 3v12M8 7l4-4 4 4',
  pin: 'M12 17v5M7 4h10l-1 6 3 3v2H5v-2l3-3-1-6z',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  project: 'M3 7h6l2 3h10v9H3z',
  files: 'M6 3h8l4 4v14H6zM14 3v4h4',
  find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5 21 21',
  install: 'M12 3v11M8 11l4 4 4-4M4 20h16',
  archive: 'M3 6h18v4H3zM5 10v10h14V10M9 14h6',
  trash: 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13',
  dots: 'M12 6.5h.01M12 12h.01M12 17.5h.01',
};

export default function ChatMenu({ chat, onChanged, onArchived, onDeleted, onFind }: Props) {
  const app = useApp();
  const { t } = app;
  const [open, setOpen] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [files, setFiles] = useState<ChatFile[] | null>(null);
  const [installable, setInstallable] = useState(canInstall());
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onInstallable = () => setInstallable(true);
    if (open) document.addEventListener('mousedown', onDocClick);
    window.addEventListener('s7-installable', onInstallable);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('s7-installable', onInstallable);
    };
  }, [open]);

  const needChat = (): Chat | null => {
    if (!chat) {
      app.toast(t('share.needChat'), 'error');
      setOpen(false);
      return null;
    }
    return chat;
  };

  const closeModal = () => {
    setModal(null);
    setPassword('');
    setConfirmPassword('');
    setModalError(null);
    setBusy(false);
  };

  async function doPin() {
    const target = needChat();
    if (!target) return;
    setOpen(false);
    try {
      const result = await api.pinChat(target.id, !target.pinned);
      onChanged(result.chat);
      app.toast(result.chat.pinned ? t('menu.pinnedToast') : t('menu.unpinnedToast'), 'success');
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    }
  }

  async function doShare() {
    const target = needChat();
    if (!target) return;
    setOpen(false);
    setBusy(true);
    setModal('share');
    try {
      const result = await api.shareChat(target.id);
      const url = `${window.location.origin}${result.path}`;
      setShareUrl(url);
      onChanged({ ...target, shareId: result.shareId });
      const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
      if (nav.share) {
        try {
          await nav.share({ title: target.title, url });
        } catch {
          /* user dismissed the native share sheet */
        }
      }
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : app.errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function doRevokeShare() {
    const target = needChat();
    if (!target) return;
    setBusy(true);
    try {
      await api.unshareChat(target.id);
      setShareUrl('');
      onChanged({ ...target, shareId: null });
      app.toast(t('share.revoked'), 'success');
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      app.toast(t('share.copied'), 'success');
    } catch {
      app.toast(shareUrl, 'success');
    }
  }

  async function openProjectPicker() {
    const target = needChat();
    if (!target) return;
    setOpen(false);
    setModal('project');
    setBusy(true);
    try {
      const data = await api.projects();
      setProjects(data.projects);
    } catch (err) {
      setModalError(app.errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function assignProject(projectId: string | null) {
    const target = needChat();
    if (!target) return;
    setBusy(true);
    try {
      await api.patchChat(target.id, { projectId } as { projectId: string | null });
      onChanged({ ...target, projectId });
      app.toast(projectId ? t('project.added') : t('project.removed'), 'success');
      closeModal();
    } catch (err) {
      setModalError(app.errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function openFiles() {
    const target = needChat();
    if (!target) return;
    setOpen(false);
    setModal('files');
    setBusy(true);
    setFiles(null);
    try {
      const data = await api.chatFiles(target.id);
      setFiles(data.files);
    } catch (err) {
      setModalError(app.errorText(err));
      setFiles([]);
    } finally {
      setBusy(false);
    }
  }

  async function doArchive() {
    const target = needChat();
    if (!target) return;
    setOpen(false);
    try {
      await api.patchChat(target.id, { archived: true });
      app.toast(t('archive.done'), 'success');
      onArchived();
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    }
  }

  async function doDelete() {
    const target = needChat();
    if (!target) return;
    setBusy(true);
    try {
      await api.deleteChat(target.id);
      unlockStore.clear(target.id);
      closeModal();
      app.toast(t('delete.done'), 'success');
      onDeleted();
    } catch (err) {
      setModalError(app.errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitLock(event: React.FormEvent) {
    event.preventDefault();
    const target = chat;
    if (!target) return;
    if (password.length < 4) {
      setModalError(t('lock.weak'));
      return;
    }
    if (password !== confirmPassword) {
      setModalError(t('lock.mismatch'));
      return;
    }
    setBusy(true);
    setModalError(null);
    try {
      const result = await api.lockChat(target.id, password);
      unlockStore.set(target.id, result.unlockToken);
      onChanged(result.chat);
      closeModal();
      app.toast(t('lock.done'), 'success');
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : app.errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitUnlock(event: React.FormEvent) {
    event.preventDefault();
    const target = chat;
    if (!target) return;
    setBusy(true);
    setModalError(null);
    try {
      const result = await api.unlockChat(target.id, password);
      if (result.unlockToken) unlockStore.set(target.id, result.unlockToken);
      onChanged(result.chat);
      closeModal();
      app.toast(t('lock.removed'), 'success');
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : app.errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function doInstall() {
    setOpen(false);
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      app.toast(t('install.done'), 'success');
      closeModal();
      return;
    }
    setModal('install');
  }

  const disabled = !chat;

  return (
    <div className="chat-menu" ref={wrapRef}>
      <button
        className="btn-icon chat-menu-trigger"
        aria-label={t('menu.title')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon path={ICONS.dots} />
      </button>

      {open && (
        <div className="chat-menu-sheet" role="menu">
          <button role="menuitem" disabled={disabled} onClick={() => void doShare()}>
            <Icon path={ICONS.share} /> {t('menu.share')}
          </button>
          <button role="menuitem" disabled={disabled} onClick={() => void doPin()}>
            <Icon path={ICONS.pin} /> {chat?.pinned ? t('menu.unpin') : t('menu.pin')}
          </button>
          <button
            role="menuitem"
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              setModal(chat?.locked ? 'removeLock' : 'lock');
            }}
          >
            <Icon path={ICONS.lock} /> {chat?.locked ? t('menu.unlock') : t('menu.lock')}
          </button>
          <button role="menuitem" disabled={disabled} onClick={() => void openProjectPicker()}>
            <Icon path={ICONS.project} /> {t('menu.project')}
          </button>
          <button role="menuitem" disabled={disabled} onClick={() => void openFiles()}>
            <Icon path={ICONS.files} /> {t('menu.files')}
          </button>
          <button
            role="menuitem"
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              onFind();
            }}
          >
            <Icon path={ICONS.find} /> {t('menu.find')}
          </button>
          <button role="menuitem" onClick={() => void doInstall()}>
            <Icon path={ICONS.install} /> {t('menu.install')}
          </button>
          <button role="menuitem" disabled={disabled} onClick={() => void doArchive()}>
            <Icon path={ICONS.archive} /> {t('menu.archive')}
          </button>
          <button
            role="menuitem"
            className="danger"
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              setModal('delete');
            }}
          >
            <Icon path={ICONS.trash} /> {t('menu.delete')}
          </button>
        </div>
      )}

      {modal === 'share' && (
        <div className="modal-backdrop show" onClick={closeModal}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h3>{t('share.title')}</h3>
              <button className="btn-icon" onClick={closeModal} aria-label={t('common.close')}>
                <Icon path="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
            <p className="muted">{t('share.hint')}</p>
            {modalError && <div className="banner error">{modalError}</div>}
            {busy && !shareUrl && <div className="banner"><span className="spinner" /> {t('common.loading')}</div>}
            {shareUrl && (
              <>
                <input className="input" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} />
                <div className="row">
                  <button className="btn" onClick={() => void copyShare()}>
                    {t('share.copy')}
                  </button>
                  <button className="btn ghost" onClick={() => void doRevokeShare()} disabled={busy}>
                    {t('share.revoke')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {modal === 'lock' && (
        <div className="modal-backdrop show" onClick={closeModal}>
          <form className="modal" onSubmit={submitLock} onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h3>{t('lock.setTitle')}</h3>
              <button type="button" className="btn-icon" onClick={closeModal} aria-label={t('common.close')}>
                <Icon path="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
            <p className="muted">{t('lock.setHint')}</p>
            {modalError && <div className="banner error">{modalError}</div>}
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              placeholder={t('lock.password')}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              placeholder={t('lock.repeat')}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
            <div className="row">
              <button className="btn" type="submit" disabled={busy}>
                {t('lock.confirm')}
              </button>
              <button className="btn ghost" type="button" onClick={closeModal}>
                {t('delete.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {modal === 'removeLock' && (
        <div className="modal-backdrop show" onClick={closeModal}>
          <form className="modal" onSubmit={submitUnlock} onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h3>{t('lock.removeTitle')}</h3>
              <button type="button" className="btn-icon" onClick={closeModal} aria-label={t('common.close')}>
                <Icon path="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
            <p className="muted">{t('lock.removeHint')}</p>
            {modalError && <div className="banner error">{modalError}</div>}
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              placeholder={t('lock.password')}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <div className="row">
              <button className="btn" type="submit" disabled={busy}>
                {t('lock.remove')}
              </button>
              <button className="btn ghost" type="button" onClick={closeModal}>
                {t('delete.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {modal === 'project' && (
        <div className="modal-backdrop show" onClick={closeModal}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h3>{t('project.title')}</h3>
              <button className="btn-icon" onClick={closeModal} aria-label={t('common.close')}>
                <Icon path="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
            {modalError && <div className="banner error">{modalError}</div>}
            {busy && <div className="banner"><span className="spinner" /> {t('common.loading')}</div>}
            <div className="pick-list">
              {projects.length === 0 && !busy && <p className="muted">{t('project.empty')}</p>}
              {projects.map((project) => (
                <button
                  key={project.id}
                  className={`pick-row ${chat?.projectId === project.id ? 'active' : ''}`}
                  onClick={() => void assignProject(project.id)}
                  disabled={busy}
                >
                  <span>{project.name}</span>
                  {chat?.projectId === project.id && <span className="chip">{t('project.current')}</span>}
                </button>
              ))}
              {chat?.projectId && (
                <button className="pick-row danger" onClick={() => void assignProject(null)} disabled={busy}>
                  {t('project.remove')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {modal === 'files' && (
        <div className="modal-backdrop show" onClick={closeModal}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h3>{t('files.title')}</h3>
              <button className="btn-icon" onClick={closeModal} aria-label={t('common.close')}>
                <Icon path="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
            {busy && <div className="banner"><span className="spinner" /> {t('common.loading')}</div>}
            {files && files.length === 0 && <p className="muted">{t('files.empty')}</p>}
            <div className="pick-list">
              {(files || []).map((file) => (
                <a key={file.id} className="pick-row" href={file.url} target="_blank" rel="noreferrer">
                  <span className="file-name">{file.name}</span>
                  <span className="chip">{file.kind}</span>
                </a>
              ))}
            </div>
          </div>
        </div>
      )}

      {modal === 'delete' && (
        <div className="modal-backdrop show" onClick={closeModal}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h3>{t('delete.title')}</h3>
              <button className="btn-icon" onClick={closeModal} aria-label={t('common.close')}>
                <Icon path="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
            <p className="muted">{t('delete.hint')}</p>
            {modalError && <div className="banner error">{modalError}</div>}
            <div className="row">
              <button className="btn danger" onClick={() => void doDelete()} disabled={busy}>
                {t('delete.confirm')}
              </button>
              <button className="btn ghost" onClick={closeModal}>
                {t('delete.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === 'install' && (
        <div className="modal-backdrop show" onClick={closeModal}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h3>{t('menu.install')}</h3>
              <button className="btn-icon" onClick={closeModal} aria-label={t('common.close')}>
                <Icon path="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
            <p className="muted">
              {isStandalone() ? t('install.already') : installable ? t('install.unavailable') : t('install.hint')}
            </p>
            <div className="row">
              <button className="btn ghost" onClick={closeModal}>
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
