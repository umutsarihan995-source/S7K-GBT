import { useCallback, useEffect, useState } from 'react';
import { api, type LibraryItem } from '../api';
import { useApp } from '../context';
import { IconDownload, IconFile, IconImage, IconMusic, IconTrash } from './icons';

type Filter = 'all' | 'image' | 'music' | 'document';

export default function LibraryView() {
  const app = useApp();
  const { t } = app;
  const [filter, setFilter] = useState<Filter>('all');
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (which: Filter) => {
      setLoading(true);
      try {
        const data = await api.library(which === 'all' ? undefined : which);
        setItems(data.items);
      } catch (err) {
        app.toast(app.errorText(err), 'error');
      } finally {
        setLoading(false);
      }
    },
    [app],
  );

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  async function remove(item: LibraryItem) {
    if (!window.confirm(t('history.deleteConfirm'))) return;
    try {
      await api.deleteLibraryItem(item.id);
      setItems((prev) => prev.filter((entry) => entry.id !== item.id));
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    }
  }

  const filters: { value: Filter; label: string }[] = [
    { value: 'all', label: t('library.all') },
    { value: 'image', label: t('library.images') },
    { value: 'music', label: t('library.music') },
    { value: 'document', label: t('library.documents') },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('library.title')}</h1>
          <p className="page-sub">{t('library.empty')}</p>
        </div>
      </div>

      <div className="filter-row">
        <div className="tab-row">
          {filters.map((entry) => (
            <button
              key={entry.value}
              className={`chip ${filter === entry.value ? 'active' : ''}`}
              onClick={() => setFilter(entry.value)}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="empty">
          <span className="spinner" /> {t('common.loading')}
        </div>
      )}

      {!loading && items.length === 0 && (
        <div className="empty">
          <div className="empty-icon">
            <IconImage size={22} />
          </div>
          <p>{t('library.empty')}</p>
        </div>
      )}

      <div className="grid-cards">
        {items.map((item) => (
          <article key={item.id} className="tile">
            <div className="tile-media">
              {item.kind === 'image' ? (
                <img src={item.url} alt={item.title} loading="lazy" />
              ) : item.kind === 'music' ? (
                <audio controls preload="none" src={item.url} />
              ) : (
                <IconFile size={28} />
              )}
            </div>
            <div className="tile-head">
              <span className="tile-title">{item.title}</span>
              <span className="badge">
                {item.kind === 'image' ? <IconImage size={12} /> : item.kind === 'music' ? <IconMusic size={12} /> : <IconFile size={12} />}
                {item.kind}
              </span>
            </div>
            {item.prompt && <p className="tile-sub">{item.prompt}</p>}
            <div className="tile-actions">
              <a className="btn btn-sm btn-ghost" href={item.url} download target="_blank" rel="noreferrer">
                <IconDownload size={14} /> {t('library.download')}
              </a>
              <button className="btn btn-sm btn-danger" onClick={() => void remove(item)}>
                <IconTrash size={14} /> {t('common.delete')}
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
