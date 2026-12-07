import { useCallback, useEffect, useState } from 'react';
import { api, type Project } from '../api';
import { useApp } from '../context';
import { IconChat, IconFolder, IconPlus, IconTrash } from './icons';

export default function ProjectsView() {
  const app = useApp();
  const { t } = app;
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [instructions, setInstructions] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.projects();
      setProjects(data.projects);
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [app]);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const data = await api.createProject({ name: name.trim(), instructions: instructions.trim() });
      setProjects((prev) => [data.project, ...prev]);
      setName('');
      setInstructions('');
      setCreating(false);
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove(project: Project) {
    if (!window.confirm(t('history.deleteConfirm'))) return;
    try {
      await api.deleteProject(project.id);
      setProjects((prev) => prev.filter((entry) => entry.id !== project.id));
      await app.refreshChats();
    } catch (err) {
      app.toast(app.errorText(err), 'error');
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('projects.title')}</h1>
          <p className="page-sub">{t('projects.instructionsHint')}</p>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating((prev) => !prev)}>
          <IconPlus size={16} /> {t('projects.new')}
        </button>
      </div>

      {creating && (
        <section className="card form-stack">
          <label className="field">
            <span className="label">{t('projects.name')}</span>
            <input className="input" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
          </label>
          <label className="field">
            <span className="label">{t('projects.instructions')}</span>
            <textarea
              className="textarea"
              rows={3}
              value={instructions}
              placeholder={t('projects.instructionsHint')}
              onChange={(event) => setInstructions(event.target.value)}
              maxLength={4000}
            />
          </label>
          <div className="row">
            <button className="btn btn-primary" disabled={saving || !name.trim()} onClick={() => void create()}>
              {saving ? <span className="spinner" /> : <IconPlus size={16} />} {t('projects.create')}
            </button>
            <button className="btn btn-ghost" onClick={() => setCreating(false)}>
              {t('common.cancel')}
            </button>
          </div>
        </section>
      )}

      {loading && (
        <div className="empty">
          <span className="spinner" /> {t('common.loading')}
        </div>
      )}

      {!loading && projects.length === 0 && !creating && (
        <div className="empty">
          <div className="empty-icon">
            <IconFolder size={22} />
          </div>
          <p>{t('projects.empty')}</p>
        </div>
      )}

      <div className="grid-cards">
        {projects.map((project) => (
          <article key={project.id} className="tile">
            <div className="tile-head">
              <span className="tile-title">{project.name}</span>
              <span className="badge">
                <IconChat size={12} /> {project.chatCount ?? 0} {t('projects.chats')}
              </span>
            </div>
            {project.instructions && <p className="tile-sub">{project.instructions}</p>}
            <div className="tile-actions">
              <button
                className="btn btn-sm btn-primary"
                onClick={() => {
                  app.newChat(project.id);
                  app.go('chat');
                }}
              >
                <IconChat size={14} /> {t('projects.open')}
              </button>
              <button className="btn btn-sm btn-danger" onClick={() => void remove(project)}>
                <IconTrash size={14} /> {t('common.delete')}
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
