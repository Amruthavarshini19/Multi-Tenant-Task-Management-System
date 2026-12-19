import React from 'react';
import { Flag } from 'lucide-react';
import { Link } from 'react-router-dom';

export const PRIORITIES = [
  { value: 'urgent', label: 'Urgent', cls: 'bg-red-500/10 text-red-500 border-red-500/20' },
  { value: 'high', label: 'High', cls: 'bg-orange-500/10 text-orange-500 border-orange-500/20' },
  { value: 'medium', label: 'Medium', cls: 'bg-blue-500/10 text-blue-500 border-blue-500/20' },
  { value: 'low', label: 'Low', cls: 'bg-secondary text-muted-foreground border-border' },
];

export const STATUSES = [
  { value: 'todo', label: 'To Do', dot: 'bg-secondary/80' },
  { value: 'in_progress', label: 'In Progress', dot: 'bg-orange-500' },
  { value: 'done', label: 'Done', dot: 'bg-green-500' },
];

export const PriorityBadge = ({ priority }) => {
  const p = PRIORITIES.find((x) => x.value === priority) || PRIORITIES[2];
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border ${p.cls}`}>
      <Flag className="w-3 h-3" /> {p.label}
    </span>
  );
};

export const LabelChips = ({ labels = [] }) => labels.length ? (
  <div className="flex flex-wrap gap-1">
    {labels.map((l) => (
      <span key={l} className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">#{l}</span>
    ))}
  </div>
) : null;

// Due dates come from the API as "YYYY-MM-DD" (a calendar day, no time zone)
export const parseDay = (due) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(due || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

export const formatDue = (due) => parseDay(due)?.toLocaleDateString() ?? null;

export const isOverdue = (task) => {
  if (!task.due_date || task.status === 'done') return false;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return parseDay(task.due_date) < today;
};

export const shortName = (email) => (email ? email.split('@')[0] : 'Unassigned');

// Demo teammates have made-up addresses; show just their name
export const displayEmail = (email) => (email && /\.demo\.taskflow\.invalid$/i.test(email) ? email.split('@')[0] : email);

export const apiError = (err, fallback = 'Something went wrong') => err?.response?.data?.error || fallback;

export const PlanLimitNote = () => (
  <Link to="/billing" className="block mt-1 underline font-semibold">See plans</Link>
);
