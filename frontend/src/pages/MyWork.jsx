import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Inbox, Calendar } from 'lucide-react';
import Sidebar from '../components/Sidebar';
import ThemeToggle from '../components/ThemeToggle';
import NotificationBell from '../components/NotificationBell';
import TaskDrawer from '../components/TaskDrawer';
import { PriorityBadge, formatDue, parseDay, apiError } from '../components/taskUi';

const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

function groupTasks(tasks) {
  const today = startOfDay(new Date());
  const endOfWeek = new Date(today); endOfWeek.setDate(today.getDate() + (7 - today.getDay()) % 7);
  const groups = { overdue: [], today: [], week: [], later: [], none: [] };
  for (const t of tasks) {
    const due = parseDay(t.due_date);
    if (!due) groups.none.push(t);
    else if (due < today) groups.overdue.push(t);
    else if (due.getTime() === today.getTime()) groups.today.push(t);
    else if (due <= endOfWeek) groups.week.push(t);
    else groups.later.push(t);
  }
  return groups;
}

const GROUPS = [
  ['overdue', 'Overdue', 'text-destructive'],
  ['today', 'Today', 'text-primary'],
  ['week', 'Later this week', ''],
  ['later', 'Later', ''],
  ['none', 'No due date', 'text-muted-foreground'],
];

const MyWork = () => {
  const [tasks, setTasks] = useState(null);
  const [done, setDone] = useState([]);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState('');
  const [openTaskId, setOpenTaskId] = useState(null);

  const load = useCallback(async () => {
    try {
      const [open, finished] = await Promise.all([
        axios.get('/api/tasks', { params: { assignee: 'me', open: 'true', sort: 'due' } }),
        axios.get('/api/tasks', { params: { assignee: 'me', status: 'done', sort: 'updated', limit: 20 } }),
      ]);
      setTasks(open.data);
      setDone(finished.data);
    } catch (err) {
      setError(apiError(err, 'Could not load your tasks'));
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    window.addEventListener('taskflow:tasks-changed', load);
    return () => window.removeEventListener('taskflow:tasks-changed', load);
  }, [load]);

  const groups = tasks ? groupTasks(tasks) : null;

  const Row = ({ t }) => (
    <li>
      <button onClick={() => setOpenTaskId(t.id)} className="w-full flex items-center gap-4 px-4 py-3 hover:bg-secondary/30 text-left">
        <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: t.project_color }} aria-hidden />
        <span className="flex-1 min-w-0">
          <span className={`block font-semibold truncate ${t.status === 'done' ? 'line-through text-muted-foreground' : ''}`}>{t.title}</span>
          <span className="block text-xs text-muted-foreground truncate">{t.project_name} · {t.column_name}</span>
        </span>
        <PriorityBadge priority={t.priority} />
        <span className="text-xs font-semibold w-24 text-right flex items-center justify-end gap-1 text-muted-foreground">
          <Calendar className="w-3 h-3" />{formatDue(t.due_date) || '—'}
        </span>
      </button>
    </li>
  );

  return (
    <div className="flex bg-background min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-y-auto w-full">
        <header className="h-16 border-b border-border px-8 flex items-center justify-between sticky top-0 bg-surface/95 backdrop-blur-xl z-20">
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2"><Inbox className="w-5 h-5 text-primary" /> My work</h2>
          <div className="flex items-center gap-2"><NotificationBell /><ThemeToggle /></div>
        </header>
        <div className="p-8 max-w-4xl mx-auto space-y-6">
          {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}</div>}
          {!groups ? <div className="h-64 glass-card rounded-2xl animate-pulse" /> : tasks.length === 0 ? (
            <div className="glass-card rounded-3xl p-16 text-center">
              <h3 className="text-xl font-bold">You're all caught up</h3>
              <p className="text-muted-foreground mt-2">Nothing is assigned to you right now. Tasks assigned to you in any project show up here.</p>
            </div>
          ) : GROUPS.filter(([k]) => groups[k].length).map(([k, label, cls]) => (
            <section key={k} aria-label={label}>
              <h3 className={`text-sm font-bold uppercase tracking-wider mb-2 ${cls}`}>{label} <span className="text-muted-foreground">({groups[k].length})</span></h3>
              <ul className="glass-card rounded-2xl overflow-hidden divide-y divide-border/50">{groups[k].map((t) => <Row key={t.id} t={t} />)}</ul>
            </section>
          ))}
          {done.length > 0 && (
            <section>
              <button onClick={() => setShowDone((s) => !s)} className="text-sm font-semibold text-muted-foreground hover:text-foreground">
                {showDone ? 'Hide' : 'Show'} recently completed ({done.length})
              </button>
              {showDone && <ul className="glass-card rounded-2xl overflow-hidden divide-y divide-border/50 mt-2">{done.map((t) => <Row key={t.id} t={t} />)}</ul>}
            </section>
          )}
        </div>
      </main>
      {openTaskId && <TaskDrawer taskId={openTaskId} onClose={() => setOpenTaskId(null)} onChanged={load} />}
    </div>
  );
};

export default MyWork;
