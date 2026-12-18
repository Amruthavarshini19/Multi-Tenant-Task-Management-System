import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { setAccessToken, refreshAccessToken, setSessionEndedHandler } from '../lib/http';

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

  const applySession = useCallback((data) => {
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data;
  }, []);

  const login = async (email, password) => {
    const { data } = await axios.post('/api/auth/login', { email, password }, { _skipAuthRetry: true });
    return applySession(data);
  };

  // Sign-up doesn't log in: the account is activated by the emailed verification link
  const register = async (userData) => {
    const { data } = await axios.post('/api/auth/register', userData, { _skipAuthRetry: true });
    return data;
  };

  const logout = useCallback(async () => {
    try {
      await axios.post('/api/auth/logout', null, { _skipAuthRetry: true });
    } catch {
      // Even if the server can't be reached, forget the session locally
    }
    endSession();
  }, [endSession]);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, setUser, applySession }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
