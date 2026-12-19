import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { CreditCard, Check, Loader2, AlertTriangle, Sparkles, Users, CheckSquare, FlaskConical } from 'lucide-react';
import Sidebar from '../components/Sidebar';
import ThemeToggle from '../components/ThemeToggle';
import NotificationBell from '../components/NotificationBell';
import { useAuth } from '../contexts/AuthContext';
import { loadRazorpay } from '../lib/razorpay';
import { apiError } from '../components/taskUi';
import { SITE } from '../config/site';

const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const day = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '');

const UsageBar = ({ icon: Icon, label, used, max }) => {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 font-semibold"><Icon className="w-4 h-4 text-primary" />{label}</span>
        <span className="text-muted-foreground font-medium">{used}{max ? ` / ${max}` : ' · unlimited'}</span>
      </div>
      {max && (
        <div className="h-2 rounded-full bg-secondary overflow-hidden" role="progressbar" aria-valuenow={used} aria-valuemax={max} aria-label={label}>
          <div className={`h-full rounded-full ${pct >= 100 ? 'bg-destructive' : pct >= 80 ? 'bg-orange-500' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
};

const Billing = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => axios.get('/api/billing')
    .then(({ data }) => setStatus(data))
    .catch((err) => setError(apiError(err, 'Could not load billing'))), []);

  useEffect(() => { load(); }, [load]);

  const upgrade = async () => {
    setBusy('upgrade');
    setError('');
    try {
      const [{ data: co }, Razorpay] = await Promise.all([axios.post('/api/billing/checkout'), loadRazorpay()]);
      const rzp = new Razorpay({
        key: co.keyId,
        subscription_id: co.subscriptionId,
        name: SITE.productName,
        description: `${co.planName} plan for ${co.orgName} · ${inr(co.priceInr)}/month`,
        prefill: { email: user.email },
        notes: { workspace: co.orgName },
        theme: { color: '#7c3aed' },
        handler: async (response) => {
          setBusy('verify');
          try {
            const { data } = await axios.post('/api/billing/verify', response);
            setStatus(data);
            setNotice(`You're on Pro. Thank you! Razorpay will email your receipt.`);
          } catch (err) {
            setError(apiError(err, 'Payment received but we could not confirm it yet. Refresh in a minute.'));
          } finally {
            setBusy('');
          }
        },
        modal: { ondismiss: () => setBusy('') },
      });
      rzp.on('payment.failed', (r) => setError(r?.error?.description || 'The payment failed. No money was taken.'));
      rzp.open();
    } catch (err) {
      setError(apiError(err, err.message || 'Could not start the upgrade'));
      setBusy('');
    }
  };

  const cancel = async () => {
    const ends = day(status?.subscription?.currentPeriodEnd);
    if (!window.confirm(`Cancel Pro? Your workspace keeps Pro until ${ends || 'the end of the billing period'}, then moves to Free. You won't be charged again.`)) return;
    setBusy('cancel');
    setError('');
    try {
      const { data } = await axios.post('/api/billing/cancel');
      setStatus(data);
      setNotice('Your subscription is cancelled. You keep Pro until the end of the paid period.');
    } catch (err) {
      setError(apiError(err, 'Could not cancel the subscription'));
    } finally {
      setBusy('');
    }
  };

  const plan = status?.plan;
  const sub = status?.subscription;
  const free = status?.plans?.free;
  const pro = status?.plans?.pro;
  const canCancel = isAdmin && plan === 'pro' && sub && ['active', 'authenticated', 'pending'].includes(sub.status) && !sub.cancelAtPeriodEnd;

  return (
    <div className="flex bg-background min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-y-auto w-full">
        <header className="h-16 border-b border-border px-8 flex items-center justify-between sticky top-0 bg-background/80 backdrop-blur-md z-20">
          <div className="flex items-center gap-3"><CreditCard className="w-5 h-5 text-primary" /><h2 className="text-xl font-bold tracking-tight">Plan & Billing</h2></div>
          <div className="flex items-center gap-2"><NotificationBell /><ThemeToggle /></div>
        </header>

        <div className="p-8 max-w-5xl mx-auto space-y-8">
          {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}</div>}
          {notice && <div role="status" className="text-sm text-green-600 font-medium bg-green-500/10 p-3 rounded-lg">{notice}</div>}

          {!status ? (
            <div className="h-48 glass-card rounded-3xl animate-pulse" />
          ) : (
            <>
              {status.testMode && (
                <section aria-label="Demo payments" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 text-sm flex gap-3">
                  <FlaskConical className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">Demo: payments are in Razorpay test mode. No real money is charged.</p>
                    <p className="text-muted-foreground">
                      To try the upgrade, use card <span className="font-mono font-semibold text-foreground select-all">4718 6091 0820 4366</span>, any future expiry date, any CVV,
                      and any OTP Razorpay asks for. You can cancel afterwards from this page.
                    </p>
                  </div>
                </section>
              )}
              <section className="bg-card border border-border rounded-3xl p-8 grid md:grid-cols-2 gap-8">
                <div className="space-y-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Current plan</p>
                  <h3 className="text-3xl font-bold flex items-center gap-2">
                    {plan === 'pro' ? <><Sparkles className="w-7 h-7 text-primary" /> Pro</> : 'Free'}
                  </h3>
                  {plan === 'pro' && sub && (
                    <p className="text-sm text-muted-foreground">
                      {sub.cancelAtPeriodEnd
                        ? <>Cancelled · Pro until <strong className="text-foreground">{day(sub.currentPeriodEnd)}</strong>, then Free.</>
                        : sub.status === 'pending'
                          ? <span className="text-orange-500 font-semibold flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> The last payment failed. Razorpay will retry; update your card from the Razorpay email.</span>
                          : sub.currentPeriodEnd ? <>Renews on <strong className="text-foreground">{day(sub.currentPeriodEnd)}</strong> · {inr(pro.priceInr)}/month</> : 'Active'}
                    </p>
                  )}
                  {plan === 'free' && sub?.status === 'halted' && (
                    <p className="text-sm text-destructive font-semibold">Your Pro subscription stopped after failed payments. Upgrade again to restore Pro.</p>
                  )}
                  {plan === 'free' && <p className="text-sm text-muted-foreground">Up to {free.limits.members} members and {free.limits.tasks} tasks.</p>}
                  {canCancel && (
                    <button onClick={cancel} disabled={busy === 'cancel'} className="text-sm font-semibold text-muted-foreground hover:text-destructive underline-offset-4 hover:underline">
                      {busy === 'cancel' ? 'Cancelling…' : 'Cancel subscription'}
                    </button>
                  )}
                </div>
                <div className="space-y-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Usage</p>
                  <UsageBar icon={Users} label="Members (incl. pending invites)" used={status.usage.members + status.usage.pending_invites}
                    max={plan === 'free' ? free.limits.members : null} />
                  <UsageBar icon={CheckSquare} label="Tasks" used={status.usage.tasks} max={plan === 'free' ? free.limits.tasks : null} />
                </div>
              </section>

              <section className="grid md:grid-cols-2 gap-6">
                {[{ p: free, features: [`Up to ${free.limits.members} members`, `Up to ${free.limits.tasks} tasks`, `${free.limits.storageMb} MB of file storage`, 'Projects, boards, comments, @mentions', 'Email notifications and audit log'] },
                  { p: pro, features: ['Unlimited members', 'Unlimited tasks', `${pro.limits.storageMb} MB of file storage`, 'Everything in Free'] }].map(({ p, features }) => {
                  const current = plan === p.id;
                  return (
                    <div key={p.id} className={`rounded-3xl p-8 border-2 ${p.id === 'pro' ? 'border-primary/40 bg-primary/5' : 'border-border bg-card'}`}>
                      <div className="flex items-center justify-between">
                        <h4 className="text-xl font-bold">{p.name}</h4>
                        {current && <span className="text-[10px] font-bold uppercase bg-primary/10 text-primary px-2 py-1 rounded-full">Current</span>}
                      </div>
                      <p className="mt-3"><span className="text-4xl font-bold">{inr(p.priceInr)}</span><span className="text-muted-foreground">/month</span></p>
                      {p.id === 'pro' && <p className="text-xs text-muted-foreground mt-1">Per workspace · billed monthly via Razorpay · cancel anytime</p>}
                      <ul className="mt-6 space-y-2">
                        {features.map((f) => <li key={f} className="flex items-center gap-2 text-sm"><Check className="w-4 h-4 text-green-500" />{f}</li>)}
                      </ul>
                      {p.id === 'pro' && plan === 'free' && (
                        isAdmin ? (
                          status.billingConfigured ? (
                            <button onClick={upgrade} disabled={Boolean(busy)} className="mt-8 w-full h-12 rounded-xl premium-gradient text-white font-bold flex items-center justify-center gap-2 hover:opacity-90">
                              {busy === 'upgrade' || busy === 'verify' ? <Loader2 className="w-5 h-5 animate-spin" /> : <><Sparkles className="w-4 h-4" /> Upgrade to Pro</>}
                            </button>
                          ) : (
                            <p className="mt-8 text-sm text-muted-foreground bg-secondary/50 p-3 rounded-xl">Online payments aren't set up on this server yet.</p>
                          )
                        ) : (
                          <p className="mt-8 text-sm text-muted-foreground bg-secondary/50 p-3 rounded-xl">Ask a workspace admin to upgrade.</p>
                        )
                      )}
                    </div>
                  );
                })}
              </section>

              <p className="text-xs text-muted-foreground text-center">
                Payments are processed securely by Razorpay. See our{' '}
                <Link to="/terms" className="underline">Terms</Link>, <Link to="/refunds" className="underline">Cancellation & Refund Policy</Link> and{' '}
                <Link to="/privacy" className="underline">Privacy Policy</Link>.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
};

export default Billing;
