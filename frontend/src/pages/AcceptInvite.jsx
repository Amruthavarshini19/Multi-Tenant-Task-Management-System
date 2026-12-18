import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import axios from 'axios';
import { Loader2, Users, XCircle, Lock, ArrowRight } from 'lucide-react';
import ThemeToggle from '../components/ThemeToggle';
import { useAuth } from '../contexts/AuthContext';

const AcceptInvite = () => {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const { applySession } = useAuth();
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) { setError('This invitation link is incomplete. Please use the link from your email.'); return; }
    axios.get('/api/invites/lookup', { params: { token }, _skipAuthRetry: true })
      .then(({ data }) => setInvite(data))
      .catch((err) => setError(err.response?.data?.error || 'This invitation is not valid.'));
  }, [token]);

  const accept = async (e) => {
    e.preventDefault();
    setError('');
    if (!invite.accountExists) {
      if (password.length < 8) return setError('Choose a password of at least 8 characters.');
      if (password !== confirm) return setError("The passwords don't match.");
    }
    setBusy(true);
    try {
      const { data } = await axios.post('/api/invites/accept', { token, password: invite.accountExists ? undefined : password }, { _skipAuthRetry: true });
      applySession(data);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || 'Could not accept the invitation.');
      setBusy(false);
    }
  };

  const input = 'pl-10 h-12 w-full rounded-xl bg-secondary/30';

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-8 relative">
      <div className="absolute top-8 right-8"><ThemeToggle /></div>
      <div className="w-full max-w-[420px] space-y-6">
        {!invite && !error && <div className="flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>}

        {!invite && error && (
          <div className="text-center space-y-6">
            <div className="w-16 h-16 rounded-2xl bg-destructive/10 flex items-center justify-center mx-auto"><XCircle className="w-8 h-8 text-destructive" /></div>
            <div>
              <h2 className="text-2xl font-bold">Invitation unavailable</h2>
              <p className="text-muted-foreground mt-2 text-sm">{error}</p>
            </div>
            <Link to="/auth" className="block w-full h-12 leading-[3rem] rounded-xl bg-primary text-primary-foreground font-semibold text-center">Go to Sign In</Link>
          </div>
        )}

        {invite && (
          <form onSubmit={accept} className="space-y-6">
            <div className="text-center">
              <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4"><Users className="w-8 h-8 text-primary" /></div>
              <h2 className="text-2xl font-bold">Join {invite.orgName}</h2>
              <p className="text-muted-foreground mt-2 text-sm">
                You've been invited as {invite.role === 'admin' ? 'an admin' : 'a member'}.<br />
                <span className="font-semibold text-foreground">{invite.email}</span>
              </p>
            </div>

            {invite.accountExists ? (
              <p className="text-sm text-muted-foreground text-center">
                You already have a TaskFlow account. Accepting adds this workspace to it; you can switch between workspaces from the sidebar.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-sm font-medium" htmlFor="pw">Choose a password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                    <input id="pw" type="password" required minLength={8} autoComplete="new-password" className={input}
                      placeholder="At least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)} />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium" htmlFor="pw2">Confirm password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                    <input id="pw2" type="password" required autoComplete="new-password" className={input}
                      value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                  </div>
                </div>
              </div>
            )}

            {error && <div role="alert" className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm font-medium">{error}</div>}

            <button disabled={busy} className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold flex items-center justify-center gap-2 hover:opacity-90">
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <>Accept & Join <ArrowRight className="w-4 h-4" /></>}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default AcceptInvite;
