import React, { useEffect, useState } from 'react';
import { useEscape } from '../lib/useEscape';
import axios from 'axios';
import { X, Loader2, FolderPlus } from 'lucide-react';
import { apiError, shortName } from './taskUi';

export const PROJECT_COLORS = ['#7c3aed', '#2563eb', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#64748b'];

/** Shared fields for creating and editing a project. */
export const ProjectFields = ({ value, onChange, members }) => {
  const set = (k, v) => onChange({ ...value, [k]: v });
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="project-name" className="text-sm font-bold">Name</label>
        <input id="project-name" required maxLength={80} autoFocus value={value.name} onChange={(e) => set('name', e.target.value)}
          placeholder="e.g. Website redesign" className="h-12 w-full bg-secondary/50 rounded-xl px-4 border-none text-sm font-medium" />
      </div>
      <div className="space-y-2">
        <label htmlFor="project-description" className="text-sm font-bold">Description <span className="font-normal text-muted-foreground">(optional)</span></label>
        <textarea id="project-description" rows={2} maxLength={2000} value={value.description} onChange={(e) => set('description', e.target.value)}
          className="w-full bg-secondary/50 rounded-xl p-3 border-none text-sm" />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-bold mb-2">Colour</legend>
        <div className="flex gap-2 flex-wrap">
          {PROJECT_COLORS.map((c) => (
            <button key={c} type="button" onClick={() => set('color', c)} aria-label={`Colour ${c}`} aria-pressed={value.color === c}
              className={`w-8 h-8 rounded-lg border-2 ${value.color === c ? 'border-foreground scale-110' : 'border-transparent'}`} style={{ backgroundColor: c }} />
          ))}
        </div>
      </fieldset>
      <div className="space-y-2">
        <label className="flex items-center gap-3 text-sm font-bold cursor-pointer">
          <input type="checkbox" checked={value.isPrivate} onChange={(e) => set('isPrivate', e.target.checked)} className="w-4 h-4 accent-primary" />
          Private project
        </label>
        <p className="text-xs text-muted-foreground">Only admins and the people you choose can see it. Otherwise everyone in the workspace can.</p>
        {value.isPrivate && (
          <div className="max-h-40 overflow-y-auto rounded-xl border border-border p-2 space-y-1">
            {members.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm px-2 py-1 rounded-lg hover:bg-secondary cursor-pointer">
                <input type="checkbox" className="accent-primary" checked={value.memberIds.includes(m.id)}
                  onChange={(e) => set('memberIds', e.target.checked ? [...value.memberIds, m.id] : value.memberIds.filter((id) => id !== m.id))} />
                {shortName(m.email)} <span className="text-xs text-muted-foreground">{m.role}</span>
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const blank = { name: '', description: '', color: PROJECT_COLORS[0], isPrivate: false, memberIds: [] };

const ProjectModal = ({ isOpen, onClose, onSaved }) => {
  const [value, setValue] = useState(blank);
  const [members, setMembers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setValue(blank);
    setError('');
    axios.get('/api/users').then(({ data }) => setMembers(data)).catch(() => {});
  }, [isOpen]);

  useEscape(isOpen, onClose);
  if (!isOpen) return null;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await axios.post('/api/projects', value);
      onClose();
      onSaved?.(data);
    } catch (err) {
      setError(apiError(err, 'Could not create the project'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form onSubmit={submit} role="dialog" aria-label="New project" className="glass-card w-full max-w-md rounded-3xl overflow-hidden shadow-2xl border-primary/20 max-h-[92vh] flex flex-col">
        <div className="premium-gradient p-6 text-white flex justify-between items-center shrink-0">
          <h3 className="text-xl font-bold flex items-center gap-3"><FolderPlus className="w-6 h-6" /> New project</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 hover:bg-white/20 rounded-lg"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6 bg-card/50 overflow-y-auto space-y-5">
          <ProjectFields value={value} onChange={setValue} members={members} />
          <p className="text-xs text-muted-foreground">New projects start with To Do, In Progress and Done columns. You can rename or add columns later.</p>
          {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}</div>}
          <div className="flex gap-3">
            <button type="button" onClick={onClose} className="flex-1 h-11 rounded-xl font-bold text-sm bg-secondary hover:bg-secondary/80">Cancel</button>
            <button disabled={busy} className="flex-1 h-11 rounded-xl font-bold text-sm premium-gradient text-white flex items-center justify-center">
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Create project'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

export default ProjectModal;
