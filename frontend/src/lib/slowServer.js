import axios from 'axios';

// The free backend sleeps when nobody has used it for a while; the first
// request then takes up to a minute. If any API call is still waiting after
// a few seconds, tell the page so it can explain the wait.
const SLOW_AFTER_MS = 4000;
const pending = new Map();
let nextId = 0;
let slow = false;

const setSlow = (value) => {
  if (value === slow) return;
  slow = value;
  window.dispatchEvent(new CustomEvent('taskflow:server-slow', { detail: { slow } }));
};

const done = (config) => {
  const id = config?._slowId;
  if (id === undefined) return;
  clearTimeout(pending.get(id));
  pending.delete(id);
  if (pending.size === 0) setSlow(false);
};

axios.interceptors.request.use((config) => {
  const id = nextId++;
  config._slowId = id;
  pending.set(id, setTimeout(() => setSlow(true), SLOW_AFTER_MS));
  return config;
});
axios.interceptors.response.use(
  (res) => { done(res.config); return res; },
  (err) => { done(err.config); throw err; },
);

export const isServerSlow = () => slow;
