import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, PlayCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiError } from './taskUi';

/** Signs the visitor into their own demo workspace and opens the dashboard. */
const DemoButton = ({ className = '', children = 'Try the live demo', showError = true }) => {
  const { startDemo } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await startDemo();
      navigate('/dashboard');
    } catch (err) {
      setError(apiError(err, "Couldn't start the demo. Please try again."));
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-center gap-2">
      <button type="button" onClick={go} disabled={busy} className={className}>
        {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Setting up your demo…</> : <><PlayCircle className="w-4 h-4" /> {children}</>}
      </button>
      {showError && error && <span role="alert" className="text-xs text-destructive max-w-xs text-center">{error}</span>}
    </span>
  );
};

export default DemoButton;
