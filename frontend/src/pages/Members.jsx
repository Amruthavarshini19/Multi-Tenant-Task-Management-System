import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { useAuth } from '../contexts/AuthContext';
import Sidebar from '../components/Sidebar';
import ThemeToggle from '../components/ThemeToggle';
import NotificationBell from '../components/NotificationBell';
import { UserPlus, Mail, Shield, User, CheckCircle2, Clock, Trash2, RotateCw, X, Loader2, Send } from 'lucide-react';
import { emailProblem } from '../utils/email';
import { PlanLimitNote } from '../components/taskUi';
import { apiError } from '../components/taskUi';

const Members = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [limitHit, setLimitHit] = useState(false);

  const fetchAll = useCallback(async () => {
    try {
      const [m, i] = await Promise.all([
        axios.get('/api/users'),
        isAdmin ? axios.get('/api/invites') : Promise.resolve({ data: [] }),
      ]);
      setMembers(m.data || []);
      setInvites(i.data || []);
    } catch (err) {
      setError(apiError(err, 'Could not load members'));
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const flash = (msg) => { setNotice(msg); setError(''); setTimeout(() => setNotice(''), 4000); };

  const act = async (id, fn, success) => {
    setBusyId(id);
    setError('');
    try {
      await fn();
      if (success) flash(success);
      await fetchAll();
    } catch (err) {
      setError(apiError(err));
      setLimitHit(err.response?.data?.code === 'PLAN_LIMIT');
    } finally {
      setBusyId(null);
    }
  };

  const changeRole = (m, role) => act(m.id, () => axios.patch(`/api/users/${m.id}/role`, { role }),
    `${m.email} is now ${role === 'admin' ? 'an admin' : 'a member'}.`);

  const removeMember = (m) => {
    if (!window.confirm(`Remove ${m.email} from this workspace? Their tasks will become unassigned and they'll be signed out of it.`)) return;
    act(m.id, () => axios.delete(`/api/users/${m.id}`), `${m.email} was removed.`);
  };

  const resendInvite = (inv) => act(inv.id, () => axios.post('/api/invites', { email: inv.email, role: inv.role }),
    `A new invitation was sent to ${inv.email}.`);

  const revokeInvite = (inv) => {
    if (!window.confirm(`Cancel the invitation for ${inv.email}?`)) return;
    act(inv.id, () => axios.delete(`/api/invites/${inv.id}`), 'Invitation cancelled.');
  };

  const adminCount = members.filter((m) => m.role === 'admin').length;

  return (
    <div className="flex bg-background min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-y-auto w-full">
        <header className="h-16 border-b border-border px-8 flex items-center justify-between sticky top-0 bg-background/80 backdrop-blur-md z-20">
          <h2 className="text-xl font-bold tracking-tight">Members Directory</h2>
          <div className="flex items-center gap-4">
            <NotificationBell />
            <ThemeToggle />
            {isAdmin && (
              <button onClick={() => setIsModalOpen(true)}
                className="bg-primary text-primary-foreground h-10 px-4 rounded-xl font-semibold text-sm flex items-center gap-2 hover:opacity-90 active:scale-95 transition-all">
                <UserPlus className="w-4 h-4" />
                <span>Invite Member</span>
              </button>
            )}
          </div>
        </header>

        <div className="p-8 max-w-5xl mx-auto space-y-6">
          {error && <div role="alert" className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}{limitHit && <PlanLimitNote />}</div>}
          {notice && <div role="status" className="text-sm text-green-600 font-medium bg-green-500/10 p-3 rounded-lg">{notice}</div>}

          <div className="glass-card rounded-3xl overflow-hidden border-border/50">
            {loading ? (
              <div className="p-12 space-y-4">
                {[1, 2, 3].map((i) => <div key={i} className="h-16 w-full animate-pulse bg-secondary/30 rounded-xl" />)}
              </div>
            ) : (
              <div className="divide-y divide-border/50">
                {members.map((member) => {
                  const isMe = member.id === user.id;
                  const lastAdmin = member.role === 'admin' && adminCount <= 1;
                  return (
                    <div key={member.id} className="p-5 hover:bg-secondary/20 transition-colors flex items-center justify-between gap-4 flex-wrap">
                      <div className="flex items-center gap-5 min-w-0">
                        <div className="w-12 h-12 rounded-full premium-gradient flex items-center justify-center shrink-0 border-2 border-background shadow-md">
                          <span className="text-white font-bold text-lg">{member.email.charAt(0).toUpperCase()}</span>
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-3 flex-wrap">
                            <span className="font-bold">{member.email.split('@')[0]}</span>
                            {isMe && <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-bold uppercase">You</span>}
                            {member.email_verified === false && (
                              <span className="text-[10px] bg-orange-500/10 text-orange-500 px-2 py-0.5 rounded-full font-bold uppercase flex items-center gap-1" title="Hasn't verified their email yet, so can't sign in">
                                <Clock className="w-3 h-3" /> Pending verification
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-muted-foreground mt-1 flex items-center gap-1.5 truncate">
                            <Mail className="w-3.5 h-3.5 shrink-0" /> {member.email}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {isAdmin ? (
                          <select aria-label={`Role for ${member.email}`} value={member.role} disabled={busyId === member.id || lastAdmin}
                            title={lastAdmin ? 'A workspace needs at least one admin' : undefined}
                            onChange={(e) => changeRole(member, e.target.value)}
                            className="h-9 bg-secondary/50 rounded-lg px-3 border-none text-xs font-bold uppercase cursor-pointer disabled:cursor-not-allowed disabled:opacity-60">
                            <option value="admin">Admin</option>
                            <option value="member">Member</option>
                          </select>
                        ) : (
                          <span className={`text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full border flex items-center gap-1.5 ${
                            member.role === 'admin' ? 'bg-purple-500/10 text-purple-500 border-purple-500/20' : 'bg-blue-500/10 text-blue-500 border-blue-500/20'}`}>
                            {member.role === 'admin' ? <Shield className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
                            {member.role}
                          </span>
                        )}
                        {isAdmin && !isMe && (
                          <button onClick={() => removeMember(member)} disabled={busyId === member.id || lastAdmin}
                            className="p-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 disabled:opacity-40"
                            title="Remove from workspace" aria-label={`Remove ${member.email}`}>
                            {busyId === member.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {isAdmin && invites.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-bold text-sm uppercase tracking-wider text-muted-foreground">Pending invitations</h3>
              <div className="glass-card rounded-3xl overflow-hidden border-border/50 divide-y divide-border/50">
                {invites.map((inv) => (
                  <div key={inv.id} className="p-4 flex items-center justify-between gap-4 flex-wrap">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{inv.email}</p>
                      <p className="text-xs text-muted-foreground">
                        {inv.role === 'admin' ? 'Admin' : 'Member'} · invited {new Date(inv.created_at).toLocaleDateString()}
                        {inv.invited_by_email && ` by ${inv.invited_by_email}`}
                        {inv.expired ? <span className="text-destructive font-semibold"> · expired</span> : ` · expires ${new Date(inv.expires_at).toLocaleDateString()}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => resendInvite(inv)} disabled={busyId === inv.id}
                        className="h-9 px-3 rounded-lg text-xs font-bold bg-secondary hover:bg-secondary/80 flex items-center gap-1.5">
                        <RotateCw className="w-3.5 h-3.5" /> Resend
                      </button>
                      <button onClick={() => revokeInvite(inv)} disabled={busyId === inv.id}
                        className="h-9 px-3 rounded-lg text-xs font-bold text-destructive hover:bg-destructive/10 flex items-center gap-1.5">
                        <X className="w-3.5 h-3.5" /> Cancel
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>

      <InviteModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)}
        onInviteSuccess={(email) => { flash(`Invitation sent to ${email}.`); fetchAll(); }} />
    </div>
  );
};

const InviteModal = ({ isOpen, onClose, onInviteSuccess }) => {
  const [formData, setFormData] = useState({ email: '', role: 'member' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [limitHit, setLimitHit] = useState(false);

  if (!isOpen) return null;

  const close = () => { setSentTo(''); setError(''); setFormData({ email: '', role: 'member' }); onClose(); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const problem = emailProblem(formData.email);
    if (problem) { setError(problem); return; }
    setLoading(true);
    setError('');
    try {
      await axios.post('/api/invites', formData);
      setSentTo(formData.email.trim().toLowerCase());
      onInviteSuccess(formData.email.trim().toLowerCase());
    } catch (err) {
      setError(apiError(err, 'Failed to send the invitation'));
      setLimitHit(err.response?.data?.code === 'PLAN_LIMIT');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in duration-300" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="glass-card w-full max-w-md rounded-3xl overflow-hidden shadow-2xl border-primary/20 animate-in zoom-in-95 duration-300">
        <div className={`${sentTo ? 'bg-green-500' : 'premium-gradient'} p-6 text-white flex justify-between items-center transition-colors`}>
          <div className="flex items-center gap-3">
            {sentTo ? <CheckCircle2 className="w-6 h-6" /> : <UserPlus className="w-6 h-6" />}
            <h3 className="text-xl font-bold">{sentTo ? 'Invitation Sent' : 'Invite Team Member'}</h3>
          </div>
          <button onClick={close} aria-label="Close" className="p-1 hover:bg-white/20 rounded-lg"><X className="w-5 h-5" /></button>
        </div>

        {sentTo ? (
          <div className="p-8 space-y-6 bg-card/50 text-center">
            <p className="text-sm text-muted-foreground">
              We've emailed <span className="font-semibold text-foreground">{sentTo}</span> an invitation. They'll choose their own
              password when they accept it. The link is valid for 7 days.
            </p>
            <button onClick={close} className="w-full h-12 rounded-xl font-bold text-sm bg-green-500 text-white hover:bg-green-600 transition-colors">Done</button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-8 space-y-5 bg-card/50">
            <div className="space-y-2">
              <label className="text-sm font-bold" htmlFor="invite-email">Email Address</label>
              <input id="invite-email" type="email" required autoFocus
                className="w-full h-12 bg-secondary/50 rounded-xl px-4 border-none text-sm"
                placeholder="colleague@company.com" value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold" htmlFor="invite-role">Role</label>
              <select id="invite-role" className="w-full h-12 bg-secondary/50 rounded-xl px-4 border-none text-sm cursor-pointer"
                value={formData.role} onChange={(e) => setFormData({ ...formData, role: e.target.value })}>
                <option value="member">Member - Can view and update tasks assigned to them</option>
                <option value="admin">Admin - Full access to the workspace</option>
              </select>
            </div>
            {error && <div className="text-sm text-destructive font-medium bg-destructive/10 p-3 rounded-lg">{error}{limitHit && <PlanLimitNote />}</div>}
            <div className="flex gap-3 pt-2">
              <button type="button" onClick={close} className="flex-1 h-12 rounded-xl font-bold text-sm bg-secondary hover:bg-secondary/80">Cancel</button>
              <button disabled={loading} className="flex-1 h-12 rounded-xl font-bold text-sm premium-gradient text-white flex items-center justify-center gap-2 hover:opacity-90 active:scale-95 transition-all">
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <><Send className="w-4 h-4" /> Send Invite</>}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default Members;
