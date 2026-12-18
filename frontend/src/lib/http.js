import axios from 'axios';

// The access token lives only in memory (never localStorage), so a script
// injected into the page can't read it from storage. A page reload gets a
// fresh one from the httpOnly refresh cookie via /api/auth/refresh.
let accessToken = null;
let onSessionEnded = () => {};
let refreshing = null;

export const setAccessToken = (token) => {
  accessToken = token;
  if (token) axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
  else delete axios.defaults.headers.common['Authorization'];
};

export const getAccessToken = () => accessToken;

export const setSessionEndedHandler = (fn) => { onSessionEnded = fn; };

/** Exchanges the refresh cookie for a new access token. Concurrent callers share one request. */
export const refreshAccessToken = () => {
  refreshing ??= axios.post('/api/auth/refresh', null, { _skipAuthRetry: true })
    .then(({ data }) => {
      setAccessToken(data.accessToken);
      return data;
    })
    .finally(() => { refreshing = null; });
  return refreshing;
};

const RETRYABLE = new Set(['TOKEN_EXPIRED', 'TOKEN_MISSING', 'TOKEN_STALE']);

axios.interceptors.response.use(
  (res) => res,
  async (error) => {
    const { response, config } = error;
    if (!response || !config || config._skipAuthRetry || config._retried) throw error;
    if (response.status !== 401) throw error;

    const code = response.data?.code;
    if (RETRYABLE.has(code) && config.url?.startsWith('/api/') && !config.url.startsWith('/api/auth/')) {
      try {
        await refreshAccessToken();
        config._retried = true;
        config.headers = { ...config.headers, Authorization: `Bearer ${accessToken}` };
        return axios(config);
      } catch {
        onSessionEnded();
        throw error;
      }
    }
    if (code === 'TOKEN_REVOKED' || code === 'TOKEN_INVALID') onSessionEnded();
    throw error;
  }
);

export default axios;
