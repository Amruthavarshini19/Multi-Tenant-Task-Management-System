import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { X, ArrowUp, ArrowDown, Trash2, Plus, Loader2 } from 'lucide-react';
import { ProjectFields } from './ProjectModal';
import { apiError } from './taskUi';

const CATEGORY_LABELS = { todo: 'Not started', in_progress: 'In progress', done: 'Done' };

/** Admin panel: project details, privacy, columns, archive and delete. */
const ProjectSettings = ({ project, onClose, onChanged, onDeleted }) => {
  const [details, setDetails] = useState(null);
  const [members, setMembers] = useState([]);
  const [columns, setColumns] = useState(project.columns);
  const [newCol, setNewCol] = useState({ name: '', category: 'in_progress' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmName, setConfirmName] = useState('');

  useEffect(() => {
    setDetails({ name: project.name, description: project.description, color: project.color,
      isPrivate: project.is_private, memberIds: project.members.map((m) => m.id) });
    setColumns(project.columns);
    axios.get('/api/users').then(({ data }) => setMembers(data)).catch(() => {});
  }, [project]);

  const run = async (key, fn, success) => {
    setBusy(key); setError(''); setNotice('');
    try {
      const result = await fn();
      if (result?.data?.columns) { onChanged(result.data); setColumns(result.data.columns); }
      if (success) setNotice(success);
      return result;
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy('');
    }
  };

  const base = `/api/projects/${project.id}`;
  const saveDetails = (e) => { e.preventDefault(); run('details', () => axios.patch(base, details), 'Saved.'); };
  const renameColumn = (c, name) => name.trim() && name !== c.name && run(`col-${c.id}`, () => axios.patch(`${base}/columns/${c.id}`, { name }));
  const setCategory = (c, category) => run(`col-${c.id}`, () => axios.patch(`${base}/columns/${c.id}`, { category }));
  const move = (i, dir) => {
    const ids = columns.map((c) => c.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    run('order', () => axios.put(`${base}/columns/order`, { columnIds: ids }));
  };
  const removeColumn = async (c) => {
    const others = columns.filter((x) => x.id !== c.id);
    const target = others[0];
    if (!window.confirm(`Delete the "${c.name}" column? Any tasks in it move to "${target.name}".`)) return;
    run(`col-${c.id}`, () => axios.delete(`${base}/columns/${c.id}`, { data: { moveTo: target.id } }));
  };
  const addColumn = (e) => {
    e.preventDefault();
    run('add', () => axios.post(`${base}/columns`, newCol)).then((r) => r && setNewCol({ name: '', category: 'in_progress' }));
  };
  const archive = () => window.confirm(`Archive ${project.name}? It disappears from the sidebar; nothing is deleted.`)
    && run('archive', () => axios.patch(base, { archived: true })).then((r) => r && onDeleted());
  const remove = (e) => {
    e.preventDefault();
    if (!window.confirm(`Permanently delete ${project.name} and all its tasks? This cannot be undone.`)) return;
    run('delete', () => axios.delete(base, { data: { confirmName } })).then((r) => r && onDeleted());
  };

  if (!details) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-background/60 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-label="Project settings" className="w-full max-w-lg h-full bg-background border-l border-border shadow-2xl flex flex-col">
        <div className="h-16 px-6 border-b border-border flex items-center justify-between shrink-0">
          <span className="font-bold">Project settings</span>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-secondary" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-6 space-y-8">
          {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}</div>}
          {notice && <div role="status" className="text-sm text-green-600 font-medium bg-green-500/10 p-3 rounded-lg">{notice}</div>}

          <form onSubmit={saveDetails} className="space-y-4">
            <ProjectFields value={details} onChange={setDetails} members={members} />
            <button disabled={busy === 'details'} className="h-10 px-5 rounded-xl bg-primary text-primary-foreground text-sm font-bold">
              {busy === 'details' ? 'Saving…' : 'Save details'}
            </button>
          </form>

          <section className="space-y-3">
            <h3 className="font-bold">Columns</h3>
            <p className="text-xs text-muted-foreground">The type decides how tasks in a column count on the dashboard and for due-date reminders.</p>
            <ul className="space-y-2">
              {columns.map((c, i) => (
                <li key={c.id} className="flex items-center gap-2">
                  <input aria-label={`Name of column ${c.name}`} defaultValue={c.name} maxLength={40}
                    onBlur={(e) => renameColumn(c, e.target.value)}
                    className="flex-1 h-9 bg-secondary/50 rounded-lg px-3 text-sm border-none" />
                  <select aria-label={`Type of column ${c.name}`} value={c.category} onChange={(e) => setCategory(c, e.target.value)}
                    className="h-9 bg-secondary/50 rounded-lg px-2 text-xs font-semibold border-none">
                    {Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0 || Boolean(busy)} className="p-1.5 rounded-md hover:bg-secondary disabled:opacity-30" aria-label={`Move ${c.name} left`}><ArrowUp className="w-4 h-4" /></button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === columns.length - 1 || Boolean(busy)} className="p-1.5 rounded-md hover:bg-secondary disabled:opacity-30" aria-label={`Move ${c.name} right`}><ArrowDown className="w-4 h-4" /></button>
                  <button type="button" onClick={() => removeColumn(c)} disabled={columns.length <= 1 || Boolean(busy)} className="p-1.5 rounded-md hover:bg-destructive/10 text-destructive disabled:opacity-30" aria-label={`Delete column ${c.name}`}><Trash2 className="w-4 h-4" /></button>
                </li>
              ))}
            </ul>
            <form onSubmit={addColumn} className="flex items-center gap-2">
              <input required maxLength={40} placeholder="New column, e.g. Review" aria-label="New column name" value={newCol.name}
                onChange={(e) => setNewCol({ ...newCol, name: e.target.value })} className="flex-1 h-9 bg-secondary/50 rounded-lg px-3 text-sm border-none" />
              <select aria-label="New column type" value={newCol.category} onChange={(e) => setNewCol({ ...newCol, category: e.target.value })}
                className="h-9 bg-secondary/50 rounded-lg px-2 text-xs font-semibold border-none">
                {Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <button disabled={busy === 'add'} className="h-9 px-3 rounded-lg bg-secondary hover:bg-secondary/80 text-xs font-bold flex items-center gap-1">
                {busy === 'add' ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Plus className="w-4 h-4" /> Add</>}
              </button>
            </form>
          </section>

          <section className="space-y-3 border-t border-border pt-6">
            <h3 className="font-bold">Archive</h3>
            <p className="text-xs text-muted-foreground">Hide a finished project. Its tasks are kept.</p>
            <button onClick={archive} disabled={busy === 'archive'} className="h-10 px-4 rounded-xl border border-border text-sm font-bold hover:bg-secondary">Archive project</button>
          </section>

          <form onSubmit={remove} className="space-y-3 border-t border-destructive/20 pt-6">
            <h3 className="font-bold text-destructive">Delete project</h3>
            <label htmlFor="confirm-project" className="text-xs">Type <span className="font-mono font-bold">{project.name}</span> to permanently delete it and all its tasks.</label>
            <input id="confirm-project" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoComplete="off"
              className="w-full h-10 bg-background rounded-xl px-3 border border-destructive/30 text-sm" />
            <button disabled={confirmName !== project.name || busy === 'delete'} className="h-10 px-4 rounded-xl border-2 border-destructive text-destructive text-sm font-bold disabled:opacity-40">
              Delete project
            </button>
          </form>
        </div>
      </aside>
    </div>
  );
};

export default ProjectSettings;
