import { useState } from 'react';
import { api } from './api.js';

export default function Auth({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const set = (k) => (e) => setF((old) => ({ ...old, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const result = await api(`/auth/${mode}`, { method: 'POST', body: {
        name: f.name.trim(), email: f.email.trim().toLowerCase(), password: f.password,
      }, auth: false });
      onLogin(result);
    } catch (x) { setErr(x.message); }
    finally { setBusy(false); }
  }

  function switchMode() {
    setMode((m) => m === 'login' ? 'register' : 'login');
    setErr('');
    setF({ name: '', email: '', password: '' });
  }

  return (
    <div className="auth-shell">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand"><span className="brand-mark">C</span><span>collab<span className="brand-light">space</span></span></div>
        <span className="eyebrow">WORK BETTER, TOGETHER</span>
        <h1>{mode === 'login' ? 'Welcome back.' : 'Create your space.'}</h1>
        <p className="muted">One page where your whole group writes and plans together.</p>
        {mode === 'register' && <input autoComplete="name" maxLength={40} required minLength={2} placeholder="Your name" value={f.name} onChange={set('name')} />}
        <input type="email" autoComplete="email" required maxLength={254} placeholder="Email" value={f.email} onChange={set('email')} />
        <div className="password-field">
          <input type={showPassword ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'register' ? 8 : 1} maxLength={72} placeholder={mode === 'register' ? 'Password (8–72 characters)' : 'Password'} value={f.password} onChange={set('password')} />
          <button type="button" className="password-toggle" onClick={() => setShowPassword((v) => !v)}>{showPassword ? 'Hide' : 'Show'}</button>
        </div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn btn-primary auth-submit" disabled={busy}>{busy ? 'Please wait...' : mode === 'login' ? 'Log in' : 'Create account'}</button>
        <button type="button" className="link" onClick={switchMode} disabled={busy}>
          {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Log in'}
        </button>
      </form>
    </div>
  );
}
