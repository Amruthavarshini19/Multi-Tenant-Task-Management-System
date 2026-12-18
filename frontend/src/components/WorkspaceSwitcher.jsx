import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ChevronsUpDown, Check, Plus, Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

/** Shows the current workspace; lets the user switch or create another one. */
const WorkspaceSwitcher = () => {
  const { user, switchOrg, applySession } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [orgs, setOrgs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    axios.get('/api/orgs/mine').then(({ data }) => setOrgs(data)).catch(() => {});
    const onClick = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const go = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      setOpen(false);
      setCreating(false);
      setName('');
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const create = (e) => {
    e.preventDefault();
    go(async () => applySession((await axios.post('/api/orgs', { name })).data));
  };

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-secondary/50 hover:bg-secondary text-left">
        <span className="min-w-0">
          <span className="block text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Workspace</span>
          <span className="block text-sm font-bold truncate">{user?.orgName}</span>
        </span>
        <ChevronsUpDown className="w-4 h-4 text-muted-foreground shrink-0" />
      </button>

      {open && (
        <div role="listbox" className="absolute left-0 right-0 top-full mt-2 z-50 bg-background border border-border rounded-xl shadow-xl p-1.5 space-y-0.5">
          {orgs.map((o) => (
            <button key={o.id} role="option" aria-selected={o.current} disabled={busy}
              onClick={() => (o.current ? setOpen(false) : go(() => switchOrg(o.id)))}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg hover:bg-secondary text-left">
              <span className="min-w-0">
                <span className="block text-sm font-semibold truncate">{o.name}</span>
                <span className="block text-[10px] uppercase text-muted-foreground">{o.role}</span>
              </span>
              {o.current && <Check className="w-4 h-4 text-primary shrink-0" />}
            </button>
          ))}
          <div className="border-t border-border my-1" />
          {creating ? (
            <form onSubmit={create} className="p-2 space-y-2">
              <input autoFocus required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)}
                placeholder="New workspace name" className="h-9 w-full rounded-lg bg-secondary/50 px-3 text-sm border-none" />
              {error && <p className="text-xs text-destructive">{error}</p>}
              <button disabled={busy} className="h-9 w-full rounded-lg bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create workspace'}
              </button>
            </form>
          ) : (
            <button onClick={() => setCreating(true)} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-secondary text-sm font-semibold text-primary">
              <Plus className="w-4 h-4" /> New workspace
            </button>
          )}
          {error && !creating && <p className="text-xs text-destructive px-3 pb-2">{error}</p>}
        </div>
      )}
    </div>
  );
};

export default WorkspaceSwitcher;
