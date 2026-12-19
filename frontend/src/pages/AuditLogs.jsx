import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import Sidebar from '../components/Sidebar';
import ThemeToggle from '../components/ThemeToggle';
import NotificationBell from '../components/NotificationBell';
import { History, User, Activity, ChevronDown, Download, Search, Loader2 } from 'lucide-react';
import { apiError, displayEmail } from '../components/taskUi';

const ACTION_GROUPS = [
  { value: '', label: 'All events' },
  { value: 'task', label: 'Tasks' },
  { value: 'comment', label: 'Comments' },
  { value: 'member', label: 'Members' },
  { value: 'invite', label: 'Invitations' },
  { value: 'workspace', label: 'Workspace' },
  { value: 'billing', label: 'Billing' },
];

const actionStyle = (action) => {
  if (/created|joined|sent|added/.test(action)) return 'bg-green-500/10 text-green-500 border-green-500/20';
  if (/deleted|removed|revoked|left|cancel/.test(action)) return 'bg-red-500/10 text-red-500 border-red-500/20';
  return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
};

const describe = (log) => {
  const d = log.diff || {};
  if (log.entity_type === 'task') return log.task_title || d.title || `Task ${log.entity_id.slice(0, 8)} (deleted)`;
  if (d.email) return d.role ? `${d.email} · ${d.role}` : d.email;
  if (d.name) return d.name;
  if (d.plan) return `Plan: ${d.plan}`;
  return `${log.entity_type} ${log.entity_id.slice(0, 8)}`;
};

const ChangeList = ({ diff }) => {
  if (!diff) return <p className="text-xs text-muted-foreground">No extra details.</p>;
  if (diff.changes) {
    return (
      <ul className="text-xs space-y-1">
        {Object.entries(diff.changes).map(([field, { from, to }]) => (
          <li key={field}><span className="font-semibold">{field.replace('_', ' ')}</span>: <span className="line-through text-muted-foreground">{JSON.stringify(from)}</span> → {JSON.stringify(to)}</li>
        ))}
      </ul>
    );
  }
  return <pre className="text-xs whitespace-pre-wrap break-all text-muted-foreground">{JSON.stringify(diff, null, 2)}</pre>;
};

