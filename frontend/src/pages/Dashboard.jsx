import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useAuth } from '../contexts/AuthContext';
import Sidebar from '../components/Sidebar';
import ThemeToggle from '../components/ThemeToggle';
import TaskModal from '../components/TaskModal';
import TaskBoard from '../components/TaskBoard';
import { isOverdue } from '../components/taskUi';
import { useNavigate } from 'react-router-dom';
import { 
  Plus, 
  Search, 
  Circle, 
  CheckCircle2, 
  Clock, 
  AlertCircle,
  MoreVertical,
  Calendar,
  User,
  CheckSquare,
  LayoutDashboard
} from 'lucide-react';

const Dashboard = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [activities, setActivities] = useState([]);
  const [stats, setStats] = useState({ total: 0, todo: 0, inProgress: 0, completed: 0, overdue: 0 });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [billing, setBilling] = useState(null);

  useEffect(() => {
    axios.get('/api/billing').then(({ data }) => setBilling(data)).catch(() => {});
  }, [refreshKey]);

  const fetchActivity = async () => {
    if (user?.role !== 'admin') return;
    try {
      const { data } = await axios.get('/api/audit', { params: { limit: 5 } });
      setActivities(data.items || []);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => { fetchActivity(); }, [refreshKey]);

  // Stats always describe the whole workspace, not the current search
  const onTasksLoaded = (tasksData, { filtered }) => {
    if (filtered) return;
    setStats({
      total: tasksData.length,
      todo: tasksData.filter(t => t.status === 'todo').length,
      inProgress: tasksData.filter(t => t.status === 'in_progress').length,
      completed: tasksData.filter(t => t.status === 'done').length,
      overdue: tasksData.filter(isOverdue).length,
    });
    fetchActivity();
  };

  const completionRate = stats.total ? `${Math.round((stats.completed / stats.total) * 100)}%` : '—';

  const StatCard = ({ title, value, icon: Icon, color, note, noteTone = 'neutral' }) => (
    <div className="premium-card p-6 rounded-2xl relative overflow-hidden group">
      <div className={`absolute top-0 right-0 w-32 h-32 -mr-16 -mt-16 rounded-full opacity-10 group-hover:scale-110 transition-transform duration-500`} style={{ backgroundColor: color }} />
      <div className="flex items-center justify-between mb-4">
        <div className={`p-3 rounded-xl`} style={{ backgroundColor: `${color}15`, color: color }}>
          <Icon className="w-6 h-6" />
        </div>
        {note && (
          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
            noteTone === 'warn' ? 'text-orange-500 bg-orange-500/10'
            : noteTone === 'good' ? 'text-green-500 bg-green-500/10'
            : 'text-muted-foreground bg-secondary'}`}>{note}</span>
        )}
      </div>
      <div>
        <p className="text-sm text-muted-foreground font-medium">{title}</p>
        <h3 className="text-3xl font-bold mt-1 tracking-tight">{value}</h3>
      </div>
    </div>
  );

  return (
    <div className="flex bg-background min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-y-auto w-full">
        <header className="h-16 border-b border-border shadow-sm shadow-foreground/5 px-8 flex items-center justify-between sticky top-0 bg-surface/95 backdrop-blur-xl z-20">
          <div className="flex items-center gap-4">
            <h2 className="text-xl font-bold tracking-tight">Project Overview - {user?.orgName || 'Enterprise Workspace'}</h2>
            <div className="h-4 w-[1px] bg-border" />
            <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <span className="text-primary">{user?.orgName || 'Enterprise'}</span>
              <span>/</span>
              <span>Workspace</span>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="relative hidden md:block">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
              <input 
                type="search" 
                aria-label="Search tasks"
                placeholder="Search tasks..." 
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10 pr-4 h-10 w-64 rounded-xl bg-secondary/50 text-sm focus:w-80 transition-all border-none"
              />
            </div>
            <ThemeToggle />
            {user?.role === 'admin' && (
              <button 
                onClick={() => setIsModalOpen(true)}
                className="bg-primary text-primary-foreground h-10 px-4 rounded-xl font-semibold text-sm flex items-center gap-2 hover:opacity-90 active:scale-95 transition-all"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">New Task</span>
              </button>
            )}
          </div>
        </header>

        <TaskModal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          onTaskCreated={() => setRefreshKey(k => k + 1)} 
        />

        <div className="p-8 space-y-8 max-w-7xl mx-auto">
          {/* Stats Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <StatCard title="Total Tasks" value={stats.total} icon={CheckSquare} color="#9d4edd"
              note={`${stats.todo} to do`} />
            <StatCard title="In Progress" value={stats.inProgress} icon={Clock} color="#ff9f1c"
              note={stats.overdue ? `${stats.overdue} overdue` : 'None overdue'} noteTone={stats.overdue ? 'warn' : 'good'} />
            <StatCard title="Completion Rate" value={completionRate} icon={CheckCircle2} color="#2ec4b6"
              note={`${stats.completed} done`} noteTone={stats.completed ? 'good' : 'neutral'} />
          </div>

          <div className="grid lg:grid-cols-3 gap-8">
            {/* Kanban Board Container */}
            <div className="lg:col-span-2">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold flex items-center gap-2">
                  Sprint Board
                </h3>
              </div>
              
              <TaskBoard search={search} refreshKey={refreshKey} onTasksLoaded={onTasksLoaded} />
            </div>

            {/* Side Panel: Activity & Info */}
            <div className="space-y-8">
              <div className="glass-card p-6 rounded-3xl bg-primary/5 border-primary/10">
                <h3 className="font-bold flex items-center gap-2 mb-4">
                   Team Activity
                </h3>
                <div className="space-y-6">
                  {user?.role === 'admin' && activities.length === 0 && (
                    <p className="text-sm text-muted-foreground">No activity yet.</p>
                  )}
                  {user?.role === 'admin' ? activities.slice(0, 5).map(act => (
                    <div key={act.id} className="flex gap-4 relative">
                      <div className="absolute left-4 top-8 bottom-[-24px] w-[1px] bg-border last:hidden" />
                      <div className="w-8 h-8 rounded-full bg-secondary border border-border flex items-center justify-center relative z-10 shrink-0">
                        <User className="w-4 h-4" />
                      </div>
                      <div className="text-sm">
                        <p className="font-semibold text-xs tracking-wider uppercase text-primary/80">{act.action}</p>
                        <p className="text-xs font-medium mt-0.5">{act.actor_email || 'Deleted user'}</p>
                        {(act.task_title || act.diff?.title || act.diff?.email) && (
                          <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{act.task_title || act.diff?.title || act.diff?.email}</p>
                        )}
                        <p className="text-xs text-muted-foreground mt-1">{new Date(act.created_at).toLocaleString()}</p>
                      </div>
                    </div>
                  )) : (
                    <p className="text-sm text-muted-foreground">Admin-only tracking feature.</p>
                  )}
                </div>
                {user?.role === 'admin' && (
                  <button onClick={() => navigate('/audit')} className="w-full mt-8 py-2.5 rounded-xl border border-border text-sm font-bold hover:bg-secondary transition-colors">
                    Full Activity Log
                  </button>
                )}
              </div>

              {billing?.plan === 'free' && (
                <div className="premium-gradient p-6 rounded-3xl text-white shadow-xl shadow-primary/20">
                  <CheckSquare className="w-10 h-10 mb-4 opacity-80" />
                  <h4 className="text-xl font-bold mb-2">You're on the Free plan</h4>
                  <p className="text-white/80 text-sm mb-1">
                    {billing.usage.members + billing.usage.pending_invites} of {billing.plans.free.limits.members} members ·{' '}
                    {billing.usage.tasks} of {billing.plans.free.limits.tasks} tasks
                  </p>
                  <p className="text-white/80 text-sm mb-6">Pro removes the limits for ₹{billing.plans.pro.priceInr}/month.</p>
                  <button onClick={() => navigate('/billing')} className="w-full py-3 bg-white text-primary rounded-xl font-bold text-sm hover:bg-white/90 active:scale-95 transition-all">
                    {user?.role === 'admin' ? 'See plans' : 'View plan'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};


export default Dashboard;
