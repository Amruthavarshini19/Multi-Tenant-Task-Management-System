import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Search, X } from 'lucide-react';
import { PRIORITIES, shortName } from './taskUi';

/** Search box plus priority / assignee / label filters. `value` is the query object. */
const TaskFilters = ({ value, onChange, labels = [], showAssignee = true }) => {
  const [members, setMembers] = useState([]);
  useEffect(() => {
    if (showAssignee) axios.get('/api/users').then(({ data }) => setMembers(data)).catch(() => {});
  }, [showAssignee]);
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const select = 'h-9 bg-secondary/50 rounded-lg px-3 border-none text-xs font-semibold cursor-pointer';
  const active = value.priority || value.assignee || value.label || value.q;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative">
        <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
        <input type="search" aria-label="Search tasks" placeholder="Search tasks..." value={value.q || ''} onChange={set('q')}
          className="pl-9 pr-3 h-9 w-56 rounded-lg bg-secondary/50 text-sm border-none" />
      </div>
      <select aria-label="Filter by priority" className={select} value={value.priority || ''} onChange={set('priority')}>
        <option value="">All priorities</option>
        {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
      {showAssignee && (
        <select aria-label="Filter by assignee" className={select} value={value.assignee || ''} onChange={set('assignee')}>
          <option value="">Everyone</option>
          <option value="me">Assigned to me</option>
          <option value="none">Unassigned</option>
          {members.map((m) => <option key={m.id} value={m.id}>{shortName(m.email)}</option>)}
        </select>
      )}
      {(labels.length > 0 || value.label) && (
        <select aria-label="Filter by label" className={select} value={value.label || ''} onChange={set('label')}>
          <option value="">All labels</option>
          {[...new Set([...labels, value.label].filter(Boolean))].map((l) => <option key={l} value={l}>#{l}</option>)}
        </select>
      )}
      {active && (
        <button onClick={() => onChange({})} className="h-9 px-3 rounded-lg text-xs font-semibold text-muted-foreground hover:bg-secondary flex items-center gap-1">
          <X className="w-3.5 h-3.5" /> Clear
        </button>
      )}
    </div>
  );
};

export default TaskFilters;
