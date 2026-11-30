import { useEffect, useState } from 'react';
import Auth from './Auth.jsx';
import Dashboard from './Dashboard.jsx';
import Workspace from './Workspace.jsx';
import { api } from './api.js';

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeId, setActiveId] = useState(null);

  useEffect(() => {
    let alive = true;
    const expired = () => { setUser(null); setActiveId(null); setCheckingSession(false); };
    window.addEventListener('collab:session-expired', expired);
    const token = localStorage.getItem('token');
    if (!token) { setCheckingSession(false); }
    else {
      api('/auth/me').then(({ user: current }) => {
        if (alive) { localStorage.setItem('user', JSON.stringify(current)); setUser(current); }
      }).catch(() => {
        localStorage.removeItem('token'); localStorage.removeItem('user');
        if (alive) setUser(null);
      }).finally(() => { if (alive) setCheckingSession(false); });
    }
    return () => { alive = false; window.removeEventListener('collab:session-expired', expired); };
  }, []);

  const login = ({ token, user }) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
    setUser(user);
  };
  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null); setActiveId(null);
  };

  if (checkingSession) return <div className="auth-shell"><p className="muted">Checking your session...</p></div>;
  if (!user) return <Auth onLogin={login} />;
  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setActiveId(null)} aria-label="Go to dashboard">
          <span className="brand-mark">C</span><span>collab<span className="brand-light">space</span></span>
        </button>
        <div className="topbar-right">
          <span className="online-pill"><i /> Workspace online</span>
          <div className="user-chip"><span className="avatar">{user.name?.[0]?.toUpperCase()}</span><span>{user.name}</span></div>
          <button className="btn btn-quiet btn-small" onClick={logout}>Log out</button>
        </div>
      </header>
      <main className="main-content">
        {activeId ? <Workspace id={activeId} user={user} onBack={() => setActiveId(null)} /> : <Dashboard onOpen={setActiveId} />}
      </main>
      <footer className="app-footer"><span>Collab Space</span><span>Make good work happen together.</span></footer>
    </div>
  );
}
