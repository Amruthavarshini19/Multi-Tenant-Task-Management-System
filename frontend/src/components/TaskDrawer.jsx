import React, { useEffect, useState, useCallback, useRef } from 'react';
import axios from 'axios';
import { X, Pencil, Trash2, Send, Loader2, Calendar, User, MessageSquare, CheckSquare, Paperclip, History, Download, Plus, FileText } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { PriorityBadge, LabelChips, formatDue, isOverdue, shortName, apiError, PlanLimitNote, displayEmail } from './taskUi';
import TaskModal from './TaskModal';
import MentionInput, { CommentText } from './MentionInput';

const fmtSize = (b) => (b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

const describeChange = (h) => {
  const c = h.diff?.changes;
  if (h.action === 'task.created') return 'created this task';
  if (h.action === 'comment.added') return 'commented';
  if (!c) return h.action;
  return Object.entries(c).map(([field, { from, to }]) => {
    const name = { assigned_to: 'assignee', due_date: 'due date', column: 'status' }[field] || field.replace('_', ' ');
    if (field === 'assigned_to') return to ? 'changed the assignee' : 'unassigned the task';
    if (field === 'description') return 'edited the description';
    return `changed ${name}${from !== null && from !== undefined && typeof from !== 'object' ? ` from "${from}"` : ''} to "${Array.isArray(to) ? to.join(', ') : to ?? 'none'}"`;
  }).join(', ');
};

/** Side panel with a task's details, checklist, files, comments and history. */
const TaskDrawer = ({ taskId, onClose, onChanged }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [task, setTask] = useState(null);
  const [columns, setColumns] = useState([]);
  const [members, setMembers] = useState([]);
  const [comments, setComments] = useState([]);
  const [checklist, setChecklist] = useState([]);
  const [files, setFiles] = useState([]);
  const [history, setHistory] = useState([]);
  const [tab, setTab] = useState('comments');
  const [draft, setDraft] = useState('');
  const [mentions, setMentions] = useState([]);
  const [newItem, setNewItem] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [limitHit, setLimitHit] = useState(false);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState(null); // { url, name, type }
  const fileInput = useRef(null);

  const fail = (err, fallback) => { setError(apiError(err, fallback)); setLimitHit(err.response?.data?.code === 'PLAN_LIMIT'); };
  const base = `/api/tasks/${taskId}`;

  const load = useCallback(async () => {
    try {
      const [t, c, cl, f] = await Promise.all([
        axios.get(base), axios.get(`${base}/comments`), axios.get(`${base}/checklist`), axios.get(`${base}/attachments`),
      ]);
      setTask(t.data); setComments(c.data); setChecklist(cl.data); setFiles(f.data);
      axios.get(`/api/projects/${t.data.project_id}`).then(({ data }) => setColumns(data.columns)).catch(() => {});
    } catch (err) {
      fail(err, 'Could not load this task');
    }
  }, [base]);

  useEffect(() => { if (taskId) { setTask(null); setError(''); setTab('comments'); load(); } }, [taskId, load]);
  useEffect(() => { axios.get('/api/users').then(({ data }) => setMembers(data)).catch(() => {}); }, []);
  useEffect(() => { if (tab === 'history') axios.get(`${base}/activity`).then(({ data }) => setHistory(data)).catch(() => {}); }, [tab, base, task]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !editing && !preview && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, editing, preview]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  if (!taskId) return null;

  const canMove = isAdmin || task?.assigned_to === user?.id;
  const changed = () => { onChanged?.(); };

  const act = async (key, fn, fallback) => {
    setBusy(key); setError(''); setLimitHit(false);
    try { await fn(); } catch (err) { fail(err, fallback); } finally { setBusy(''); }
  };

  const setColumn = (columnId) => act('column', async () => {
    const { data } = await axios.put(`${base}/move`, { columnId });
    setTask((t) => ({ ...t, ...data })); changed();
  }, 'Could not move the task');

  const remove = () => window.confirm(`Delete "${task.title}"? This can't be undone.`) && act('delete', async () => {
    await axios.delete(base); changed(); onClose();
  }, 'Could not delete task');

  const sendComment = () => draft.trim() && act('comment', async () => {
    await axios.post(`${base}/comments`, { body: draft, mentions });
    setDraft(''); setMentions([]);
    setComments((await axios.get(`${base}/comments`)).data); changed();
  }, 'Could not add comment');

  const deleteComment = (id) => window.confirm('Delete this comment?') && act('c' + id, async () => {
    await axios.delete(`${base}/comments/${id}`);
    setComments((await axios.get(`${base}/comments`)).data); changed();
  }, 'Could not delete comment');

  const addItem = (e) => { e.preventDefault(); newItem.trim() && act('item', async () => {
    setChecklist((await axios.post(`${base}/checklist`, { title: newItem })).data); setNewItem(''); changed();
  }, 'Could not add the item'); };
  // Optimistic: tick immediately, undo if saving fails
  const toggleItem = async (item) => {
    const previous = checklist;
    setChecklist((list) => list.map((i) => (i.id === item.id ? { ...i, done: !item.done } : i)));
    try {
      setChecklist((await axios.patch(`${base}/checklist/${item.id}`, { done: !item.done })).data);
      changed();
    } catch (err) {
      setChecklist(previous);
      fail(err, 'Could not update the item');
    }
  };
  const deleteItem = (item) => act('i' + item.id, async () => {
    setChecklist((await axios.delete(`${base}/checklist/${item.id}`)).data); changed();
  }, 'Could not delete the item');

  const upload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { setError('Files can be at most 10 MB'); return; }
    const form = new FormData();
    form.append('file', file);
    act('upload', async () => { setFiles((await axios.post(`${base}/attachments`, form)).data); changed(); }, 'Upload failed');
  };
  // Files need the sign-in header, so fetch them as a blob
  const fetchFile = async (f) => (await axios.get(`${base}/attachments/${f.id}`, { responseType: 'blob' })).data;
  const openFile = (f) => act('f' + f.id, async () => {
    const blob = await fetchFile(f);
    if (/^image\//.test(f.content_type)) setPreview({ url: URL.createObjectURL(blob), name: f.filename });
    else if (f.content_type === 'application/pdf') {
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } else downloadBlob(blob, f.filename);
  }, 'Could not open the file');
  const downloadFile = (f) => act('f' + f.id, async () => downloadBlob(await fetchFile(f), f.filename), 'Could not download the file');
  const downloadBlob = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const deleteFile = (f) => window.confirm(`Delete ${f.filename}?`) && act('f' + f.id, async () => {
    setFiles((await axios.delete(`${base}/attachments/${f.id}`)).data); changed();
  }, 'Could not delete the file');

  const done = checklist.filter((i) => i.done).length;
  const TABS = [
    ['comments', 'Comments', MessageSquare, comments.length],
    ['checklist', 'Checklist', CheckSquare, checklist.length ? `${done}/${checklist.length}` : 0],
    ['files', 'Files', Paperclip, files.length],
    ['history', 'History', History, null],
  ];

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-background/60 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-label="Task details" className="w-full max-w-xl h-full bg-background border-l border-border shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
        <div className="h-14 px-6 border-b border-border flex items-center justify-between shrink-0">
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
          <div className="flex-1 flex items-center justify-center text-muted-foreground">{error || <Loader2 className="w-6 h-6 animate-spin" />}</div>
        ) : (
          <div className="flex-1 overflow-y-auto">
            <div className="p-6 space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-semibold" style={{ color: task.project_color }}>{task.project_name}</p>
                <h2 className="text-2xl font-bold leading-snug break-words">{task.title}</h2>
                <div className="flex items-center gap-2 flex-wrap"><PriorityBadge priority={task.priority} /><LabelChips labels={task.labels} /></div>
                {task.description
                  ? <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words pt-1">{task.description}</p>
                  : <p className="text-sm text-muted-foreground italic pt-1">No description</p>}
              </div>

              <div className="grid grid-cols-2 gap-4 text-sm">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-muted-foreground uppercase">Status</p>
                  <select aria-label="Column" disabled={!canMove || busy === 'column'} value={task.column_id} onChange={(e) => setColumn(e.target.value)}
                    className="h-9 w-full bg-secondary/50 rounded-lg px-3 border-none text-sm font-semibold cursor-pointer disabled:cursor-not-allowed">
                    {(columns.length ? columns : [{ id: task.column_id, name: task.column_name }]).map((c) =>
                      <option key={c.id} value={c.id} className="bg-background text-foreground">{c.name}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-bold text-muted-foreground uppercase">Assignee</p>
                  <p className="h-9 flex items-center gap-2 font-semibold"><User className="w-4 h-4 text-muted-foreground" />{shortName(task.assignee_email)}</p>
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

              {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}{limitHit && <PlanLimitNote />}</div>}
            </div>

            <div role="tablist" aria-label="Task sections" className="px-6 border-b border-border flex gap-1 sticky top-0 bg-background z-10">
              {TABS.map(([k, label, Icon, count]) => (
                <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={`px-3 py-2.5 text-sm font-semibold flex items-center gap-1.5 border-b-2 -mb-px ${tab === k ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                  <Icon className="w-4 h-4" />{label}{count ? <span className="text-[10px] bg-secondary px-1.5 rounded-full">{count}</span> : null}
                </button>
              ))}
            </div>

            <div className="p-6">
              {tab === 'comments' && (
                <div className="space-y-4">
                  {comments.length === 0 && <p className="text-sm text-muted-foreground">No comments yet. Type @ to mention a teammate.</p>}
                  <ul className="space-y-3">
                    {comments.map((c) => (
                      <li key={c.id} className="bg-secondary/30 rounded-xl p-3 group">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{displayEmail(c.author_email) || 'Former member'}</span>
                          <span className="flex items-center gap-2">
                            <span className="text-[10px] text-muted-foreground">{new Date(c.created_at).toLocaleString()}</span>
                            {(c.author_id === user?.id || isAdmin) && (
                              <button onClick={() => deleteComment(c.id)} className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-muted-foreground hover:text-destructive" aria-label="Delete comment"><Trash2 className="w-3.5 h-3.5" /></button>
                            )}
                          </span>
                        </div>
                        <p className="text-sm mt-1 whitespace-pre-wrap break-words"><CommentText body={c.body} mentioned={c.mentioned} /></p>
                      </li>
                    ))}
                  </ul>
                  <div className="flex gap-2 items-end">
                    <MentionInput value={draft} onChange={setDraft} mentions={mentions} onMentionsChange={setMentions} members={members}
                      onSubmit={sendComment} disabled={busy === 'comment'} placeholder="Write a comment… type @ to mention (Ctrl+Enter to send)" />
                    <button onClick={sendComment} disabled={busy === 'comment' || !draft.trim()} className="h-11 w-11 rounded-xl bg-primary text-primary-foreground flex items-center justify-center disabled:opacity-50 shrink-0" aria-label="Send comment">
                      {busy === 'comment' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {tab === 'checklist' && (
                <div className="space-y-3">
                  {checklist.length > 0 && (
                    <div className="h-2 rounded-full bg-secondary overflow-hidden" role="progressbar" aria-label="Checklist progress" aria-valuenow={done} aria-valuemax={checklist.length}>
                      <div className="h-full bg-green-500 rounded-full transition-all" style={{ width: `${(done / checklist.length) * 100}%` }} />
                    </div>
                  )}
                  <ul className="space-y-1">
                    {checklist.map((item) => (
                      <li key={item.id} className="flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-secondary/40 group">
                        <input type="checkbox" checked={item.done} disabled={!canMove} onChange={() => toggleItem(item)} aria-label={item.title} className="w-4 h-4 accent-primary" />
                        <span className={`flex-1 text-sm break-words ${item.done ? 'line-through text-muted-foreground' : ''}`}>{item.title}</span>
                        {canMove && <button onClick={() => deleteItem(item)} className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-muted-foreground hover:text-destructive" aria-label={`Delete ${item.title}`}><Trash2 className="w-3.5 h-3.5" /></button>}
                      </li>
                    ))}
                  </ul>
                  {checklist.length === 0 && <p className="text-sm text-muted-foreground">Break this task into smaller steps.</p>}
                  {canMove ? (
                    <form onSubmit={addItem} className="flex gap-2">
                      <input value={newItem} onChange={(e) => setNewItem(e.target.value)} maxLength={300} placeholder="Add a step" aria-label="New checklist item"
                        className="flex-1 h-9 bg-secondary/50 rounded-lg px-3 text-sm border-none" />
                      <button disabled={busy === 'item' || !newItem.trim()} className="h-9 px-3 rounded-lg bg-secondary hover:bg-secondary/80 text-xs font-bold flex items-center gap-1 disabled:opacity-50"><Plus className="w-4 h-4" />Add</button>
                    </form>
                  ) : <p className="text-xs text-muted-foreground">Only admins and the assignee can change the checklist.</p>}
                </div>
              )}

              {tab === 'files' && (
                <div className="space-y-3">
                  <ul className="space-y-2">
                    {files.map((f) => (
                      <li key={f.id} className="flex items-center gap-3 p-2 rounded-xl border border-border">
                        <FileText className="w-5 h-5 text-muted-foreground shrink-0" />
                        <button onClick={() => openFile(f)} className="flex-1 min-w-0 text-left">
                          <span className="block text-sm font-semibold truncate hover:underline">{f.filename}</span>
                          <span className="block text-[11px] text-muted-foreground">{fmtSize(f.size_bytes)} · {shortName(f.uploaded_by_email)} · {new Date(f.created_at).toLocaleDateString()}</span>
                        </button>
                        <button onClick={() => downloadFile(f)} className="p-1.5 rounded-md hover:bg-secondary" aria-label={`Download ${f.filename}`}><Download className="w-4 h-4" /></button>
                        {(isAdmin || f.uploaded_by === user?.id) && (
                          <button onClick={() => deleteFile(f)} className="p-1.5 rounded-md hover:bg-destructive/10 text-destructive" aria-label={`Delete ${f.filename}`}><Trash2 className="w-4 h-4" /></button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {files.length === 0 && <p className="text-sm text-muted-foreground">No files yet.</p>}
                  <input ref={fileInput} type="file" className="hidden" onChange={upload} aria-label="Upload a file" />
                  <button onClick={() => fileInput.current?.click()} disabled={busy === 'upload'} className="h-10 px-4 rounded-xl border border-dashed border-border text-sm font-semibold hover:bg-secondary flex items-center gap-2">
                    {busy === 'upload' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />} Attach a file (max 10 MB)
                  </button>
                </div>
              )}

              {tab === 'history' && (
                <ul className="space-y-3">
                  {history.length === 0 && <li className="text-sm text-muted-foreground">No history yet.</li>}
                  {history.map((h) => (
                    <li key={h.id} className="text-sm">
                      <span className="font-semibold">{shortName(h.actor_email)}</span> <span className="text-muted-foreground">{describeChange(h)}</span>
                      <span className="block text-[11px] text-muted-foreground">{new Date(h.created_at).toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </aside>

      {preview && (
        <div className="fixed inset-0 z-50 bg-black/80 flex flex-col" onMouseDown={(e) => e.target === e.currentTarget && setPreview(null)}>
          <div className="flex items-center justify-between p-4 text-white">
            <span className="font-semibold truncate">{preview.name}</span>
            <button onClick={() => setPreview(null)} aria-label="Close preview" className="p-2 rounded-lg hover:bg-white/10"><X className="w-5 h-5" /></button>
          </div>
          <div className="flex-1 flex items-center justify-center p-4 min-h-0" onMouseDown={(e) => e.target === e.currentTarget && setPreview(null)}>
            <img src={preview.url} alt={preview.name} className="max-w-full max-h-full object-contain rounded-lg" />
          </div>
        </div>
      )}

      <TaskModal isOpen={editing} task={task} onClose={() => setEditing(false)}
        onSaved={(t) => { setTask((old) => ({ ...old, ...t })); changed(); }} />
    </div>
  );
};

export default TaskDrawer;
