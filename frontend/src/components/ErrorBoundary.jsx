import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { captureError } from '../lib/monitoring';

/** Shows a friendly screen instead of a blank page if a component crashes. */
export default class ErrorBoundary extends React.Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error(error);
    captureError(error, { componentStack: info.componentStack });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-8">
        <div className="max-w-md text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-destructive/10 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-8 h-8 text-destructive" />
          </div>
          <h1 className="text-2xl font-bold">Something went wrong</h1>
          <p className="text-muted-foreground text-sm">The page hit an unexpected error. Reloading usually fixes it; your work is saved on the server.</p>
          <button onClick={() => window.location.reload()} className="h-11 px-6 rounded-xl bg-primary text-primary-foreground font-semibold">
            Reload
          </button>
        </div>
      </div>
    );
  }
}
