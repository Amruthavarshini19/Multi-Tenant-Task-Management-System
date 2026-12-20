import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { isServerSlow } from '../lib/slowServer';

/** Shown while a request is unusually slow, which almost always means the server is waking up. */
const ServerWakeNotice = () => {
  const [slow, setSlow] = useState(isServerSlow);
  useEffect(() => {
    const on = (e) => setSlow(e.detail.slow);
    window.addEventListener('taskflow:server-slow', on);
    return () => window.removeEventListener('taskflow:server-slow', on);
  }, []);
  if (!slow) return null;

  return (
    <div role="status" aria-live="polite" className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-md rounded-2xl border border-primary/30 bg-background/95 backdrop-blur shadow-xl shadow-primary/10 px-4 py-3 text-sm flex items-start gap-3">
      <Loader2 className="w-5 h-5 text-primary animate-spin shrink-0 mt-0.5" />
      <p>
        <span className="font-semibold">Waking up the server…</span>{' '}
        <span className="text-muted-foreground">TaskFlow runs on a free plan that sleeps when it's quiet. The first request can take up to a minute; after that it's fast.</span>
      </p>
    </div>
  );
};

export default ServerWakeNotice;
