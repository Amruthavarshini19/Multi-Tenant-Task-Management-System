import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { refreshAccessToken } from '../lib/http';

// Google sign-in lands here. The backend has already set the session cookie,
// so we just exchange it for an access token (no tokens travel in the URL).
const AuthCallback = () => {
  const navigate = useNavigate();
  const { applySession } = useAuth();
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    refreshAccessToken()
      .then((data) => {
        applySession(data);
        navigate('/dashboard', { replace: true });
      })
      .catch(() => navigate('/auth?error=google_failed', { replace: true }));
  }, [applySession, navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="text-center space-y-4">
        <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-muted-foreground font-medium">Signing you in with Google...</p>
      </div>
    </div>
  );
};

export default AuthCallback;
