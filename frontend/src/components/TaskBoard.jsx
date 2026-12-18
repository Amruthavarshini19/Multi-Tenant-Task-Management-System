import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Calendar, MessageSquare, Plus, CheckSquare as ChecklistIcon, Paperclip } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import TaskDrawer from './TaskDrawer';
import { PriorityBadge, LabelChips, formatDue, isOverdue, shortName, apiError } from './taskUi';

const CATEGORY_DOT = { todo: 'bg-slate-400', in_progress: 'bg-orange-500', done: 'bg-green-500' };

export const TaskCard = ({ task, onOpen, draggable, onDragStart, onDragEnd, dragging, showProject }) => (
  <div role="button" tabIndex={0} draggable={draggable}
    onDragStart={onDragStart} onDragEnd={onDragEnd}
    onClick={() => onOpen(task.id)}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(task.id); } }}
    data-task-id={task.id}
    className={`task-card p-3.5 rounded-xl border-l-4 border-l-transparent hover:border-l-primary cursor-pointer text-left ${dragging ? 'opacity-40' : ''}`}>
    <div className="flex items-center justify-between gap-2 mb-1.5">
      <PriorityBadge priority={task.priority} />
      {showProject && <span className="text-[10px] font-semibold truncate" style={{ color: task.project_color }}>{task.project_name}</span>}
    </div>
    <h5 className="font-bold text-sm mb-1 break-words">{task.title}</h5>
    <LabelChips labels={task.labels} />
    <div className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-border/50 text-[11px]">
      <span className={`flex items-center gap-1 font-bold ${isOverdue(task) ? 'text-destructive' : 'text-primary/70'}`}>
        <Calendar className="w-3 h-3" />{formatDue(task.due_date) || 'No date'}
      </span>
      <span className="flex items-center gap-2.5 text-muted-foreground">
        {task.checklist_total > 0 && (
          <span className={`flex items-center gap-1 ${task.checklist_done === task.checklist_total ? 'text-green-600' : ''}`}>
            <ChecklistIcon className="w-3 h-3" />{task.checklist_done}/{task.checklist_total}
          </span>
        )}
        {task.attachment_count > 0 && <span className="flex items-center gap-1"><Paperclip className="w-3 h-3" />{task.attachment_count}</span>}
        {task.comment_count > 0 && <span className="flex items-center gap-1"><MessageSquare className="w-3 h-3" />{task.comment_count}</span>}
        <span className="font-semibold" title={task.assignee_email || 'Unassigned'}>{shortName(task.assignee_email)}</span>
      </span>
    </div>
  </div>
);

/**
 * A project's Kanban board. Columns come from the project. Drag cards to any
 * position; admins can quick-add tasks. Members can move only their own tasks.
 */