const AuditLogs = () => {
  const [logs, setLogs] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(null);
  const [filters, setFilters] = useState({ q: '', action: '', from: '', to: '' });
  const [query, setQuery] = useState(filters);

  // Wait for typing to pause before searching
  useEffect(() => {
    const t = setTimeout(() => setQuery(filters), filters.q !== query.q ? 300 : 0);
    return () => clearTimeout(t);
  }, [filters]); // eslint-disable-line react-hooks/exhaustive-deps

  const params = useCallback((extra = {}) =>
    Object.fromEntries(Object.entries({ ...query, ...extra }).filter(([, v]) => v)), [query]);

  useEffect(() => {
    setLoading(true);
    axios.get('/api/audit', { params: params({ limit: 50 }) })
      .then(({ data }) => { setLogs(data.items); setCursor(data.nextCursor); setError(''); })
      .catch((err) => setError(apiError(err, 'Could not load the audit log')))
      .finally(() => setLoading(false));
  }, [params]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const { data } = await axios.get('/api/audit', { params: params({ limit: 50, cursor }) });
      setLogs((l) => [...l, ...data.items]);
      setCursor(data.nextCursor);
    } catch (err) {
      setError(apiError(err, 'Could not load more'));
    } finally {
      setLoadingMore(false);
    }
  };

  // Download through axios so the sign-in header is sent, then save the file
  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await axios.get('/api/audit/export.csv', { params: params(), responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Could not export the audit log');
    } finally {
      setExporting(false);
    }
  };

  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <div className="flex bg-background min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-y-auto">
        <header className="h-16 border-b border-border px-8 flex items-center justify-between sticky top-0 bg-background/80 backdrop-blur-md z-20">
          <div className="flex items-center gap-4">
            <History className="w-5 h-5 text-primary" />
            <h2 className="text-xl font-bold tracking-tight">Audit Trail</h2>
          </div>
          <div className="flex items-center gap-3">
            <NotificationBell />
            <ThemeToggle />
            <button onClick={exportCsv} disabled={exporting} className="h-10 px-4 rounded-xl border border-border bg-card text-sm font-bold flex items-center gap-2 hover:bg-secondary transition-colors">
              {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              Export CSV
            </button>
          </div>
        </header>

        <div className="p-8 max-w-5xl mx-auto space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 glass-card p-4 rounded-2xl border-dashed">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
              <input type="search" aria-label="Filter logs" placeholder="Filter by person, action or task..." value={filters.q} onChange={set('q')}
                className="pl-10 h-10 w-full rounded-xl bg-secondary/30 text-sm border-none" />
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <select aria-label="Event type" value={filters.action} onChange={set('action')} className="h-10 px-3 rounded-xl bg-secondary/50 text-sm font-semibold border-none cursor-pointer">
                {ACTION_GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
              </select>
              <input type="date" aria-label="From date" value={filters.from} onChange={set('from')} className="h-10 px-3 rounded-xl bg-secondary/50 text-sm border-none" />
              <span className="text-muted-foreground text-sm">to</span>
              <input type="date" aria-label="To date" value={filters.to} onChange={set('to')} className="h-10 px-3 rounded-xl bg-secondary/50 text-sm border-none" />
              {hasFilters && (
                <button onClick={() => setFilters({ q: '', action: '', from: '', to: '' })} className="h-10 px-3 rounded-xl text-sm font-semibold text-muted-foreground hover:bg-secondary">Clear</button>
              )}
            </div>
          </div>

          {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}</div>}

          <div className="glass-card rounded-3xl overflow-hidden border-border/50">
            {loading ? (
              <div className="p-12 space-y-4">
                {[1, 2, 3, 4, 5].map((i) => <div key={i} className="h-16 w-full animate-pulse bg-secondary/30 rounded-xl" />)}
              </div>
            ) : logs.length === 0 ? (
              <div className="p-20 text-center">
                <div className="w-20 h-20 bg-secondary/50 rounded-full flex items-center justify-center mx-auto mb-6">
                  <Activity className="w-10 h-10 text-muted-foreground opacity-20" />
                </div>
                <h3 className="text-xl font-bold">{hasFilters ? 'Nothing matches these filters' : 'No activity recorded'}</h3>
                <p className="text-muted-foreground mt-2">{hasFilters ? 'Try widening the dates or clearing the search.' : 'Actions in your workspace will appear here automatically.'}</p>
              </div>
            ) : (
              <div className="divide-y divide-border/50">
                {logs.map((log) => (
                  <div key={log.id} className="hover:bg-secondary/20 transition-colors">
                    <button onClick={() => setExpanded(expanded === log.id ? null : log.id)} aria-expanded={expanded === log.id}
                      className="w-full p-5 flex items-center justify-between gap-4 text-left">
                      <div className="flex items-center gap-5 min-w-0">
                        <div className="w-10 h-10 rounded-full bg-secondary flex items-center justify-center shrink-0 border border-border">
                          <User className="w-5 h-5 text-muted-foreground" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-3 flex-wrap">
                            <span className="font-bold text-sm">{displayEmail(log.actor_email) || 'Former member'}</span>
                            {log.actor_role && <span className="text-[10px] font-semibold uppercase text-muted-foreground">{log.actor_role}</span>}
                            <span className={`text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full border ${actionStyle(log.action)}`}>{log.action}</span>
                          </div>
                          <p className="text-sm text-muted-foreground mt-1 truncate">{describe(log)}</p>
                        </div>
                      </div>
                      <div className="text-right flex items-center gap-3 shrink-0">
                        <p className="text-sm font-medium text-muted-foreground">{new Date(log.created_at).toLocaleString()}</p>
                        <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${expanded === log.id ? 'rotate-180' : ''}`} />
                      </div>
                    </button>
                    {expanded === log.id && (
                      <div className="px-5 pb-5 pl-20"><ChangeList diff={log.diff} /></div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {cursor && !loading && (
            <div className="flex justify-center">
              <button onClick={loadMore} disabled={loadingMore} className="h-10 px-6 rounded-xl border border-border bg-card text-sm font-bold hover:bg-secondary flex items-center gap-2">
                {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />} Load more
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default AuditLogs;
