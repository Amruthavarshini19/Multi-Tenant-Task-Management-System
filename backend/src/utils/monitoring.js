// Optional error monitoring with Sentry. Does nothing unless SENTRY_DSN is set.
let Sentry = null;

export async function initMonitoring() {
    if (!process.env.SENTRY_DSN) return;
    Sentry = await import("@sentry/node");
    Sentry.init({
        dsn: process.env.SENTRY_DSN,
        environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
        release: process.env.APP_VERSION,
        tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || 0),
        sendDefaultPii: false,
        beforeSend(event) {
            // Never send cookies or auth headers
            if (event.request?.headers) {
                delete event.request.headers.cookie;
                delete event.request.headers.authorization;
            }
            delete event.request?.cookies;
            return event;
        },
    });
    console.log("Error monitoring enabled (Sentry)");
}

/** Reports an unexpected error. Safe to call when monitoring is off. */
export function captureError(err, { req } = {}) {
    if (!Sentry) return;
    Sentry.withScope((scope) => {
        if (req) {
            scope.setTag("requestId", req.id);
            scope.setContext("request", { method: req.method, path: req.originalUrl });
            if (req.user) scope.setUser({ id: req.user.userId }), scope.setTag("orgId", req.user.orgId);
        }
        Sentry.captureException(err);
    });
}
