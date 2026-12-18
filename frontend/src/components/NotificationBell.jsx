import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Bell, CheckCheck } from 'lucide-react';
import { shortName } from './taskUi';

const TEXT = {
  'task.assigned': (d) => <><b>{shortName(d.actorEmail)}</b> assigned you <b>{d.title}</b></>,
  'task.mentioned': (d) => <><b>{shortName(d.actorEmail)}</b> mentioned you on <b>{d.title}</b>{d.excerpt && <span className="block text-muted-foreground truncate">“{d.excerpt}”</span>}</>,
  'task.commented': (d) => <><b>{shortName(d.actorEmail)}</b> commented on <b>{d.title}</b>{d.excerpt && <span className="block text-muted-foreground truncate">“{d.excerpt}”</span>}</>,
  'task.due_soon': (d) => <><b>{d.title}</b> is due soon</>,
};

const ago = (iso) => {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
};

/** Bell with unread count; opens a list of notifications. Clicking one opens its task. */
const NotificationBell = () => {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread: 0 });
  const ref = useRef(null);

  const load = useCallback(() => axios.get('/api/notifications', { params: { limit: 30 } })
    .then(({ data }) => setData(data)).catch(() => {}), []);

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000); // fallback if live updates aren't available
    window.addEventListener('taskflow:notification', load);
    return () => { clearInterval(t); window.removeEventListener('taskflow:notification', load); };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const openItem = async (n) => {
    setOpen(false);
    if (!n.read_at) axios.post('/api/notifications/read', { ids: [n.id] }).then(({ data }) => setData(data)).catch(() => {});
    if (n.task_id) window.dispatchEvent(new CustomEvent('taskflow:open-task', { detail: { taskId: n.task_id } }));
  };
  const readAll = () => axios.post('/api/notifications/read', { all: true }).then(({ data }) => setData(data)).catch(() => {});

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} aria-label={`Notifications${data.unread ? `, ${data.unread} unread` : ''}`} aria-expanded={open}
        className="relative h-10 w-10 rounded-xl border border-border flex items-center justify-center hover:bg-secondary">
        <Bell className="w-4 h-4" />
        {data.unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-white text-[10px] font-bold flex items-center justify-center">
            {data.unread > 99 ? '99+' : data.unread}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute right-0 top-full mt-2 w-96 max-w-[90vw] bg-background border border-border rounded-2xl shadow-2xl z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <span className="font-bold text-sm">Notifications</span>
            {data.unread > 0 && (
              <button onClick={readAll} className="text-xs font-semibold text-primary flex items-center gap-1"><CheckCheck className="w-3.5 h-3.5" /> Mark all read</button>
            )}
          </div>
          <ul className="max-h-[420px] overflow-y-auto divide-y divide-border/50">
            {data.items.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted-foreground">You're all caught up.</li>}
            {data.items.map((n) => (
              <li key={n.id}>
                <button onClick={() => openItem(n)} className={`w-full text-left px-4 py-3 hover:bg-secondary/40 flex gap-3 ${n.read_at ? '' : 'bg-primary/5'}`}>
                  <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${n.read_at ? 'bg-transparent' : 'bg-primary'}`} aria-hidden />
                  <span className="flex-1 min-w-0 text-sm">
                    {(TEXT[n.type] || (() => n.type))(n.data || {})}
                    <span className="block text-[11px] text-muted-foreground mt-0.5">{n.data?.projectName ? `${n.data.projectName} · ` : ''}{ago(n.created_at)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