const TaskBoard = ({ project, query = {}, refreshKey = 0, onTasksLoaded }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openTaskId, setOpenTaskId] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [drop, setDrop] = useState(null); // { columnId, index }
  const [adding, setAdding] = useState(null); // columnId with the quick-add box open
  const [newTitle, setNewTitle] = useState('');
  const loadedCb = useRef(onTasksLoaded);
  loadedCb.current = onTasksLoaded;
  const queryKey = JSON.stringify(query);

  const load = useCallback(async () => {
    try {
      const params = { projectId: project.id, ...Object.fromEntries(Object.entries(JSON.parse(queryKey)).filter(([, v]) => v)) };
      const { data } = await axios.get('/api/tasks', { params });
      setTasks(data);
      setError('');
      loadedCb.current?.(data);
    } catch (err) {
      setError(apiError(err, 'Could not load tasks'));
    } finally {
      setLoading(false);
    }
  }, [project.id, queryKey]);

  useEffect(() => {
    const t = setTimeout(load, JSON.parse(queryKey).q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, refreshKey, queryKey]);

  // Live updates: refetch when something in this project changes
  useEffect(() => {
    const onChange = (e) => { if (!e.detail?.projectId || e.detail.projectId === project.id) load(); };
    window.addEventListener('taskflow:tasks-changed', onChange);
    return () => window.removeEventListener('taskflow:tasks-changed', onChange);
  }, [project.id, load]);

  const canMove = (t) => isAdmin || t.assigned_to === user?.id;
  const columnTasks = (colId) => tasks.filter((t) => t.column_id === colId);

  const onCardDragOver = (e, colId, index) => {
    if (!dragId) return;
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setDrop({ columnId: colId, index: e.clientY > r.top + r.height / 2 ? index + 1 : index });
  };

  const commitDrop = async () => {
    const target = drop;
    const id = dragId;
    setDrop(null);
    setDragId(null);
    if (!target || !id) return;
    const task = tasks.find((t) => t.id === id);
    const col = project.columns.find((c) => c.id === target.columnId);
    // Index among the other cards of the target column
    let index = target.index;
    const current = columnTasks(target.columnId);
    const from = current.findIndex((t) => t.id === id);
    if (from !== -1 && from < index) index -= 1;
    if (task.column_id === target.columnId && from === index) return;

    const previous = tasks;
    const without = tasks.filter((t) => t.id !== id);
    const moved = { ...task, column_id: col.id, status: col.category };
    const targetList = without.filter((t) => t.column_id === col.id);
    targetList.splice(index, 0, moved);
    setTasks([...without.filter((t) => t.column_id !== col.id), ...targetList]); // optimistic
    try {
      await axios.put(`/api/tasks/${id}/move`, { columnId: col.id, index });
      load();
    } catch (err) {
      setTasks(previous);
      setError(apiError(err, 'Could not move the task'));
    }
  };

  const quickAdd = async (e, colId) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    try {
      await axios.post('/api/tasks', { title: newTitle, projectId: project.id, columnId: colId });
      setNewTitle('');
      load();
    } catch (err) {
      setError(apiError(err, 'Could not add the task'));
    }
  };

  if (loading) {
    return <div className="flex gap-4">{project.columns.map((c) => <div key={c.id} className="h-80 flex-1 min-w-[260px] glass-card rounded-3xl animate-pulse" />)}</div>;
  }

  return (
    <div className="space-y-3">
      {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}</div>}
      <div className="flex gap-4 overflow-x-auto pb-4 custom-scrollbar items-start">
        {project.columns.map((col) => {
          const list = columnTasks(col.id);
          const isTarget = drop?.columnId === col.id;
          const Indicator = ({ at }) => (isTarget && drop.index === at ? <div className="h-1 rounded-full bg-primary my-0.5" /> : null);
          return (
            <section key={col.id} aria-label={col.name}
              onDragOver={(e) => { if (dragId) { e.preventDefault(); if (!isTarget || drop.index === undefined) setDrop({ columnId: col.id, index: list.length }); } }}
              onDrop={(e) => { e.preventDefault(); commitDrop(); }}
              className={`w-[280px] shrink-0 column-card rounded-3xl p-3 flex flex-col gap-2 transition-colors ${isTarget ? 'ring-2 ring-primary/40' : ''}`}>
              <div className="flex items-center justify-between px-2 py-1">
                <h4 className="font-bold text-sm flex items-center gap-2"><span className={`w-2.5 h-2.5 rounded-full ${CATEGORY_DOT[col.category]}`} />{col.name}</h4>
                <span className="text-xs bg-secondary text-muted-foreground px-2 py-0.5 rounded-full font-bold">{list.length}</span>
              </div>
              <div className="flex flex-col gap-2 min-h-[40px]">
                {list.map((task, i) => (
                  <div key={task.id} onDragOver={(e) => onCardDragOver(e, col.id, i)}>
                    <Indicator at={i} />
                    <TaskCard task={task} onOpen={setOpenTaskId} draggable={canMove(task)} dragging={dragId === task.id}
                      onDragStart={(e) => { setDragId(task.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', task.id); }}
                      onDragEnd={() => { setDragId(null); setDrop(null); }} />
                  </div>
                ))}
                <Indicator at={list.length} />
                {list.length === 0 && !isTarget && (
                  <div className="p-5 text-center text-xs text-muted-foreground border-2 border-dashed border-border/50 rounded-2xl">
                    {query.q || query.priority || query.assignee || query.label ? 'No matching tasks' : 'Nothing here yet'}
                  </div>
                )}
              </div>
              {isAdmin && (adding === col.id ? (
                <form onSubmit={(e) => quickAdd(e, col.id)} className="space-y-2">
                  <input autoFocus value={newTitle} onChange={(e) => setNewTitle(e.target.value)} maxLength={200}
                    onKeyDown={(e) => e.key === 'Escape' && setAdding(null)} aria-label={`New task in ${col.name}`}
                    placeholder="Task title, then Enter" className="w-full h-9 rounded-lg bg-background border border-border px-3 text-sm" />
                  <div className="flex gap-2">
                    <button className="h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-bold">Add</button>
                    <button type="button" onClick={() => setAdding(null)} className="h-8 px-3 rounded-lg text-xs font-semibold hover:bg-secondary">Cancel</button>
                  </div>
                </form>
              ) : (
                <button onClick={() => { setAdding(col.id); setNewTitle(''); }}
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground">
                  <Plus className="w-3.5 h-3.5" /> Add task
                </button>
              ))}
            </section>
          );
        })}
      </div>
      {openTaskId && <TaskDrawer taskId={openTaskId} onClose={() => setOpenTaskId(null)} onChanged={load} />}
    </div>
  );
};

export default TaskBoard;
