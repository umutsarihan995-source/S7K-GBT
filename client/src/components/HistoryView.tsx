import { useCallback, useEffect, useState } from 'react';
import { api, type Chat } from '../api';
import { useApp } from '../context';
import { IconArchive, IconChat, IconSearch, IconTrash } from './icons';

export default function HistoryView() {
  const app = useApp();
  const { t } = app;
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Chat[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(
    async (search: string, which: 'active' | 'archived') => {
      setLoading(true);
      try {
        const data = await api.chats({ archived: which === 'archived', q: search.trim() || undefined });
        setItems(data.chats);
      } catch (err) {
        setItems([]);
        app.toast(app.errorText(err), 'error');
      } finally {
        setLoading(false);
      }
    },
    [app],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void load(query, tab);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, tab, load]);

  async function toggleArchive(chat: Chat) {
    setBusyId(chat.id);
    try {
      await api.patchChat(chat.id, { archived: !chat.archived });
      setItems((prev) => prev.filter((item) => item.id !== chat.id));
      await app.refreshChats();
      app.toast(chat.archived ? t('history.unarchive') : t('history.archive'), 'success');
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(chat: Chat) {
    if (!window.confirm(t('history.deleteConfirm'))) return;
    setBusyId(chat.id);
    try {
      await api.deleteChat(chat.id);
      setItems((prev) => prev.filter((item) => item.id !== chat.id));
      await app.refreshChats();
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('history.title')}</h1>
          <p className="page-sub">{t('history.messages')}</p>
        </div>
        <button className="btn btn-primary" onClick={() => app.newChat()}>
          <IconChat size={16} /> {t('nav.newChat')}
        </button>
      </div>

      <div className="filter-row">
        <div className="tab-row">
          <button className={`chip ${tab === 'active' ? 'active' : ''}`} onClick={() => setTab('active')}>
            {t('history.active')}
          </button>
          <button className={`chip ${tab === 'archived' ? 'active' : ''}`} onClick={() => setTab('archived')}>
            {t('history.archived')}
          </button>
        </div>
        <label className="search-field">
          <IconSearch size={15} />
          <input
            className="input"
            value={query}
            placeholder={t('history.search')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>

      {loading && (
        <div className="empty">
          <span className="spinner" /> {t('common.loading')}
        </div>
      )}

      {!loading && items.length === 0 && (
        <div className="empty">
          <div className="empty-icon">
            <IconChat size={22} />
          </div>
          <p>{query ? t('history.noResults') : t('history.empty')}</p>
        </div>
      )}

      <div className="list-stack">
        {items.map((chat) => (
          <div key={chat.id} className="list-item">
            <button
              className="list-main"
              onClick={() => {
                app.openChat(chat.id, chat.projectId);
                app.go('chat');
              }}
            >
              <span className="list-title">{chat.title || t('chat.newChatTitle')}</span>
              <span className="list-meta">
                {new Date(chat.updatedAt).toLocaleString(app.uiLang)}
                {typeof chat.messageCount === 'number' ? ` · ${chat.messageCount} ${t('history.messages')}` : ''}
              </span>
            </button>
            <div className="list-actions">
              <button
                className="btn btn-sm btn-ghost"
                disabled={busyId === chat.id}
                onClick={() => void toggleArchive(chat)}
              >
                <IconArchive size={14} /> {chat.archived ? t('history.unarchive') : t('history.archive')}
              </button>
              <button className="btn btn-sm btn-danger" disabled={busyId === chat.id} onClick={() => void remove(chat)}>
                <IconTrash size={14} /> {t('history.delete')}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
