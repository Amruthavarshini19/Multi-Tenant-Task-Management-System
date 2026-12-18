import { getAccessToken, refreshAccessToken } from './http';

// Live updates over Server-Sent Events. fetch() is used instead of EventSource
// so the access token travels in a header, never in the URL.
let controller = null;
let stopped = true;
let retryMs = 1000;
const pending = new Map(); // projectId -> timer (batch bursts of events)

function dispatch(evt) {
  if (evt.type === 'notification') {
    window.dispatchEvent(new CustomEvent('taskflow:notification'));
    return;
  }
  if (evt.type === 'project.changed') window.dispatchEvent(new CustomEvent('taskflow:projects-changed', { detail: evt }));
  // Several changes in quick succession → one refetch
  const key = evt.projectId || 'all';
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => {
    pending.delete(key);
    window.dispatchEvent(new CustomEvent('taskflow:tasks-changed', { detail: { projectId: evt.projectId } }));
  }, 250));
}

async function connect() {
  if (stopped) return;
  controller = new AbortController();
  try {
    let token = getAccessToken();
    if (!token) token = (await refreshAccessToken()).accessToken;
    const res = await fetch('/api/events', { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
    if (res.status === 401) {
      await refreshAccessToken(); // expired or stale: get a fresh token, then reconnect
      throw new Error('reauth');
    }
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    retryMs = 1000;
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let i;
      while ((i = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const line = block.split('\n').find((l) => l.startsWith('data: '));
        if (line) { try { dispatch(JSON.parse(line.slice(6))); } catch { /* ignore malformed */ } }
      }
    }
    // Server closed the stream (e.g. token about to expire): catch up, then reconnect
    window.dispatchEvent(new CustomEvent('taskflow:tasks-changed', { detail: {} }));
  } catch (e) {
    if (stopped || e.name === 'AbortError') return;
    retryMs = Math.min(retryMs * 2, 30_000);
  }
  if (!stopped) setTimeout(connect, retryMs);
}

export function startLive() {
  stopLive();
  stopped = false;
  connect();
}

export function stopLive() {
  stopped = true;
  controller?.abort();
  controller = null;
}
