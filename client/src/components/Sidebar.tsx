import { useApp } from '../context';
import type { View } from '../context';
import {
  IconChat,
  IconCompass,
  IconFolder,
  IconHistory,
  IconLibrary,
  IconLogout,
  IconPlus,
  IconSettings,
  IconSliders,
  IconUser,
  IconX,
} from './icons';

const NAV: { view: View; labelKey: string; Icon: typeof IconChat }[] = [
  { view: 'chat', labelKey: 'nav.chat', Icon: IconChat },
  { view: 'history', labelKey: 'nav.history', Icon: IconHistory },
  { view: 'library', labelKey: 'nav.library', Icon: IconLibrary },
  { view: 'projects', labelKey: 'nav.projects', Icon: IconFolder },
  { view: 'explore', labelKey: 'nav.explore', Icon: IconCompass },
  { view: 'customize', labelKey: 'nav.customize', Icon: IconSliders },
  { view: 'profile', labelKey: 'nav.profile', Icon: IconUser },
];

export default function Sidebar({ open, onClose, onSettings }: { open: boolean; onClose: () => void; onSettings: () => void }) {
  const app = useApp();
  const { t } = app;
  const initials = app.user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  return (
    <aside className={`sidebar ${open ? 'open' : ''}`} aria-hidden={!open && undefined}>
      <div className="sidebar-head">
        <div className="brand">
          <span className="brand-mark">S7</span>
          <div>
            <div className="brand-name">S7KGBT</div>
            <div className="brand-tag">{t('app.tagline')}</div>
          </div>
        </div>
        <button className="btn-icon" onClick={onClose} aria-label={t('common.close')}>
          <IconX />
        </button>
      </div>

      <div className="sidebar-body">
        <button
          className="btn btn-primary btn-block"
          onClick={() => {
            app.newChat(null);
            onClose();
          }}
        >
          <IconPlus size={16} /> {t('nav.newChat')}
        </button>

        <nav className="nav">
          {NAV.map(({ view, labelKey, Icon }) => (
            <button
              key={view}
              className={`nav-item ${app.view === view ? 'active' : ''}`}
              onClick={() => {
                app.go(view);
                onClose();
              }}
            >
              <Icon size={17} />
              <span>{t(labelKey)}</span>
            </button>
          ))}
          <button className="nav-item" onClick={onSettings}>
            <IconSettings size={17} />
            <span>{t('nav.settings')}</span>
          </button>
        </nav>

        {app.chats.length > 0 && (
          <div className="nav-section">
            <div className="sugg-head">{t('nav.recent')}</div>
            <div className="recent-list">
              {app.chats.slice(0, 8).map((chat) => (
                <button
                  key={chat.id}
                  className={`recent-item ${app.activeChatId === chat.id && app.view === 'chat' ? 'active' : ''}`}
                  onClick={() => {
                    app.openChat(chat.id, chat.projectId);
                    onClose();
                  }}
                  title={chat.title}
                >
                  {chat.title}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="sidebar-foot">
        <div className="user-chip">
          <span className="avatar">{initials || 'S7'}</span>
          <span className="user-meta">
            <span className="user-name">{app.user.name}</span>
            <span className="user-mail">{app.user.email}</span>
          </span>
        </div>
        <button
          className="btn-icon"
          aria-label={t('profile.signOut')}
          title={t('profile.signOut')}
          onClick={async () => {
            await app.signOut();
          }}
        >
          <IconLogout />
        </button>
      </div>
    </aside>
  );
}
