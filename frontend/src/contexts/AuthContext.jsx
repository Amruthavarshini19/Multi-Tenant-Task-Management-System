import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { setAccessToken, refreshAccessToken, setSessionEndedHandler } from '../lib/http';
import { startLive, stopLive } from '../lib/live';

const AuthContext = createContext();

// Clean up anything older versions of the app kept in localStorage
['accessToken', 'refreshToken', 'user', 'token', 'userRole', 'userId', 'userEmail', 'orgName']
  .forEach((k) => localStorage.removeItem(k));

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const endSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, []);

  // On page load, the httpOnly refresh cookie (if any) restores the session
  useEffect(() => {
    setSessionEndedHandler(endSession);
    refreshAccessToken()
      .then((data) => setUser(data.user))
      .catch(() => endSession())
      .finally(() => setLoading(false));
  }, [endSession]);

  // One live-updates stream per signed-in workspace
  useEffect(() => {
    if (!user) { stopLive(); return; }
    startLive();
    return stopLive;
  }, [user?.id, user?.orgId]); // eslint-disable-line react-hooks/exhaustive-deps

  const applySession = useCallback((data) => {
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data;
  }, []);

  // A fresh, private demo workspace; no sign-up needed
  const startDemo = async () => {
    const { data } = await axios.post('/api/auth/demo', null, { _skipAuthRetry: true });
    return applySession(data);
  };

  const login = async (email, password) => {
    const { data } = await axios.post('/api/auth/login', { email, password }, { _skipAuthRetry: true });
    return applySession(data);
  };

  // Sign-up doesn't log in: the account is activated by the emailed verification link
  const register = async (userData) => {
    const { data } = await axios.post('/api/auth/register', userData, { _skipAuthRetry: true });
    return data;
  };

  // Switch to another workspace this account belongs to
  const switchOrg = useCallback(async (orgId) => {
    const { data } = await axios.post('/api/auth/switch-org', { orgId });
    return applySession(data);
  }, [applySession]);

  // Re-read role/workspace after something changed them (e.g. a rename)
  const reloadSession = useCallback(async () => applySession(await refreshAccessToken()), [applySession]);

  const logout = useCallback(async () => {
    try {
      await axios.post('/api/auth/logout', null, { _skipAuthRetry: true });
    } catch {
      // Even if the server can't be reached, forget the session locally
    }
    endSession();
  }, [endSession]);

  return (
    <AuthContext.Provider value={{ user, loading, login, startDemo, register, logout, setUser, applySession, switchOrg, reloadSession }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
