import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import { CheckSquare, Clock, CheckCircle2, AlertTriangle, Plus, User, Lock, ArrowRight } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useProjects } from '../contexts/ProjectsContext';
import Sidebar from '../components/Sidebar';
import ThemeToggle from '../components/ThemeToggle';
import NotificationBell from '../components/NotificationBell';
import TaskModal from '../components/TaskModal';
import TaskDrawer from '../components/TaskDrawer';
import ProjectModal from '../components/ProjectModal';
import OnboardingChecklist from '../components/OnboardingChecklist';
import { PriorityBadge, formatDue, isOverdue } from '../components/taskUi';

const StatCard = ({ title, value, icon: Icon, color, note, tone = 'neutral' }) => (
  <div className="premium-card p-5 rounded-2xl">
    <div className="flex items-center justify-between mb-3">
      <div className="p-2.5 rounded-xl" style={{ backgroundColor: `${color}15`, color }}><Icon className="w-5 h-5" /></div>
      {note && <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${tone === 'warn' ? 'text-orange-500 bg-orange-500/10' : tone === 'good' ? 'text-green-500 bg-green-500/10' : 'text-muted-foreground bg-secondary'}`}>{note}</span>}
    </div>
    <p className="text-sm text-muted-foreground font-medium">{title}</p>
    <h3 className="text-3xl font-bold mt-1 tracking-tight">{value}</h3>
  </div>
);

const Dashboard = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const navigate = useNavigate();
  const { projects, reload: reloadProjects } = useProjects();
  const [stats, setStats] = useState(null);
  const [mine, setMine] = useState([]);
  const [activities, setActivities] = useState([]);
  const [billing, setBilling] = useState(null);
  const [creatingTask, setCreatingTask] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [openTaskId, setOpenTaskId] = useState(null);

  const load = useCallback(async () => {
    const [s, m, b, a] = await Promise.allSettled([
      axios.get('/api/tasks/stats'),
      axios.get('/api/tasks', { params: { assignee: 'me', open: 'true', sort: 'due', limit: 6 } }),
      axios.get('/api/billing'),
      isAdmin ? axios.get('/api/audit', { params: { limit: 6 } }) : Promise.resolve({ data: { items: [] } }),
    ]);
    if (s.status === 'fulfilled') setStats(s.value.data);
    if (m.status === 'fulfilled') setMine(m.value.data);
    if (b.status === 'fulfilled') setBilling(b.value.data);
    if (a.status === 'fulfilled') setActivities(a.value.data.items || []);
    reloadProjects();
  }, [isAdmin, reloadProjects]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    window.addEventListener('taskflow:tasks-changed', load);
    return () => window.removeEventListener('taskflow:tasks-changed', load);
  }, [load]);

  const open = stats ? stats.todo + stats.in_progress : 0;
  const rate = stats?.total ? `${Math.round((stats.done / stats.total) * 100)}%` : '—';

  return (
    <div className="flex bg-background min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-y-auto w-full min-w-0">
        <header className="h-16 border-b border-border px-8 flex items-center justify-between sticky top-0 bg-surface/95 backdrop-blur-xl z-20">
          <h2 className="text-xl font-bold tracking-tight truncate">Overview · {user?.orgName}</h2>
          <div className="flex items-center gap-2">
            <NotificationBell />
            <ThemeToggle />
            {isAdmin && projects.length > 0 && (
              <button onClick={() => setCreatingTask(true)} className="bg-primary text-primary-foreground h-10 px-4 rounded-xl font-semibold text-sm flex items-center gap-2 hover:opacity-90">
                <Plus className="w-4 h-4" /> New Task
              </button>
            )}
          </div>
        </header>

        <div className="p-8 space-y-8 max-w-7xl mx-auto">
          <OnboardingChecklist stats={stats} projects={projects} onAction={(a) => a === 'project' ? setCreatingProject(true) : a === 'task' ? setCreatingTask(true) : navigate(a)} />

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard title="Open tasks" value={open} icon={CheckSquare} color="#9d4edd" note={stats ? `${stats.in_progress} in progress` : null} />
            <StatCard title="Overdue" value={stats?.overdue ?? 0} icon={AlertTriangle} color="#ef4444"
              note={stats?.overdue ? 'needs attention' : 'none'} tone={stats?.overdue ? 'warn' : 'good'} />
            <StatCard title="Done this week" value={stats?.done_this_week ?? 0} icon={CheckCircle2} color="#2ec4b6" />
            <StatCard title="Completion rate" value={rate} icon={Clock} color="#ff9f1c" note={stats ? `${stats.done} of ${stats.total}` : null} />
          </div>

          <div className="grid lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-8">
              <section>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold">Projects</h3>
                  {isAdmin && <button onClick={() => setCreatingProject(true)} className="text-sm font-semibold text-primary flex items-center gap-1"><Plus className="w-4 h-4" /> New project</button>}
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  {projects.map((p) => {
                    const pct = p.task_count ? Math.round((p.done_count / p.task_count) * 100) : 0;
                    return (
                      <Link key={p.id} to={`/projects/${p.id}`} className="premium-card rounded-2xl p-5 hover:border-primary/40 border border-transparent transition-colors">
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rounded" style={{ backgroundColor: p.color }} />
                          <span className="font-bold truncate">{p.name}</span>
                          {p.is_private && <Lock className="w-3.5 h-3.5 text-muted-foreground" aria-label="Private" />}
                        </div>
                        {p.description && <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{p.description}</p>}
                        <div className="mt-4 h-2 rounded-full bg-secondary overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: p.color }} />
                        </div>
                        <div className="flex justify-between mt-2 text-xs text-muted-foreground">
                          <span>{p.done_count} of {p.task_count} done</span>
                          {p.overdue_count > 0 && <span className="text-destructive font-semibold">{p.overdue_count} overdue</span>}
                        </div>
                      </Link>
                    );
                  })}
                  {projects.length === 0 && (
                    <div className="sm:col-span-2 glass-card rounded-2xl p-10 text-center text-muted-foreground">
                      {isAdmin ? 'Create your first project to start adding tasks.' : "You haven't been added to any projects yet."}
                    </div>
                  )}
                </div>
              </section>

              <section>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold">Assigned to me</h3>
                  <Link to="/my-work" className="text-sm font-semibold text-primary flex items-center gap-1">My work <ArrowRight className="w-4 h-4" /></Link>
                </div>
                <ul className="glass-card rounded-2xl overflow-hidden divide-y divide-border/50">
                  {mine.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing assigned to you right now.</li>}
                  {mine.map((t) => (
                    <li key={t.id}>
                      <button onClick={() => setOpenTaskId(t.id)} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-secondary/30 text-left">
                        <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: t.project_color }} />
                        <span className="flex-1 min-w-0 truncate font-semibold">{t.title}</span>
                        <PriorityBadge priority={t.priority} />
                        <span className={`text-xs font-semibold w-24 text-right ${isOverdue(t) ? 'text-destructive' : 'text-muted-foreground'}`}>{formatDue(t.due_date) || '—'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <div className="space-y-8">
              {isAdmin && (
                <section className="glass-card p-6 rounded-3xl bg-primary/5 border-primary/10">
                  <h3 className="font-bold mb-4">Team activity</h3>
                  <div className="space-y-5">
                    {activities.length === 0 && <p className="text-sm text-muted-foreground">No activity yet.</p>}
                    {activities.map((act) => (
                      <div key={act.id} className="flex gap-3">
                        <div className="w-8 h-8 rounded-full bg-secondary border border-border flex items-center justify-center shrink-0"><User className="w-4 h-4" /></div>
                        <div className="text-sm min-w-0">
                          <p className="font-semibold text-[11px] tracking-wider uppercase text-primary/80">{act.action}</p>
                          <p className="text-xs font-medium truncate">{act.actor_email || 'Former member'}</p>
                          {(act.task_title || act.diff?.title || act.diff?.name || act.diff?.email) && (
                            <p className="text-xs text-muted-foreground truncate">{act.task_title || act.diff?.title || act.diff?.name || act.diff?.email}</p>
                          )}
                          <p className="text-[11px] text-muted-foreground mt-0.5">{new Date(act.created_at).toLocaleString()}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                  <button onClick={() => navigate('/audit')} className="w-full mt-6 py-2.5 rounded-xl border border-border text-sm font-bold hover:bg-secondary">Full activity log</button>
                </section>
              )}

              {billing?.plan === 'free' && (
                <section className="premium-gradient p-6 rounded-3xl text-white shadow-xl shadow-primary/20">
                  <h4 className="text-lg font-bold mb-2">You're on the Free plan</h4>
                  <p className="text-white/80 text-sm mb-1">
                    {billing.usage.members + billing.usage.pending_invites} of {billing.plans.free.limits.members} members ·{' '}
                    {billing.usage.tasks} of {billing.plans.free.limits.tasks} tasks
                  </p>
                  <p className="text-white/80 text-sm mb-5">Pro removes the limits for ₹{billing.plans.pro.priceInr}/month.</p>
                  <button onClick={() => navigate('/billing')} className="w-full py-2.5 bg-white text-primary rounded-xl font-bold text-sm hover:bg-white/90">
                    {isAdmin ? 'See plans' : 'View plan'}
                  </button>
                </section>
              )}
            </div>
          </div>
        </div>
      </main>

      <TaskModal isOpen={creatingTask} onClose={() => setCreatingTask(false)} onTaskCreated={load} />
      <ProjectModal isOpen={creatingProject} onClose={() => setCreatingProject(false)}
        onSaved={async (p) => { await reloadProjects(); navigate(`/projects/${p.id}`); }} />
      {openTaskId && <TaskDrawer taskId={openTaskId} onClose={() => setOpenTaskId(null)} onChanged={load} />}
    </div>
  );
};

export default Dashboard;
