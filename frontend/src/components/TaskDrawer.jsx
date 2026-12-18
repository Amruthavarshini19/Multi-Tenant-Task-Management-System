import React, { useEffect, useState, useCallback } from 'react';
import axios from 'axios';
import { X, Pencil, Trash2, Send, Loader2, Calendar, User, MessageSquare } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { PriorityBadge, LabelChips, formatDue, isOverdue, shortName, apiError } from './taskUi';
import TaskModal from './TaskModal';

/** Side panel with a task's details and its comment thread. */
const TaskDrawer = ({ taskId, onClose, onChanged }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [task, setTask] = useState(null);
  const [comments, setComments] = useState([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [columns, setColumns] = useState([]);

  const load = useCallback(async () => {
    try {
      const [t, c] = await Promise.all([
        axios.get(`/api/tasks/${taskId}`),
        axios.get(`/api/tasks/${taskId}/comments`),
      ]);
      setTask(t.data);
      setComments(c.data);
      axios.get(`/api/projects/${t.data.project_id}`).then(({ data }) => setColumns(data.columns)).catch(() => {});
    } catch (err) {
      setError(apiError(err, 'Could not load this task'));
    }
  }, [taskId]);

  useEffect(() => { if (taskId) { setTask(null); setError(''); load(); } }, [taskId, load]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !editing && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, editing]);

  if (!taskId) return null;

  const canMove = isAdmin || task?.assigned_to === user?.id;

  const setColumn = async (columnId) => {
    try {
      const { data } = await axios.put(`/api/tasks/${taskId}/move`, { columnId });
      setTask((t) => ({ ...t, ...data }));
      onChanged?.();
    } catch (err) {
      setError(apiError(err, 'Could not update status'));
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${task.title}"? This can't be undone.`)) return;
    try {
      await axios.delete(`/api/tasks/${taskId}`);
      onChanged?.();
      onClose();
    } catch (err) {
      setError(apiError(err, 'Could not delete task'));
    }
  };

  const addComment = async (e) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    try {
      await axios.post(`/api/tasks/${taskId}/comments`, { body: draft });
      setDraft('');
      await load();
      onChanged?.();
    } catch (err) {
      setError(apiError(err, 'Could not add comment'));
    } finally {
      setBusy(false);
    }
  };

  const deleteComment = async (id) => {
    if (!window.confirm('Delete this comment?')) return;
    try {
      await axios.delete(`/api/tasks/${taskId}/comments/${id}`);
      await load();
      onChanged?.();
    } catch (err) {
      setError(apiError(err, 'Could not delete comment'));
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-background/60 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-label="Task details" className="w-full max-w-xl h-full bg-card border-l border-border shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
        <div className="h-16 px-6 border-b border-border flex items-center justify-between shrink-0">
          <span className="text-sm font-bold text-muted-foreground">Task details</span>
          <div className="flex items-center gap-1">
            {isAdmin && task && (
              <>
                <button onClick={() => setEditing(true)} className="p-2 rounded-lg hover:bg-secondary" title="Edit task" aria-label="Edit task"><Pencil className="w-4 h-4" /></button>
                <button onClick={remove} className="p-2 rounded-lg hover:bg-destructive/10 text-destructive" title="Delete task" aria-label="Delete task"><Trash2 className="w-4 h-4" /></button>
              </>
            )}
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-secondary" aria-label="Close"><X className="w-5 h-5" /></button>
          </div>
        </div>

        {!task ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground">
            {error || <Loader2 className="w-6 h-6 animate-spin" />}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            <div className="space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <PriorityBadge priority={task.priority} />
                <LabelChips labels={task.labels} />
              </div>
              <p className="text-xs font-semibold" style={{ color: task.project_color }}>{task.project_name}</p>
              <h2 className="text-2xl font-bold leading-snug break-words">{task.title}</h2>
              {task.description
                ? <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">{task.description}</p>
                : <p className="text-sm text-muted-foreground italic">No description</p>}
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div className="space-y-1">
                <p className="text-xs font-bold text-muted-foreground uppercase">Column</p>
                <select aria-label="Column" disabled={!canMove} value={task.column_id} onChange={(e) => setColumn(e.target.value)}
                  className="h-10 w-full bg-secondary/50 rounded-xl px-3 border-none text-sm font-semibold cursor-pointer disabled:cursor-not-allowed">
                  {(columns.length ? columns : [{ id: task.column_id, name: task.column_name }]).map((c) =>
                    <option key={c.id} value={c.id} className="bg-background text-foreground">{c.name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold text-muted-foreground uppercase">Assignee</p>
                <p className="h-10 flex items-center gap-2 font-semibold"><User className="w-4 h-4 text-muted-foreground" />{shortName(task.assignee_email)}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold text-muted-foreground uppercase">Due</p>
                <p className={`flex items-center gap-2 font-semibold ${isOverdue(task) ? 'text-destructive' : ''}`}>
                  <Calendar className="w-4 h-4" />{formatDue(task.due_date) || 'No due date'}{isOverdue(task) && ' · overdue'}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold text-muted-foreground uppercase">Created by</p>
                <p className="font-semibold">{shortName(task.creator_email)}</p>
              </div>
            </div>

            {error && <div className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}</div>}

            <div className="space-y-4 pt-4 border-t border-border">
              <h3 className="font-bold flex items-center gap-2"><MessageSquare className="w-4 h-4" /> Comments ({comments.length})</h3>
              {comments.length === 0 && <p className="text-sm text-muted-foreground">No comments yet. Start the conversation.</p>}
              <ul className="space-y-3">
                {comments.map((c) => (
                  <li key={c.id} className="bg-secondary/30 rounded-xl p-3 group">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{c.author_email || 'Former member'}</span>
                      <span className="flex items-center gap-2">
                        <span className="text-[10px] text-muted-foreground">{new Date(c.created_at).toLocaleString()}</span>
                        {(c.author_id === user?.id || isAdmin) && (
                          <button onClick={() => deleteComment(c.id)} className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-muted-foreground hover:text-destructive" aria-label="Delete comment">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </span>
                    </div>
                    <p className="text-sm mt-1 whitespace-pre-wrap break-words">{c.body}</p>
                  </li>
                ))}
              </ul>
              <form onSubmit={addComment} className="flex gap-2 items-end">
                <textarea rows={2} maxLength={5000} value={draft} onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) addComment(e); }}
                  placeholder="Write a comment… (Ctrl+Enter to send)"
                  className="flex-1 bg-secondary/50 rounded-xl p-3 border-none text-sm resize-none" />
                <button disabled={busy || !draft.trim()} className="h-11 w-11 rounded-xl bg-primary text-primary-foreground flex items-center justify-center disabled:opacity-50" aria-label="Send comment">
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              </form>
            </div>
          </div>
        )}
      </aside>

      <TaskModal isOpen={editing} task={task} onClose={() => setEditing(false)}
        onSaved={(t) => { setTask((old) => ({ ...old, ...t })); onChanged?.(); }} />
    </div>
  );
};

export default TaskDrawer;
