// Quick client-side check. The server does the real check (domain + mail records)
// and the emailed verification link proves the inbox actually exists.
const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const RESERVED_TLDS = ['local', 'localhost', 'test', 'example', 'invalid', 'internal', 'lan', 'home', 'corp'];

export function emailProblem(raw) {
  const email = String(raw || '').trim().toLowerCase();
  if (!email) return 'Email is required';
  if (email.length > 254 || !EMAIL_RE.test(email) || email.includes('..')) return 'Please enter a valid email address';
  const tld = email.split('.').pop();
  if (RESERVED_TLDS.includes(tld)) return "This email domain can't receive mail. Please use a real email address";
  return null;
}
