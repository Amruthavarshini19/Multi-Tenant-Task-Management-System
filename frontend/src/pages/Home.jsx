import React from 'react';
import { Link, Navigate } from 'react-router-dom';
import { CheckSquare, Columns3, Users, Bell, Zap, Lock, Paperclip, ArrowRight, Check } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import ThemeToggle from '../components/ThemeToggle';
import { LegalFooter } from './Legal';
import { SITE, PUBLIC_PLANS } from '../config/site';
import DemoButton from '../components/DemoButton';

const FEATURES = [
  { icon: Columns3, title: 'Projects your way', text: 'Each project gets its own board with custom columns, plus a sortable list view.' },
  { icon: Users, title: 'Built for teams', text: 'Invite people by email, give them member or admin roles, and see who is doing what.' },
  { icon: Bell, title: '@mentions and notifications', text: 'Mention teammates in comments. They hear about it in the app and by email.' },
  { icon: Zap, title: 'Live updates', text: 'Boards and lists update the moment someone moves or edits a task. No refreshing.' },
  { icon: Paperclip, title: 'Files and checklists', text: 'Attach files, break tasks into checklist steps, and keep the full history of every change.' },
  { icon: Lock, title: 'Private projects', text: 'Keep sensitive work visible only to the people who need it.' },
];

export const PublicHeader = () => (
  <header className="site-header">
    <div className="max-w-6xl mx-auto h-16 px-6 flex items-center justify-between">
      <Link to="/" className="flex items-center gap-2 font-bold text-lg">
        <span className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center"><CheckSquare className="w-5 h-5 text-white" /></span>
        {SITE.productName}
      </Link>
      <nav className="flex items-center gap-1 sm:gap-3 text-sm">
        <Link to="/pricing" className="px-2 py-1 text-muted-foreground hover:text-foreground">Pricing</Link>
        <Link to="/about" className="px-2 py-1 text-muted-foreground hover:text-foreground hidden sm:inline">About</Link>
        <Link to="/auth" className="px-2 py-1 font-semibold">Sign in</Link>
        <ThemeToggle />
      </nav>
    </div>
  </header>
);

export const PublicFooter = () => (
  <footer className="site-footer mt-20">
    <div className="max-w-6xl mx-auto px-6 py-10 flex flex-wrap items-center justify-between gap-4">
      <LegalFooter />
      <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} {SITE.productName} · Owned by <span className="font-semibold text-foreground">{SITE.ownerName}</span></p>
    </div>
  </footer>
);

export const PricingCards = () => (
  <div className="grid md:grid-cols-2 gap-6 max-w-4xl mx-auto">
    {PUBLIC_PLANS.map((p) => (
      <div key={p.id} className={`glow-card rounded-2xl p-8 ${p.id === 'pro' ? 'glow-card-featured' : ''}`}>
        <h3 className="text-xl font-bold">{p.name}</h3>
        <p className="text-sm text-muted-foreground mt-1">{p.blurb}</p>
        <p className="mt-6"><span className="text-4xl font-bold">{p.price}</span> <span className="text-sm text-muted-foreground">{p.period}</span></p>
        <ul className="mt-6 space-y-2 text-sm">
          {p.features.map((f) => <li key={f} className="flex gap-2"><Check className="w-4 h-4 text-primary shrink-0 mt-0.5" />{f}</li>)}
        </ul>
        <Link to="/auth?mode=signup" className={`mt-8 h-11 rounded-xl font-semibold flex items-center justify-center gap-2 transition-all duration-300 ${p.id === 'pro' ? 'bg-primary text-primary-foreground hover:shadow-[0_0_24px_-4px_var(--color-primary)] hover:brightness-110' : 'border border-border hover:border-primary/50 hover:bg-primary/5'}`}>
          {p.id === 'pro' ? 'Start free, upgrade anytime' : 'Create a free workspace'}
        </Link>
      </div>
    ))}
  </div>
);

export const PricingNotes = () => (
  <ul className="max-w-4xl mx-auto mt-8 text-sm text-muted-foreground space-y-1 list-disc pl-6">
    <li>Prices are in Indian Rupees (INR). Pro is billed monthly per workspace through Razorpay (cards and other methods Razorpay supports).</li>
    <li>Cancel anytime from Plan &amp; Billing; you keep Pro until the end of the month you've paid for. See our <Link to="/refunds" className="underline">Cancellation &amp; Refund Policy</Link>.</li>
    <li>{SITE.productName} is an online service: access starts immediately after payment and nothing is shipped. See our <Link to="/shipping" className="underline">Shipping &amp; Delivery Policy</Link>.</li>
  </ul>
);

const Home = () => {
  const { user, loading } = useAuth();
  if (!loading && user) return <Navigate to="/dashboard" replace />;

  return (
    <div className="min-h-screen bg-background">
      <PublicHeader />
      <main>
        <section className="max-w-4xl mx-auto px-6 pt-20 pb-16 text-center">
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight">Task management for small teams</h1>
          <p className="mt-5 text-lg text-muted-foreground">
            {SITE.productName} keeps your team's projects, tasks and conversations in one place, with boards that update live as everyone works.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/auth?mode=signup" className="h-12 px-6 rounded-xl bg-primary text-primary-foreground font-semibold flex items-center gap-2 transition-all duration-300 hover:shadow-[0_0_28px_-4px_var(--color-primary)] hover:brightness-110">
              Create a free workspace <ArrowRight className="w-4 h-4" />
            </Link>
            <DemoButton className="h-12 px-6 rounded-xl border border-primary/40 font-semibold flex items-center gap-2 transition-all duration-300 hover:border-primary hover:bg-primary/5 hover:shadow-[0_0_24px_-6px_var(--color-primary)] disabled:opacity-70" />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Free forever for up to 5 people. No card needed. The demo needs no sign-up: you get your own sample workspace with a team and projects.</p>
        </section>

        <section aria-labelledby="features" className="max-w-6xl mx-auto px-6 py-12">
          <h2 id="features" className="text-2xl font-bold text-center">Everything a team needs to get work done</h2>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="group glow-card rounded-2xl p-6">
                <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center transition-all duration-300 group-hover:bg-primary group-hover:text-white group-hover:shadow-[0_0_18px_-2px_var(--color-primary)] motion-safe:group-hover:scale-110"><Icon className="w-5 h-5" /></div>
                <h3 className="font-bold mt-4">{title}</h3>
                <p className="text-sm text-muted-foreground mt-1">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="pricing" className="px-6 py-12">
          <h2 id="pricing" className="text-2xl font-bold text-center mb-10">Simple pricing</h2>
          <PricingCards />
          <PricingNotes />
        </section>
      </main>
      <PublicFooter />
    </div>
  );
};

export default Home;
