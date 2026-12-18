import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import Sidebar from '../components/Sidebar';
import ThemeToggle from '../components/ThemeToggle';
import TaskModal from '../components/TaskModal';
import TaskBoard from '../components/TaskBoard';
import { Plus, Search } from 'lucide-react';

const MyTasks = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [counts, setCounts] = useState({ all: 0, todo: 0, in_progress: 0, done: 0 });

  const onTasksLoaded = (tasks) => setCounts({
    all: tasks.length,
    todo: tasks.filter((t) => t.status === 'todo').length,
    in_progress: tasks.filter((t) => t.status === 'in_progress').length,
    done: tasks.filter((t) => t.status === 'done').length,
  });

  const FilterButton = ({ label, value }) => (
    <button
      onClick={() => setFilter(value)}
      aria-pressed={filter === value}
      className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 ${filter === value ? 'bg-primary text-white shadow-md' : 'bg-secondary/50 text-muted-foreground hover:bg-secondary'}`}
    >
      {label} <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${filter === value ? 'bg-white/20' : 'bg-background'}`}>{counts[value]}</span>
    </button>
  );

  return (
    <div className="flex bg-background min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-y-auto w-full">
        <header className="h-16 border-b border-border shadow-sm shadow-foreground/5 px-8 flex items-center justify-between sticky top-0 bg-surface/95 backdrop-blur-xl z-20">
          <h2 className="text-xl font-bold tracking-tight">{isAdmin ? 'All Tasks' : 'My Tasks'} - {user?.orgName || 'Workspace'}</h2>
          <div className="flex items-center gap-4">
            <div className="relative hidden md:block">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
              <input type="search" aria-label="Search tasks" placeholder="Search tasks..." value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10 pr-4 h-10 w-64 rounded-xl bg-secondary/50 text-sm border-none" />
            </div>
            <ThemeToggle />
            {isAdmin && (
              <button onClick={() => setIsModalOpen(true)}
                className="bg-primary text-primary-foreground h-10 px-4 rounded-xl font-semibold text-sm flex items-center gap-2 hover:opacity-90 active:scale-95 transition-all">
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Create Task</span>
              </button>
            )}
          </div>
        </header>

        <TaskModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onTaskCreated={() => setRefreshKey((k) => k + 1)} />

        <div className="p-8 max-w-7xl mx-auto space-y-6">
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide">
            <FilterButton label="All Tasks" value="all" />
            <FilterButton label="To Do" value="todo" />
            <FilterButton label="In Progress" value="in_progress" />
            <FilterButton label="Done" value="done" />
          </div>
          <TaskBoard search={search} statusFilter={filter} refreshKey={refreshKey} onTasksLoaded={onTasksLoaded} />
        </div>
      </main>
    </div>
  );
};

export default MyTasks;
