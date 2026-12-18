import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useProjects } from '../contexts/ProjectsContext';
import WorkspaceSwitcher from './WorkspaceSwitcher';
import ProjectModal from './ProjectModal';
import { LayoutDashboard, CheckSquare, History, User, LogOut, Settings, CreditCard, Plus, Lock, Inbox } from 'lucide-react';

const linkClass = ({ isActive }) =>
  `flex items-center gap-3 px-3 py-2 rounded-xl transition-all duration-200 text-sm ${
    isActive ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20' : 'hover:bg-secondary text-muted-foreground hover:text-foreground'
  }`;

const Sidebar = () => {
  const { user, logout } = useAuth();
  const { projects, reload } = useProjects();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const isAdmin = user?.role === 'admin';

  const navItems = [
    { icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard' },
    { icon: Inbox, label: 'My work', path: '/my-work' },
    { icon: User, label: 'Members', path: '/members' },
    ...(isAdmin ? [{ icon: History, label: 'Audit Logs', path: '/audit' }] : []),
    { icon: CreditCard, label: 'Plan & Billing', path: '/billing' },
    { icon: Settings, label: 'Settings', path: '/settings' },
  ];

  return (
    <aside className="w-64 h-screen sidebar-nav flex flex-col p-4 sticky top-0 z-30 shrink-0">
      <div className="flex items-center gap-3 px-2 mb-5">
        <div className="bg-primary p-1.5 rounded-lg flex items-center justify-center">
          <CheckSquare className="w-6 h-6 text-white" />
        </div>
        <div>
          <h1 className="font-bold text-lg leading-tight uppercase tracking-wider italic">TaskFlow</h1>
          <p className="text-[10px] text-muted-foreground uppercase font-semibold tracking-widest bg-secondary/50 px-1 rounded">Task management</p>
        </div>
      </div>

      <div className="mb-4"><WorkspaceSwitcher /></div>

      <nav className="flex-1 overflow-y-auto space-y-5 -mx-1 px-1" aria-label="Main">
        <div className="space-y-1">
          {navItems.map((item) => (
            <NavLink key={item.path} to={item.path} className={linkClass}>
              <item.icon className="w-4 h-4" />
              <span className="font-medium">{item.label}</span>
            </NavLink>
          ))}
        </div>

        <div>
          <div className="flex items-center justify-between px-3 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Projects</span>
            {isAdmin && (
              <button onClick={() => setCreating(true)} className="p-1 rounded-md hover:bg-secondary text-muted-foreground" aria-label="New project" title="New project">
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="space-y-0.5">
            {projects.map((p) => (
              <NavLink key={p.id} to={`/projects/${p.id}`} className={linkClass}>
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: p.color }} />
                <span className="truncate font-medium">{p.name}</span>
                {p.is_private && <Lock className="w-3 h-3 shrink-0 opacity-60" aria-label="Private" />}
              </NavLink>
            ))}
            {projects.length === 0 && <p className="px-3 text-xs text-muted-foreground">No projects yet</p>}
          </div>
        </div>
      </nav>

      <div className="pt-4 mt-4 border-t border-border space-y-2">
        <div className="px-3 py-2 rounded-2xl bg-foreground/[0.03] border border-border/50 flex items-center gap-3">
          <div className="w-8 h-8 rounded-full premium-gradient flex items-center justify-center text-white text-xs font-bold shrink-0">
            {user?.email?.charAt(0).toUpperCase()}
          </div>
          <div className="overflow-hidden">
            <p className="font-semibold text-sm truncate">{user?.email?.split('@')[0] || 'User'}</p>
            <p className="text-xs text-muted-foreground capitalize">{user?.role}</p>
          </div>
        </div>
        <button onClick={logout}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-all duration-200">
          <LogOut className="w-4 h-4" />
          <span className="font-medium">Sign Out</span>
        </button>
      </div>

      <ProjectModal isOpen={creating} onClose={() => setCreating(false)}
        onSaved={async (p) => { await reload(); navigate(`/projects/${p.id}`); }} />
    </aside>
  );
};

export default Sidebar;
