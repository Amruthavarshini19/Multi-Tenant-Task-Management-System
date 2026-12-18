import React, { useState, useEffect } from 'react';
import { useEscape } from '../lib/useEscape';
import axios from 'axios';
import { X, Loader2, CheckCircle2, Type, Calendar, Tag, UserPlus, Flag, Hash, Pencil, Folder } from 'lucide-react';
import { PRIORITIES, apiError, shortName, PlanLimitNote } from './taskUi';
import { useProjects } from '../contexts/ProjectsContext';

const blank = (projectId = '', columnId = '') => ({ title: '', description: '', projectId, columnId, priority: 'medium', labels: '', dueDate: '', assignedTo: '' });

const fromTask = (t) => ({
  title: t.title || '',
  description: t.description || '',
  projectId: t.project_id,
  columnId: t.column_id,
  priority: t.priority || 'medium',
  labels: (t.labels || []).join(', '),
  dueDate: t.due_date ? String(t.due_date).slice(0, 10) : '',
  assignedTo: t.assigned_to || '',
});

/** Create a task, or edit one when `task` is passed. Admins only. */
const TaskModal = ({ isOpen, onClose, onTaskCreated, onSaved, task = null, projectId = '', columnId = '' }) => {
  const { projects } = useProjects();
  const [columns, setColumns] = useState([]);
  const editing = Boolean(task);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [limitHit, setLimitHit] = useState(false);
  const [members, setMembers] = useState([]);
  const [formData, setFormData] = useState(blank());

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setFormData(task ? fromTask(task) : blank(projectId || projects[0]?.id || '', columnId));
    axios.get('/api/users').then(({ data }) => setMembers(data || [])).catch(() => {});
  }, [isOpen, task]); // eslint-disable-line react-hooks/exhaustive-deps

  // Columns of the chosen project
  useEffect(() => {
    if (!isOpen || !formData.projectId) return;
    axios.get(`/api/projects/${formData.projectId}`).then(({ data }) => {
      setColumns(data.columns);
      setFormData((f) => (data.columns.some((c) => c.id === f.columnId) ? f : { ...f, columnId: data.columns[0]?.id || '' }));
    }).catch(() => setColumns([]));
  }, [isOpen, formData.projectId]);

  useEscape(isOpen, onClose);
  if (!isOpen) return null;

  const set = (k) => (e) => setFormData({ ...formData, [k]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const payload = {
      ...formData,
      labels: formData.labels.split(',').map((l) => l.trim()).filter(Boolean),
      dueDate: formData.dueDate || null,
      assignedTo: formData.assignedTo || null,
      projectId: formData.projectId || undefined,
      columnId: formData.columnId || undefined,
    };
    try {
      const { data } = editing
        ? await axios.put(`/api/tasks/${task.id}`, payload)
        : await axios.post('/api/tasks', payload);
      onTaskCreated?.(data);
      onSaved?.(data);
      onClose();
    } catch (err) {
      setError(apiError(err, editing ? 'Failed to save task' : 'Failed to create task'));
      setLimitHit(err.response?.data?.code === 'PLAN_LIMIT');
    } finally {
      setLoading(false);
    }
  };

  const field = 'h-12 w-full bg-secondary/50 rounded-xl px-4 border-none text-sm font-semibold';
  const Label = ({ icon: Icon, htmlFor, children }) => (
    <label htmlFor={htmlFor} className="text-sm font-bold flex items-center gap-2"><Icon className="w-4 h-4 text-primary" /> {children}</label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in duration-300" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="glass-card w-full max-w-lg rounded-3xl overflow-hidden shadow-2xl border-primary/20 animate-in zoom-in-95 duration-300 max-h-[92vh] flex flex-col">
        <div className="premium-gradient p-6 text-white flex justify-between items-center shrink-0">
          <div className="flex items-center gap-3">
            {editing ? <Pencil className="w-6 h-6" /> : <CheckCircle2 className="w-6 h-6" />}
            <h3 className="text-xl font-bold">{editing ? 'Edit Task' : 'Create New Task'}</h3>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="p-1 hover:bg-white/20 rounded-lg transition-colors">
            <X className="w-6 h-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-5 bg-card/50 overflow-y-auto">
          <div className="space-y-2">
            <Label icon={Type} htmlFor="task-title">Task Title</Label>
            <input id="task-title" required maxLength={200} className="h-12 w-full bg-secondary/50 rounded-xl px-4 border-none text-base font-medium placeholder:font-normal"
              placeholder="e.g. Design the system architecture" value={formData.title} onChange={set('title')} />
          </div>

          <div className="space-y-2">
            <Label icon={Type} htmlFor="task-description">Description</Label>
            <textarea id="task-description" rows={3} maxLength={5000} className="w-full bg-secondary/50 rounded-xl p-4 border-none text-sm leading-relaxed"
              placeholder="Provide context and details..." value={formData.description} onChange={set('description')} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label icon={Folder} htmlFor="task-project">Project</Label>
              <select id="task-project" required className={`${field} cursor-pointer`} value={formData.projectId}
                onChange={(e) => setFormData({ ...formData, projectId: e.target.value, columnId: '' })}>
                {projects.map((p) => <option key={p.id} value={p.id} className="bg-background text-foreground">{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label icon={Tag} htmlFor="task-column">Column</Label>
              <select id="task-column" required className={`${field} cursor-pointer`} value={formData.columnId} onChange={set('columnId')}>
                {columns.map((c) => <option key={c.id} value={c.id} className="bg-background text-foreground">{c.name}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label icon={Flag} htmlFor="task-priority">Priority</Label>
              <select id="task-priority" className={`${field} cursor-pointer`} value={formData.priority} onChange={set('priority')}>
                {PRIORITIES.map((p) => <option key={p.value} value={p.value} className="bg-background text-foreground">{p.label}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label icon={UserPlus} htmlFor="task-assignee">Assign To</Label>
              <select id="task-assignee" className={`${field} cursor-pointer`} value={formData.assignedTo} onChange={set('assignedTo')}>
                <option value="" className="bg-background text-foreground">Unassigned</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id} className="bg-background text-foreground">{shortName(m.email)}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label icon={Calendar} htmlFor="task-due">Due Date</Label>
              <input id="task-due" type="date" className={`${field} cursor-pointer`} value={formData.dueDate} onChange={set('dueDate')} />
            </div>
          </div>

          <div className="space-y-2">
            <Label icon={Hash} htmlFor="task-labels">Labels</Label>
            <input id="task-labels" className="h-12 w-full bg-secondary/50 rounded-xl px-4 border-none text-sm"
              placeholder="bug, frontend, release (comma separated)" value={formData.labels} onChange={set('labels')} />
          </div>

          {error && <div className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}{limitHit && <PlanLimitNote />}</div>}

          <div className="pt-2 flex gap-3">
            <button type="button" onClick={onClose} className="flex-1 h-12 rounded-xl font-bold text-sm bg-secondary hover:bg-secondary/80 transition-colors">
              Cancel
            </button>
            <button disabled={loading} className="flex-1 h-12 rounded-xl font-bold text-sm premium-gradient text-white flex items-center justify-center gap-2 shadow-lg shadow-primary/20 hover:opacity-90 active:scale-[0.98] transition-all">
              {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : editing ? 'Save Changes' : 'Create Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default TaskModal;
