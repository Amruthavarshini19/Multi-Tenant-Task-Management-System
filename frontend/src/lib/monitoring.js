// Optional error monitoring. Only loads Sentry when VITE_SENTRY_DSN is set at build time.
let sentry = null;

export async function initMonitoring() {
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) return;
  sentry = await import('@sentry/react');
  sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    sendDefaultPii: false,
    tracesSampleRate: 0,
  });
}

export function captureError(error, context) {
  sentry?.captureException(error, context ? { extra: context } : undefined);
}
