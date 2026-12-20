import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ProjectsProvider } from './contexts/ProjectsContext';
import GlobalTaskDrawer from './components/GlobalTaskDrawer';
import DemoBanner from './components/DemoBanner';
import ServerWakeNotice from './components/ServerWakeNotice';
import './lib/slowServer';
import { ThemeProvider } from './contexts/ThemeContext';
import Auth from './pages/Auth';
import Dashboard from './pages/Dashboard';
import Members from './pages/Members';
import AuditLogs from './pages/AuditLogs';
import AuthCallback from './pages/AuthCallback';
import MyWork from './pages/MyWork';
import Project from './pages/Project';
import Settings from './pages/Settings';
import ResetPassword from './pages/ResetPassword';
import VerifyEmail from './pages/VerifyEmail';
import AcceptInvite from './pages/AcceptInvite';
import Billing from './pages/Billing';
import { Terms, Privacy, Refunds, Contact, Shipping, About } from './pages/Legal';
import Home from './pages/Home';
import Pricing from './pages/Pricing';

const ProtectedRoute = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center">Loading...</div>;
  if (!user) return <Navigate to="/auth" />;
  // Keyed by workspace: switching workspace remounts the page so it reloads its data
  return <React.Fragment key={user.orgId}><DemoBanner />{children}<GlobalTaskDrawer /></React.Fragment>;
};

const AppRoutes = () => {
  return (
    <Routes>
      <Route path="/auth" element={<Auth />} />
      <Route path="/auth/callback" element={<AuthCallback />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/accept-invite" element={<AcceptInvite />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/refunds" element={<Refunds />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/shipping" element={<Shipping />} />
      <Route path="/about" element={<About />} />
      <Route path="/pricing" element={<Pricing />} />
      <Route path="/" element={<Home />} />
      <Route path="/billing" element={<ProtectedRoute><Billing /></ProtectedRoute>} />
      <Route path="/my-work" element={<ProtectedRoute><MyWork /></ProtectedRoute>} />
      <Route path="/projects/:id" element={<ProtectedRoute><Project /></ProtectedRoute>} />
      <Route 
        path="/dashboard" 
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/members" 
        element={
          <ProtectedRoute>
            <Members />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/audit" 
        element={
          <ProtectedRoute>
            <AuditLogs />
          </ProtectedRoute>
        } 
      />
      <Route path="/my-tasks" element={<Navigate to="/my-work" replace />} />
      <Route 
        path="/settings" 
        element={
          <ProtectedRoute>
            <Settings />
          </ProtectedRoute>
        } 
      />
      <Route path="*" element={<Navigate to="/dashboard" />} />
    </Routes>
  );
};

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Router>
          <div className="min-h-screen transition-colors duration-300">
            <ProjectsProvider>
              <AppRoutes />
              <ServerWakeNotice />
            </ProjectsProvider>
          </div>
        </Router>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
