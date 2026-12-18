import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Calendar, MessageSquare, GripVertical, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import TaskDrawer from './TaskDrawer';
import { PRIORITIES, STATUSES, PriorityBadge, LabelChips, formatDue, isOverdue, shortName, apiError } from './taskUi';

/**
 * Kanban board with search, filters, drag-and-drop between columns and a
 * details panel. Admins can move any task; members only their own.
 */
const TaskBoard = ({ search = '', statusFilter = 'all', refreshKey = 0, onTasksLoaded, showFilters = true }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ priority: '', assignee: '', label: '' });
  const [members, setMembers] = useState([]);
  const [openTaskId, setOpenTaskId] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [dragOver, setDragOver] = useState(null);
  const loadedCb = useRef(onTasksLoaded);
  loadedCb.current = onTasksLoaded;

  const filtered = Boolean(search || filters.priority || filters.assignee || filters.label);

  const load = useCallback(async () => {
    try {
      const params = { q: search || undefined, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };
      const { data } = await axios.get('/api/tasks', { params });
      setTasks(data || []);
      setError('');
      loadedCb.current?.(data || [], { filtered });
    } catch (err) {
      setError(apiError(err, 'Could not load tasks'));
    } finally {
      setLoading(false);
    }
  }, [search, filters, filtered]);

  // Debounce typing in the search box
  useEffect(() => {
    const t = setTimeout(load, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, refreshKey, search]);

  useEffect(() => {
    if (isAdmin && showFilters) axios.get('/api/users').then(({ data }) => setMembers(data || [])).catch(() => {});
  }, [isAdmin, showFilters]);

  const canMove = (task) => isAdmin || task.assigned_to === user?.id;

  const moveTask = async (taskId, status) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status === status) return;
    const previous = tasks;
    setTasks((ts) => ts.map((t) => (t.id === taskId ? { ...t, status } : t))); // optimistic
    try {
      await axios.put(`/api/tasks/${taskId}`, { status });
      load();
    } catch (err) {
      setTasks(previous);
      setError(apiError(err, 'Could not move the task'));
    }
  };

  const allLabels = [...new Set(tasks.flatMap((t) => t.labels || []))].sort();
  const visibleStatuses = statusFilter === 'all' ? STATUSES : STATUSES.filter((s) => s.value === statusFilter);
  const select = 'h-9 bg-secondary/50 rounded-lg px-3 border-none text-xs font-semibold cursor-pointer';

  return (
    <div className="space-y-4">
      {showFilters && (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Filter by priority" className={select} value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })}>
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          {isAdmin && (
            <select aria-label="Filter by assignee" className={select} value={filters.assignee} onChange={(e) => setFilters({ ...filters, assignee: e.target.value })}>
              <option value="">Everyone</option>
              <option value="me">Assigned to me</option>
              <option value="none">Unassigned</option>
              {members.map((m) => <option key={m.id} value={m.id}>{shortName(m.email)}</option>)}
            </select>
          )}
          {(allLabels.length > 0 || filters.label) && (
            <select aria-label="Filter by label" className={select} value={filters.label} onChange={(e) => setFilters({ ...filters, label: e.target.value })}>
              <option value="">All labels</option>
              {[...new Set([...allLabels, filters.label].filter(Boolean))].map((l) => <option key={l} value={l}>#{l}</option>)}
            </select>
          )}
          {(filters.priority || filters.assignee || filters.label) && (
            <button onClick={() => setFilters({ priority: '', assignee: '', label: '' })} className="h-9 px-3 rounded-lg text-xs font-semibold text-muted-foreground hover:bg-secondary flex items-center gap-1">
              <X className="w-3.5 h-3.5" /> Clear filters
            </button>
          )}
          <span className="text-xs text-muted-foreground ml-auto hidden md:inline">Drag cards between columns to change status</span>
        </div>
      )}

      {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}</div>}

      {loading ? (
        <div className="grid grid-cols-3 gap-6 animate-pulse">
          {[1, 2, 3].map((i) => <div key={i} className="h-96 glass-card rounded-3xl" />)}
        </div>
      ) : (
        <div className="flex gap-6 overflow-x-auto pb-4 custom-scrollbar">
          {visibleStatuses.map((col) => {
            const columnTasks = tasks.filter((t) => t.status === col.value);
            const isTarget = dragOver === col.value && dragId;
            return (
              <div key={col.value}
                onDragOver={(e) => { if (dragId) { e.preventDefault(); setDragOver(col.value); } }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(null); }}
                onDrop={(e) => { e.preventDefault(); setDragOver(null); if (dragId) moveTask(dragId, col.value); setDragId(null); }}
                className={`flex-1 min-w-[300px] column-card rounded-3xl p-4 flex flex-col gap-4 transition-colors ${isTarget ? 'ring-2 ring-primary/50 bg-primary/5' : ''}`}>
                <div className="flex items-center justify-between px-2">
                  <h4 className="font-bold flex items-center gap-2"><div className={`w-3 h-3 rounded-full ${col.dot}`} />{col.label}</h4>
                  <span className="text-xs bg-secondary text-muted-foreground px-2 py-0.5 rounded-full font-bold">{columnTasks.length}</span>
                </div>
                <div className="flex flex-col gap-3 min-h-[80px]">
                  {columnTasks.length === 0 ? (
                    <div className="p-8 text-center text-sm text-muted-foreground border-2 border-dashed border-border/50 rounded-2xl">
                      {filtered ? 'No matching tasks' : 'No tasks here'}
                    </div>
                  ) : columnTasks.map((task) => (
                    <div key={task.id} role="button" tabIndex={0}
                      draggable={canMove(task)}
                      onDragStart={(e) => { setDragId(task.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', task.id); }}
                      onDragEnd={() => { setDragId(null); setDragOver(null); }}
                      onClick={() => setOpenTaskId(task.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenTaskId(task.id); } }}
                      className={`task-card p-4 rounded-xl border-l-4 border-l-transparent hover:border-l-primary group cursor-pointer text-left ${dragId === task.id ? 'opacity-40' : ''}`}>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <PriorityBadge priority={task.priority} />
                        {canMove(task) && <GripVertical className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 shrink-0" aria-hidden />}
                      </div>
                      <h5 className="font-bold text-sm mb-1 break-words">{task.title}</h5>
                      {task.description && <p className="text-xs text-muted-foreground line-clamp-2 mb-2 break-words">{task.description}</p>}
                      <LabelChips labels={task.labels} />
                      <div className="flex items-center justify-between pt-3 mt-3 border-t border-border/50 text-[11px]">
                        <span className={`flex items-center gap-1 font-bold ${isOverdue(task) ? 'text-destructive' : 'text-primary/70'}`}>
                          <Calendar className="w-3 h-3" />{formatDue(task.due_date) || 'No due date'}
                        </span>
                        <span className="flex items-center gap-3 text-muted-foreground">
                          {task.comment_count > 0 && <span className="flex items-center gap-1"><MessageSquare className="w-3 h-3" />{task.comment_count}</span>}
                          <span className="font-semibold" title={task.assignee_email || 'Unassigned'}>{shortName(task.assignee_email)}</span>
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {openTaskId && <TaskDrawer taskId={openTaskId} onClose={() => setOpenTaskId(null)} onChanged={load} />}
    </div>
  );
};

export default TaskBoard;
