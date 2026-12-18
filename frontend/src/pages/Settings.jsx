import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useAuth } from '../contexts/AuthContext';
import Sidebar from '../components/Sidebar';
import ThemeToggle from '../components/ThemeToggle';
import { useNavigate, Link } from 'react-router-dom';
import { User, Shield, Moon, Building, Users, AlertTriangle, CheckCircle2, Lock, LogOut, Bell, DoorOpen, Loader2 } from 'lucide-react';

const Settings = () => {
  const { user, logout, applySession } = useAuth();
  const navigate = useNavigate();
  const [me, setMe] = useState(null);
  const [notice, setNotice] = useState({ section: '', text: '', error: false });
  const [orgName, setOrgName] = useState(user?.orgName || '');
  const [deleteName, setDeleteName] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => { axios.get('/api/users/me').then(({ data }) => setMe(data)).catch(() => {}); }, [user?.orgId]);
  useEffect(() => { setOrgName(user?.orgName || ''); }, [user?.orgName]);

  const say = (section, text, error = false) => {
    setNotice({ section, text, error });
    if (!error) setTimeout(() => setNotice((n) => (n.section === section ? { section: '', text: '' } : n)), 3500);
  };
  const Notice = ({ section }) => notice.section === section && notice.text ? (
    <p role={notice.error ? 'alert' : 'status'} className={`text-xs font-bold mt-3 ${notice.error ? 'text-destructive' : 'text-green-500'}`}>{notice.text}</p>
  ) : null;
  const errText = (err, fb) => err.response?.data?.error || fb;

  const toggleNotify = async () => {
    const next = !me?.notify_email;
    setMe((m) => ({ ...m, notify_email: next }));
    try {
      await axios.patch('/api/users/me', { notifyEmail: next });
      say('notify', next ? 'Email notifications are on.' : 'Email notifications are off.');
    } catch (err) {
      setMe((m) => ({ ...m, notify_email: !next }));
      say('notify', errText(err, 'Could not save'), true);
    }
  };

  const renameOrg = async (e) => {
    e.preventDefault();
    setBusy('rename');
    try {
      applySession((await axios.patch('/api/orgs', { name: orgName })).data);
      say('org', 'Workspace renamed.');
    } catch (err) {
      say('org', errText(err, 'Could not rename'), true);
    } finally { setBusy(''); }
  };

  // Leaving or deleting moves you to another workspace if you have one, otherwise signs you out
  const afterExit = async (data) => {
    if (data?.accessToken) { applySession(data); navigate('/dashboard'); }
    else { await logout(); navigate('/auth'); }
  };

  const leave = async () => {
    if (!window.confirm(`Leave ${user?.orgName}? You'll lose access to its tasks until someone invites you again.`)) return;
    setBusy('leave');
    try {
      afterExit((await axios.post('/api/orgs/leave')).data);
    } catch (err) {
      say('leave', errText(err, 'Could not leave the workspace'), true);
    } finally { setBusy(''); }
  };

  const deleteOrg = async (e) => {
    e.preventDefault();
    if (!window.confirm(`Permanently delete ${user?.orgName} and all of its tasks, comments and history? This cannot be undone.`)) return;
    setBusy('delete');
    try {
      afterExit((await axios.delete('/api/orgs', { data: { confirmName: deleteName } })).data);
    } catch (err) {
      say('delete', errText(err, 'Could not delete the workspace'), true);
    } finally { setBusy(''); }
  };
  
  const [passwordData, setPasswordData] = useState({ currentPassword: '', newPassword: '' });
  const [passwordConfig, setPasswordConfig] = useState({ loading: false, success: false, error: '' });

  const handlePasswordUpdate = async (e) => {
    e.preventDefault();
    setPasswordConfig({ loading: true, success: false, error: '' });
    try {
      await axios.put('/api/users/password', passwordData);
      setPasswordConfig({ loading: false, success: true, error: '' });
      setMe((m) => (m ? { ...m, has_password: true } : m));
      setPasswordData({ currentPassword: '', newPassword: '' });
      setTimeout(() => setPasswordConfig(prev => ({ ...prev, success: false })), 3000);
    } catch (err) {
      setPasswordConfig({ loading: false, success: false, error: err.response?.data?.error || 'Failed to update password' });
    }
  };

  const SectionHeader = ({ icon: Icon, title, description }) => (
    <div className="mb-6">
      <h3 className="text-xl font-bold flex items-center gap-2 border-b border-border pb-3">
        <div className="bg-primary/10 p-2 rounded-xl text-primary"><Icon className="w-5 h-5" /></div>
        {title}
      </h3>
      {description && <p className="text-sm text-muted-foreground mt-2">{description}</p>}
    </div>
  );

  return (
    <div className="flex bg-background min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-y-auto w-full">
        <header className="h-16 border-b border-border shadow-sm shadow-foreground/5 px-8 flex items-center justify-between sticky top-0 bg-surface/95 backdrop-blur-xl z-20">
          <div className="flex items-center gap-4">
            <h2 className="text-xl font-bold tracking-tight">Configuration Profile</h2>
          </div>
          <div className="flex items-center gap-4">
            <ThemeToggle />
          </div>
        </header>

        <div className="p-8 max-w-4xl mx-auto space-y-10">
          
          {/* Profile Settings */}
          <section className="bg-card border border-border shadow-sm rounded-3xl p-8">
            <SectionHeader icon={User} title="Profile Settings" description="Manage your basic account details." />
            <div className="space-y-4 max-w-md">
              <div>
                <label className="text-sm font-bold text-muted-foreground">Email Address</label>
                <div className="w-full h-12 bg-secondary/50 rounded-xl px-4 flex items-center text-sm font-semibold mt-1">
                  {user?.email}
                </div>
              </div>
              <div>
                <label className="text-sm font-bold text-muted-foreground">Assigned Role</label>
                <div className="w-full h-12 bg-secondary/50 rounded-xl px-4 flex items-center text-sm font-bold uppercase tracking-wider text-primary mt-1">
                  {user?.role}
                </div>
              </div>
            </div>
          </section>

          {/* Appearance */}
          <section className="bg-card border border-border shadow-sm rounded-3xl p-8">
            <SectionHeader icon={Moon} title="Appearance Settings" description="Customize how the dashboard looks on your device." />
            <div className="flex items-center justify-between p-4 bg-muted/50 border border-border rounded-2xl">
              <div>
                <p className="font-bold text-sm">Color Mode Focus</p>
                <p className="text-xs text-muted-foreground">Toggle between Light and Dark application themes.</p>
              </div>
              <ThemeToggle />
            </div>
          </section>

          {/* Notifications */}
          <section className="bg-card border border-border shadow-sm rounded-3xl p-8">
            <SectionHeader icon={Bell} title="Notifications" description="Emails about your work, sent to your account address." />
            <div className="flex items-center justify-between p-4 bg-muted/50 border border-border rounded-2xl gap-4">
              <div>
                <p className="font-bold text-sm">Task emails</p>
                <p className="text-xs text-muted-foreground">When a task is assigned to you, and the day before one is due.</p>
              </div>
              <button role="switch" aria-checked={Boolean(me?.notify_email)} aria-label="Task emails" disabled={!me} onClick={toggleNotify}
                className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${me?.notify_email ? 'bg-primary' : 'bg-secondary'}`}>
                <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${me?.notify_email ? 'translate-x-5' : ''}`} />
              </button>
            </div>
            <Notice section="notify" />
          </section>

          {/* Security & Password */}
          <section className="bg-card border border-border shadow-sm rounded-3xl p-8">
            <SectionHeader icon={Shield} title="Password" description={me && !me.has_password
              ? 'You sign in with Google. Set a password to also sign in with your email.'
              : 'Changing your password signs you out on your other devices.'} />
            <form onSubmit={handlePasswordUpdate} className="space-y-4 max-w-md">
              {(!me || me.has_password) && <div>
                <label className="text-sm font-bold text-muted-foreground flex items-center gap-1"><Lock className="w-3 h-3"/> Current Password</label>
                <input 
                  type="password" required 
                  className="w-full h-12 bg-secondary/50 rounded-xl px-4 border-none text-sm font-medium mt-1"
                  value={passwordData.currentPassword}
                  onChange={e => setPasswordData({...passwordData, currentPassword: e.target.value})}
                />
              </div>}
              <div>
                <label className="text-sm font-bold text-muted-foreground flex items-center gap-1"><Shield className="w-3 h-3"/> New Password</label>
                <input 
                  type="password" required minLength={8}
                  className="w-full h-12 bg-secondary/50 rounded-xl px-4 border-none text-sm font-medium mt-1"
                  value={passwordData.newPassword}
                  onChange={e => setPasswordData({...passwordData, newPassword: e.target.value})}
                />
              </div>
              {passwordConfig.error && <p className="text-xs text-destructive font-bold">{passwordConfig.error}</p>}
              {passwordConfig.success && <p className="text-xs text-green-500 font-bold flex items-center gap-1"><CheckCircle2 className="w-4 h-4"/> Password saved. Other devices were signed out.</p>}
              <button 
                disabled={passwordConfig.loading}
                className="w-full h-12 rounded-xl text-white font-bold bg-primary hover:opacity-90 active:scale-95 transition-all mt-2"
              >
                {passwordConfig.loading ? 'Saving...' : me && !me.has_password ? 'Set Password' : 'Update Password'}
              </button>
            </form>
          </section>

          {/* Admin Context */}
          {user?.role === 'admin' && (
            <>
              <section className="bg-card border border-border shadow-sm rounded-3xl p-8">
                <SectionHeader icon={Building} title="Workspace" description="Settings for everyone in this workspace." />
                <form onSubmit={renameOrg} className="space-y-4 max-w-md">
                  <div>
                    <label htmlFor="org-name" className="text-sm font-bold text-muted-foreground">Workspace name</label>
                    <input id="org-name" required minLength={2} maxLength={80} value={orgName} onChange={(e) => setOrgName(e.target.value)}
                      className="w-full h-12 bg-secondary/50 rounded-xl px-4 border-none text-sm font-bold mt-1" />
                  </div>
                  <button disabled={busy === 'rename' || orgName.trim() === user?.orgName}
                    className="h-11 px-5 rounded-xl text-white font-bold bg-primary hover:opacity-90 disabled:opacity-50 text-sm">
                    {busy === 'rename' ? 'Saving...' : 'Save name'}
                  </button>
                  <Notice section="org" />
                  <div>
                    <label className="text-sm font-bold text-muted-foreground">Workspace ID</label>
                    <div className="w-full h-12 bg-secondary/50 rounded-xl px-4 flex items-center text-xs font-mono text-muted-foreground mt-1">{user?.orgId}</div>
                  </div>
                </form>
              </section>

              <section className="bg-card border border-border shadow-sm rounded-3xl p-8">
                <SectionHeader icon={Users} title="Team Management Gateway" description="Navigate to the isolated directory to invite or modify roles." />
                <Link to="/members" className="inline-flex h-12 items-center justify-center px-6 rounded-xl bg-secondary hover:bg-secondary/80 font-bold text-sm transition-colors border border-border border-b-2 active:translate-y-[1px] active:border-b">
                  Open Members Directory
                </Link>
              </section>

              {/* Danger Zone */}
              <section className="border-2 border-destructive/20 bg-destructive/5 rounded-3xl p-8 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-destructive/10 rounded-full blur-3xl -mr-32 -mt-32" />
                <SectionHeader icon={AlertTriangle} title="Danger Zone" description="Irreversible organizational modifications." />
                <p className="text-sm font-medium text-destructive mb-4">
                  Deleting <strong>{user?.orgName}</strong> permanently removes all of its tasks, comments, invitations and history for every member.
                </p>
                <form onSubmit={deleteOrg} className="space-y-3 max-w-md relative">
                  <label htmlFor="confirm-delete" className="text-sm font-bold">Type <span className="font-mono">{user?.orgName}</span> to confirm</label>
                  <input id="confirm-delete" value={deleteName} onChange={(e) => setDeleteName(e.target.value)} autoComplete="off"
                    className="w-full h-12 bg-background rounded-xl px-4 border border-destructive/30 text-sm" />
                  <button disabled={deleteName !== user?.orgName || busy === 'delete'}
                    className="h-12 px-6 rounded-xl font-bold text-sm text-destructive border-2 border-destructive hover:bg-destructive hover:text-white transition-all disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-destructive flex items-center gap-2">
                    {busy === 'delete' && <Loader2 className="w-4 h-4 animate-spin" />} Delete Workspace
                  </button>
                  <Notice section="delete" />
                </form>
              </section>
            </>
          )}

          {/* Leave */}
          <section className="bg-card border border-border shadow-sm rounded-3xl p-8">
            <SectionHeader icon={DoorOpen} title="Leave Workspace" description="Remove yourself from this workspace. Your other workspaces aren't affected." />
            <button onClick={leave} disabled={busy === 'leave'} className="h-11 px-5 rounded-xl font-bold text-sm border border-border hover:bg-secondary flex items-center gap-2">
              {busy === 'leave' && <Loader2 className="w-4 h-4 animate-spin" />} Leave {user?.orgName}
            </button>
            <Notice section="leave" />
          </section>

          {/* Global Footer Actions */}
          <div className="flex justify-center pt-8 pb-12">
            <button 
              onClick={async () => { await logout(); navigate('/auth'); }}
              className="flex items-center gap-2 text-sm font-bold text-muted-foreground hover:text-foreground transition-colors py-2 px-4 rounded-xl hover:bg-secondary"
            >
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
          </div>

        </div>
      </main>
    </div>
  );
};

export default Settings;
