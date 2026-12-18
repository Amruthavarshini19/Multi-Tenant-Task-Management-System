import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { ArrowUp, ArrowDown, MessageSquare } from 'lucide-react';
import TaskDrawer from './TaskDrawer';
import { PriorityBadge, LabelChips, formatDue, isOverdue, shortName, apiError, parseDay } from './taskUi';

const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
const COLUMNS = [
  { key: 'title', label: 'Task', get: (t) => t.title.toLowerCase() },
  { key: 'project', label: 'Project', get: (t) => t.project_name.toLowerCase(), optional: true },
  { key: 'column', label: 'Status', get: (t) => t.column_name.toLowerCase() },
  { key: 'assignee', label: 'Assignee', get: (t) => (t.assignee_email || '~').toLowerCase() },
  { key: 'priority', label: 'Priority', get: (t) => PRIORITY_RANK[t.priority] },
  { key: 'due', label: 'Due', get: (t) => parseDay(t.due_date)?.getTime() ?? Infinity },
  { key: 'updated', label: 'Updated', get: (t) => -new Date(t.updated_at).getTime() },
];

/** Sortable table of tasks. `query` is passed to GET /api/tasks. */
const TaskList = ({ query = {}, refreshKey = 0, onTasksLoaded, showProject = !query.projectId, emptyText = 'No tasks match.' }) => {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sort, setSort] = useState({ key: 'due', dir: 1 });
  const [openTaskId, setOpenTaskId] = useState(null);
  const loadedCb = useRef(onTasksLoaded);
  loadedCb.current = onTasksLoaded;
  const queryKey = JSON.stringify(query);

  const load = useCallback(async () => {
    try {
      const params = Object.fromEntries(Object.entries(JSON.parse(queryKey)).filter(([, v]) => v));
      const { data } = await axios.get('/api/tasks', { params });
      setTasks(data);
      setError('');
      loadedCb.current?.(data);
    } catch (err) {
      setError(apiError(err, 'Could not load tasks'));
    } finally {
      setLoading(false);
    }
  }, [queryKey]);

  useEffect(() => {
    const t = setTimeout(load, JSON.parse(queryKey).q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, refreshKey, queryKey]);

  useEffect(() => {
    window.addEventListener('taskflow:tasks-changed', load);
    return () => window.removeEventListener('taskflow:tasks-changed', load);
  }, [load]);

  const cols = COLUMNS.filter((c) => !c.optional || showProject);
  const sorted = useMemo(() => {
    const col = COLUMNS.find((c) => c.key === sort.key);
    return [...tasks].sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [tasks, sort]);

  if (loading) return <div className="h-64 glass-card rounded-2xl animate-pulse" />;

  return (
    <div className="space-y-3">
      {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}</div>}
      <div className="glass-card rounded-2xl overflow-x-auto border-border/50">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              {cols.map((c) => (
                <th key={c.key} scope="col" aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} className="px-4 py-3 font-bold text-xs uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                  <button onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? -s.dir : 1 }))} className="flex items-center gap-1 hover:text-foreground">
                    {c.label}
                    {sort.key === c.key && (sort.dir === 1 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && (
              <tr><td colSpan={cols.length} className="px-4 py-12 text-center text-muted-foreground">{emptyText}</td></tr>
            )}
            {sorted.map((t) => (
              <tr key={t.id} onClick={() => setOpenTaskId(t.id)} className="border-b border-border/50 last:border-0 hover:bg-secondary/30 cursor-pointer">
                <td className="px-4 py-3 max-w-[360px]">
                  <button className="font-semibold text-left hover:underline break-words" onClick={(e) => { e.stopPropagation(); setOpenTaskId(t.id); }}>{t.title}</button>
                  <div className="flex items-center gap-2 mt-1">
                    <LabelChips labels={t.labels} />
                    {t.comment_count > 0 && <span className="text-[11px] text-muted-foreground flex items-center gap-1"><MessageSquare className="w-3 h-3" />{t.comment_count}</span>}
                  </div>
                </td>
                {showProject && <td className="px-4 py-3 whitespace-nowrap"><span className="flex items-center gap-2"><span className="w-2 h-2 rounded-sm" style={{ backgroundColor: t.project_color }} />{t.project_name}</span></td>}
                <td className="px-4 py-3 whitespace-nowrap">{t.column_name}</td>
                <td className="px-4 py-3 whitespace-nowrap">{shortName(t.assignee_email)}</td>
                <td className="px-4 py-3"><PriorityBadge priority={t.priority} /></td>
                <td className={`px-4 py-3 whitespace-nowrap font-semibold ${isOverdue(t) ? 'text-destructive' : ''}`}>{formatDue(t.due_date) || '—'}</td>
                <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{new Date(t.updated_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {openTaskId && <TaskDrawer taskId={openTaskId} onClose={() => setOpenTaskId(null)} onChanged={load} />}
    </div>
  );
};

export default TaskList;
