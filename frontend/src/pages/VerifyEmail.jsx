import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Loader2, CheckCircle2, XCircle, MailCheck } from 'lucide-react';
import ThemeToggle from '../components/ThemeToggle';

const VerifyEmail = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';
  const email = searchParams.get('email') || '';

  const [status, setStatus] = useState('verifying'); // verifying | success | error
  const [message, setMessage] = useState('');
  const [resendState, setResendState] = useState('idle');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return; // avoid a double request in React StrictMode
    ran.current = true;
    if (!token || !email) {
      setStatus('error');
      setMessage('This verification link is incomplete. Please use the link from your email.');
      return;
    }
    (async () => {
      try {
        const res = await fetch('/api/auth/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, token }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Verification failed');
        setStatus('success');
        setMessage(data.message);
      } catch (err) {
        setStatus('error');
        setMessage(err.message);
      }
    })();
  }, [token, email]);

  const resend = async () => {
    setResendState('sending');
    try {
      await fetch('/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
    } finally {
      setResendState('sent');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-8 relative">
      <div className="absolute top-8 right-8"><ThemeToggle /></div>
      <div className="w-full max-w-[420px] text-center space-y-6">
        <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto ${
          status === 'success' ? 'bg-green-500/10' : status === 'error' ? 'bg-destructive/10' : 'bg-primary/10'}`}>
          {status === 'verifying' && <Loader2 className="w-8 h-8 text-primary animate-spin" />}
          {status === 'success' && <CheckCircle2 className="w-8 h-8 text-green-500" />}
          {status === 'error' && <XCircle className="w-8 h-8 text-destructive" />}
        </div>
        <div>
          <h2 className="text-2xl font-bold">
            {status === 'verifying' ? 'Verifying your email…' : status === 'success' ? 'Email verified' : "Couldn't verify email"}
          </h2>
          {message && <p className="text-muted-foreground mt-2 text-sm">{message}</p>}
          {email && status !== 'verifying' && (
            <p className="text-sm mt-1 font-semibold">{email}</p>
          )}
        </div>
        {status !== 'verifying' && (
          <button
            onClick={() => navigate('/auth')}
            className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold hover:opacity-90 transition-opacity"
          >
            Go to Sign In
          </button>
        )}
        {status === 'error' && email && (
          <button
            disabled={resendState !== 'idle'}
            onClick={resend}
            className="inline-flex items-center gap-2 text-sm text-primary font-semibold hover:underline disabled:opacity-60 disabled:no-underline"
          >
            <MailCheck className="w-4 h-4" />
            {resendState === 'sent' ? 'If the account needs it, a new link is on its way' : resendState === 'sending' ? 'Sending…' : 'Send a new verification link'}
          </button>
        )}
      </div>
    </div>
  );
};

export default VerifyEmail;
