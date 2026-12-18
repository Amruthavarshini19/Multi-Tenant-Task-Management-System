import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Check, X, Rocket } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

const STEPS = {
  project: { title: 'Create a project', hint: 'Group work by team, client or goal.', action: 'project', cta: 'Create a project' },
  invite: { title: 'Invite a teammate', hint: 'They choose their own password.', action: '/members', cta: 'Invite someone' },
  task: { title: 'Add your first task', hint: 'The example tasks don’t count.', action: 'task', cta: 'Add a task' },
  finish: { title: 'Finish a task', hint: 'Drag it to Done, or open it and change the status.', action: null },
};

// Admins setting up a workspace see this until they finish or hide it.
const OnboardingChecklist = ({ onAction }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [state, setState] = useState(null);

  const load = useCallback(() => {
    if (!isAdmin) return;
    axios.get('/api/orgs/onboarding').then((r) => setState(r.data)).catch(() => {});
  }, [isAdmin]);

  useEffect(() => { load(); }, [load, user?.orgId]);
  useEffect(() => {
    const evs = ['taskflow:tasks-changed', 'taskflow:projects-changed'];
    evs.forEach((e) => window.addEventListener(e, load));
    return () => evs.forEach((e) => window.removeEventListener(e, load));
  }, [load]);

  if (!isAdmin || !state || state.dismissed) return null;
  const doneCount = state.steps.filter((s) => s.done).length;

  const dismiss = async () => {
    setState({ ...state, dismissed: true });
    await axios.post('/api/orgs/onboarding/dismiss').catch(() => {});
  };

  return (
    <section aria-label="Get started" className="premium-card rounded-2xl p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-primary/10 text-primary"><Rocket className="w-5 h-5" /></div>
          <div>
            <h3 className="font-bold">{state.complete ? 'You’re all set 🎉' : 'Get started with TaskFlow'}</h3>
            <p className="text-sm text-muted-foreground">
              {state.complete ? 'Your workspace is ready. You can hide this now.' : `${doneCount} of ${state.steps.length} done · the General project has example tasks to try things out`}
            </p>
          </div>
        </div>
        <button onClick={dismiss} aria-label="Hide getting started" className="p-1.5 rounded-lg text-muted-foreground hover:bg-secondary"><X className="w-4 h-4" /></button>
      </div>
      <div className="mt-4 h-1.5 rounded-full bg-secondary overflow-hidden">
        <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${(doneCount / state.steps.length) * 100}%` }} />
      </div>
      <ol className="mt-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {state.steps.map(({ key, done }) => {
          const s = STEPS[key];
          return (
            <li key={key} className={`rounded-xl border p-4 ${done ? 'border-green-500/30 bg-green-500/5' : 'border-border'}`}>
              <div className="flex items-center gap-2">
                <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${done ? 'bg-green-500 text-white' : 'border-2 border-border'}`}>
                  {done && <Check className="w-3 h-3" aria-label="Done" />}
                </span>
                <span className={`font-semibold text-sm ${done ? 'line-through text-muted-foreground' : ''}`}>{s.title}</span>
              </div>
              {!done && <p className="text-xs text-muted-foreground mt-1.5">{s.hint}</p>}
              {!done && s.action && (
                <button onClick={() => onAction(s.action)} className="mt-3 text-xs font-semibold text-primary hover:underline">{s.cta} →</button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};

export default OnboardingChecklist;
