import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { Plus, Settings2, Lock, LayoutGrid, List as ListIcon } from 'lucide-react';
import Sidebar from '../components/Sidebar';
import ThemeToggle from '../components/ThemeToggle';
import TaskBoard from '../components/TaskBoard';
import TaskList from '../components/TaskList';
import TaskModal from '../components/TaskModal';
import TaskFilters from '../components/TaskFilters';
import ProjectSettings from '../components/ProjectSettings';
import NotificationBell from '../components/NotificationBell';
import { useAuth } from '../contexts/AuthContext';
import { useProjects } from '../contexts/ProjectsContext';
import { apiError } from '../components/taskUi';

const viewKey = (id) => `taskflow:view:${id}`;

const Project = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { reload: reloadProjects } = useProjects();
  const isAdmin = user?.role === 'admin';
  const [project, setProject] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState({});
  const [labels, setLabels] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [view, setView] = useState(() => { try { return localStorage.getItem(viewKey(id)) || 'board'; } catch { return 'board'; } });

  const load = useCallback(() => axios.get(`/api/projects/${id}`)
    .then(({ data }) => { setProject(data); setError(''); })
    .catch((err) => setError(apiError(err, 'Could not open this project'))), [id]);

  useEffect(() => { setProject(null); setQuery({}); load(); }, [load]);
  // Columns or settings changed elsewhere
  useEffect(() => {
    const onChange = (e) => { if (e.detail?.projectId === id) load(); };
    window.addEventListener('taskflow:projects-changed', onChange);
    return () => window.removeEventListener('taskflow:projects-changed', onChange);
  }, [id, load]);
  useEffect(() => { try { localStorage.setItem(viewKey(id), view); } catch { /* storage unavailable */ } }, [id, view]);

  const onTasksLoaded = (tasks) => setLabels((old) => [...new Set([...old, ...tasks.flatMap((t) => t.labels || [])])].sort());

  return (
    <div className="flex bg-background min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-y-auto w-full min-w-0">
        <header className="min-h-16 border-b border-border px-8 py-3 flex items-center justify-between gap-4 sticky top-0 bg-surface/95 backdrop-blur-xl z-20">
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight flex items-center gap-2 truncate">
              {project && <span className="w-3 h-3 rounded shrink-0" style={{ backgroundColor: project.color }} />}
              {project?.name || ' '}
              {project?.is_private && <span className="text-[10px] font-bold uppercase bg-secondary px-2 py-0.5 rounded-full flex items-center gap-1"><Lock className="w-3 h-3" />Private</span>}
            </h2>
            {project?.description && <p className="text-xs text-muted-foreground truncate max-w-xl">{project.description}</p>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <NotificationBell />
            <ThemeToggle />
            {isAdmin && project && (
              <>
                <button onClick={() => setSettingsOpen(true)} className="h-10 w-10 rounded-xl border border-border flex items-center justify-center hover:bg-secondary" aria-label="Project settings" title="Project settings">
                  <Settings2 className="w-4 h-4" />
                </button>
                <button onClick={() => setCreating(true)} className="bg-primary text-primary-foreground h-10 px-4 rounded-xl font-semibold text-sm flex items-center gap-2 hover:opacity-90">
                  <Plus className="w-4 h-4" /> New Task
                </button>
              </>
            )}
          </div>
        </header>

        <div className="p-8 space-y-5">
          {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}</div>}
          {project && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <TaskFilters value={query} onChange={setQuery} labels={labels} />
                <div role="tablist" aria-label="View" className="flex bg-secondary/50 rounded-lg p-1">
                  {[['board', 'Board', LayoutGrid], ['list', 'List', ListIcon]].map(([v, label, Icon]) => (
                    <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                      className={`h-7 px-3 rounded-md text-xs font-bold flex items-center gap-1.5 ${view === v ? 'bg-card shadow-sm' : 'text-muted-foreground'}`}>
                      <Icon className="w-3.5 h-3.5" /> {label}
                    </button>
                  ))}
                </div>
              </div>
              {view === 'board'
                ? <TaskBoard project={project} query={query} refreshKey={refreshKey} onTasksLoaded={onTasksLoaded} />
                : <TaskList query={{ ...query, projectId: project.id }} refreshKey={refreshKey} onTasksLoaded={onTasksLoaded} />}
            </>
          )}
        </div>
      </main>

      {project && (
        <TaskModal isOpen={creating} onClose={() => setCreating(false)} projectId={project.id}
          onTaskCreated={() => setRefreshKey((k) => k + 1)} />
      )}
      {settingsOpen && project && (
        <ProjectSettings project={project} onClose={() => setSettingsOpen(false)}
          onChanged={(p) => { setProject(p); setRefreshKey((k) => k + 1); reloadProjects(); }}
          onDeleted={async () => { setSettingsOpen(false); const list = await reloadProjects(); navigate(list[0] ? `/projects/${list[0].id}` : '/dashboard'); }} />
      )}
    </div>
  );
};

export default Project;
