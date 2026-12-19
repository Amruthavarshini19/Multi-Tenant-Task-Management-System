import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LayoutDashboard, Mail, Lock, Building2, Loader2, ArrowRight, KeyRound, CheckCircle2, MailCheck } from 'lucide-react';
import { emailProblem } from '../utils/email';
import { Link } from 'react-router-dom';
import { LegalFooter } from './Legal';
import DemoButton from '../components/DemoButton';
import ThemeToggle from '../components/ThemeToggle';

const Auth = () => {
  const [mode, setMode] = useState(() => (new URLSearchParams(window.location.search).get('mode') === 'signup' ? 'register' : 'login')); // 'login' | 'register' | 'forgot'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [registeredEmail, setRegisteredEmail] = useState('');   // shows "check your inbox" after sign-up
  const [unverifiedEmail, setUnverifiedEmail] = useState('');   // login blocked until verified
  const [resendState, setResendState] = useState('idle');       // idle | sending | sent
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    orgName: ''
  });

  const { login, register } = useAuth();
  const [searchParams] = useSearchParams();
  const GOOGLE_ERRORS = {
    google_unavailable: 'Google sign-in is not set up on this server yet.',
    google_state: 'Google sign-in expired or was interrupted. Please try again.',
    google_unverified: 'Your Google account has no verified email address.',
    google_failed: "Google sign-in didn't complete. Please try again.",
  };
  const urlError = GOOGLE_ERRORS[searchParams.get('error')] || '';
  useEffect(() => { if (urlError) setError(urlError); }, [urlError]);
  const navigate = useNavigate();

  const isLogin = mode === 'login';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setUnverifiedEmail('');
    if (mode !== 'login') {
      const problem = emailProblem(mode === 'forgot' ? forgotEmail : formData.email);
      if (problem) { setError(problem); return; }
    }
    if (mode === 'register' && formData.password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'forgot') {
        await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: forgotEmail }),
        });
        setForgotSuccess(true);
        return;
      }
      if (isLogin) {
        await login(formData.email, formData.password);
        navigate('/dashboard');
      } else {
        const data = await register(formData);
        setRegisteredEmail(data.email || formData.email);
        setResendState('idle');
      }
    } catch (err) {
      if (err.response?.data?.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(formData.email);
        setResendState('idle');
      }
      setError(err.response?.data?.error || err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const resendVerification = async (email) => {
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

  const handleGoogleLogin = () => {
    // Redirect to backend OAuth route
    window.location.href = '/api/auth/google';
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-background">
      {/* Left Side: Illustration & Branding */}
      <div className="hidden lg:flex flex-col justify-between p-12 premium-gradient text-white relative overflow-hidden">
        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-8">
            <div className="bg-white/20 p-2 rounded-xl backdrop-blur-md">
              <LayoutDashboard className="w-8 h-8" />
            </div>
            <span className="text-2xl font-bold tracking-tight">TaskFlow</span>
          </div>
          <h1 className="text-5xl font-bold leading-tight mb-6">
            Plan, track and ship <br /> work as a team.
          </h1>
          <p className="text-white/80 text-lg max-w-md">
            Task management for startups and small companies. <br /> Free for teams of up to 5.
          </p>
        </div>
        
        <ul className="relative z-10 space-y-3 text-white/90">
          {[
            'Projects with boards and lists your team actually shares',
            'Invite teammates, set roles, see who changed what',
            'Reminders before work is due, so nothing slips',
          ].map((t) => (
            <li key={t} className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 mt-0.5 shrink-0" />
              <span>{t}</span>
            </li>
          ))}
        </ul>

        {/* Decorative elements */}
        <div className="absolute -bottom-20 -right-20 w-80 h-80 bg-white/10 rounded-full blur-3xl" />
        <div className="absolute top-20 -left-20 w-60 h-60 bg-white/5 rounded-full blur-2xl" />
      </div>

      {/* Right Side: Auth Form */}
      <div className="flex flex-col items-center justify-center p-8 lg:p-24 relative">
        <div className="absolute top-8 right-8">
          <ThemeToggle />
        </div>

        <div className="w-full max-w-[400px] space-y-8">

          {/* ── Sign-up: verify your email ───────────────────────────── */}
          {registeredEmail ? (
            <div className="text-center space-y-6">
              <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
                <MailCheck className="w-8 h-8 text-primary" />
              </div>
              <div>
                <h2 className="text-2xl font-bold">Verify your email</h2>
                <p className="text-muted-foreground mt-2 text-sm">
                  We've sent a verification link to <span className="font-semibold text-foreground">{registeredEmail}</span>.
                  Click it to activate your workspace, then sign in. The link expires in 24 hours.
                </p>
              </div>
              <button
                onClick={() => { setRegisteredEmail(''); setMode('login'); setError(''); setFormData({ ...formData, password: '' }); }}
                className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold hover:opacity-90 transition-opacity"
              >
                Back to Sign In
              </button>
              <p className="text-sm text-muted-foreground">
                Didn't get it?
                <button
                  disabled={resendState !== 'idle'}
                  onClick={() => resendVerification(registeredEmail)}
                  className="ml-1 text-primary font-semibold hover:underline disabled:opacity-60 disabled:no-underline"
                >
                  {resendState === 'sent' ? 'Sent again' : resendState === 'sending' ? 'Sending…' : 'Resend link'}
                </button>
              </p>
            </div>
          ) : mode === 'forgot' && forgotSuccess ? (
            <div className="text-center space-y-6">
              <div className="w-16 h-16 rounded-2xl bg-green-500/10 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8 text-green-500" />
              </div>
              <div>
                <h2 className="text-2xl font-bold">Check your inbox</h2>
                <p className="text-muted-foreground mt-2 text-sm">
                  We've sent a reset link to <span className="font-semibold text-foreground">{forgotEmail}</span>. It expires in 1 hour.
                </p>
              </div>
              <button
                onClick={() => { setMode('login'); setForgotSuccess(false); setForgotEmail(''); }}
                className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold hover:opacity-90 transition-opacity"
              >
                Back to Sign In
              </button>
            </div>
          ) : mode === 'forgot' ? (
          /* ── Forgot Password Form ─────────────────────────────────── */
            <>
              <div className="text-center lg:text-left">
                <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center mb-4">
                  <KeyRound className="w-6 h-6 text-primary" />
                </div>
                <h2 className="text-3xl font-bold tracking-tight">Forgot password?</h2>
                <p className="text-muted-foreground mt-2">Enter your email and we'll send you a reset link.</p>
              </div>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-sm font-medium">Email Address</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                    <input
                      type="email" required
                      className="pl-10 h-12 rounded-xl bg-secondary/30"
                      placeholder="name@company.com"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                    />
                  </div>
                </div>
                {error && <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm font-medium">{error}</div>}
                <button disabled={loading} className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity">
                  {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <><ArrowRight className="w-4 h-4" />Send Reset Link</>}
                </button>
              </form>
              <p className="text-center text-sm text-muted-foreground">
                Remember it?
                <button onClick={() => { setMode('login'); setError(''); }} className="ml-1 text-primary font-semibold hover:underline">Back to Sign In</button>
              </p>
            </>
          ) : (
          /* ── Login / Register Form ────────────────────────────────── */
            <>
            <div className="text-center lg:text-left">
              <h2 className="text-3xl font-bold tracking-tight">
                {isLogin ? 'Welcome back' : 'Create an organization'}
              </h2>
              <p className="text-muted-foreground mt-2">
                {isLogin 
                  ? 'Enter your credentials to access your workspace' 
                  : 'Free for up to 5 members. No credit card needed.'}
              </p>
            </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {!isLogin && (
              <div className="space-y-1">
                <label className="text-sm font-medium">Organization Name</label>
                <div className="relative">
                  <Building2 className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                  <input
                    type="text"
                    required
                    className="pl-10 h-12 rounded-xl bg-secondary/30"
                    placeholder="Acme Inc."
                    value={formData.orgName}
                    onChange={(e) => setFormData({...formData, orgName: e.target.value})}
                  />
                </div>
              </div>
            )}
            
            <div className="space-y-1">
              <label className="text-sm font-medium">Email Address</label>
              <div className="relative">
                <Mail className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                <input
                  type="email"
                  required
                  className="pl-10 h-12 rounded-xl bg-secondary/30"
                  placeholder="name@company.com"
                  value={formData.email}
                  onChange={(e) => setFormData({...formData, email: e.target.value})}
                />
              </div>
            </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium">Password</label>
                  {isLogin && (
                    <button
                      type="button"
                      onClick={() => { setMode('forgot'); setError(''); setForgotEmail(formData.email); }}
                      className="text-xs text-primary font-semibold hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                  <input
                    type="password"
                    required
                    className="pl-10 h-12 rounded-xl bg-secondary/30"
                    placeholder={isLogin ? '••••••••' : 'At least 8 characters'}
                    minLength={isLogin ? undefined : 8}
                    value={formData.password}
                    onChange={(e) => setFormData({...formData, password: e.target.value})}
                  />
                </div>
              </div>

            {error && (
              <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm font-medium">
                {error}
                {unverifiedEmail && (
                  <button
                    type="button"
                    disabled={resendState !== 'idle'}
                    onClick={() => resendVerification(unverifiedEmail)}
                    className="block mt-2 text-primary font-semibold hover:underline disabled:opacity-60 disabled:no-underline"
                  >
                    {resendState === 'sent' ? 'Verification link sent — check your inbox' : resendState === 'sending' ? 'Sending…' : 'Resend verification link'}
                  </button>
                )}
              </div>
            )}

            <button
              disabled={loading}
              className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
            >
              {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : (
                <>
                  {isLogin ? 'Sign In' : 'Create Workspace'}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
            {!isLogin && (
              <p className="text-xs text-muted-foreground text-center">
                By creating a workspace you agree to our <Link to="/terms" className="underline">Terms</Link> and{' '}
                <Link to="/privacy" className="underline">Privacy Policy</Link>.
              </p>
            )}
          </form>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-background px-2 text-muted-foreground">Or continue with</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <button 
              onClick={handleGoogleLogin}
              className="flex items-center justify-center gap-2 h-12 rounded-xl border border-border bg-card hover:bg-secondary/50 transition-colors"
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
              <span className="text-sm font-medium">Google</span>
            </button>
            <button className="flex items-center justify-center gap-2 h-12 rounded-xl border border-border bg-card hover:bg-secondary/50 transition-colors opacity-50 cursor-not-allowed" disabled title="Coming soon">
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="#1877F2">
                <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.469h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.469h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
              </svg>
              <span className="text-sm font-medium">Facebook</span>
            </button>
          </div>

          <p className="text-center text-sm text-muted-foreground">
              {isLogin ? "Don't have an account?" : "Already have an account?"}
              <button
                onClick={() => { setMode(isLogin ? 'register' : 'login'); setError(''); }}
                className="ml-1 text-primary font-semibold hover:underline"
              >
                {isLogin ? 'Sign up' : 'Sign in'}
              </button>
            </p>
          </>
          )}
          <div className="text-center text-sm text-muted-foreground">
            Just looking around?{' '}
            <DemoButton className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline disabled:opacity-70">Try the live demo</DemoButton>
          </div>
          <LegalFooter className="justify-center pt-4" />
        </div>
      </div>
    </div>
  );
};

export default Auth;
