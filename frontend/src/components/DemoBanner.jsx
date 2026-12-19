import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FlaskConical, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

/** Floating reminder that a demo workspace is temporary. Doesn't move the page layout. */
const DemoBanner = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(() => {
    try { return sessionStorage.getItem('tf-demo-banner') === 'hidden'; } catch { return false; }
  });
  if (!user?.isDemo || hidden) return null;

  const hide = () => {
    setHidden(true);
    try { sessionStorage.setItem('tf-demo-banner', 'hidden'); } catch { /* private mode */ }
  };
  const signUp = async () => {
    await logout();
    navigate('/auth?mode=signup');
  };

  return (
    <div role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-3xl rounded-2xl border border-amber-500/40 bg-background/95 backdrop-blur shadow-xl shadow-amber-500/10 px-4 py-3 text-sm flex items-center gap-3">
      <FlaskConical className="w-5 h-5 text-amber-600 shrink-0" />
      <p className="flex-1">
        <span className="font-semibold">You're exploring a demo workspace.</span>{' '}
        <span className="text-muted-foreground">Change anything you like. It's deleted after 24 hours, and signing out ends it.</span>{' '}
        <button onClick={signUp} className="font-semibold text-primary hover:underline whitespace-nowrap">Create your own free workspace →</button>
      </p>
      <button onClick={hide} aria-label="Hide demo notice" className="p-1 rounded-lg text-muted-foreground hover:bg-secondary"><X className="w-4 h-4" /></button>
    </div>
  );
};

export default DemoBanner;
