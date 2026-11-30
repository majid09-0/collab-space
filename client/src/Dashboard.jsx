import { useEffect, useState } from 'react';
import { api } from './api.js';

export default function Dashboard({ onOpen }) {
  const [list, setList] = useState([]);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => { api('/workspaces').then(setList).catch((e) => setErr(e.message)); }, []);

  async function act(path, body) {
    setErr('');
    try {
      const ws = await api(path, { method: 'POST', body });
      if (path === '/workspaces') setName('');
      if (path === '/workspaces/join') setCode('');
      setList((items) => [ws, ...items.filter((item) => item._id !== ws._id)]);
      onOpen(ws._id);
    } catch (e) { setErr(e.message); }
  }

  async function copyCode(e, value) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      setTimeout(() => setCopied(''), 1800);
    } catch { setErr('Clipboard access unavailable. Select and copy the invite code manually.'); }
  }

  const filtered = list.filter((w) => w.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="dashboard">
      <section className="welcome-banner">
        <div className="welcome-copy">
          <span className="eyebrow"><i className="eyebrow-dot" /> YOUR TEAM, IN SYNC</span>
          <h1>Good work happens <em>together.</em></h1>
          <p>Bring your people, conversations and plans into one focused space.</p>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <div className="orbit orbit-one" /><div className="orbit orbit-two" />
          <span className="orbit-core">C</span><span className="orbit-node node-one">✦</span><span className="orbit-node node-two">↗</span><span className="orbit-node node-three">◎</span>
        </div>
      </section>

      <section className="action-grid">
        <form className="action-card create-card" onSubmit={(e) => { e.preventDefault(); act('/workspaces', { name }); }}>
          <div className="action-icon purple-icon">＋</div>
          <div className="action-copy"><h2>Create a workspace</h2><p>Start a fresh space for your team.</p></div>
          <div className="action-input-row"><input aria-label="Workspace name" placeholder="e.g. Product launch team" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn btn-primary" disabled={!name.trim()}>Create space <span>→</span></button></div>
        </form>
        <form className="action-card join-card" onSubmit={(e) => { e.preventDefault(); act('/workspaces/join', { code }); }}>
          <div className="action-icon mint-icon">↗</div>
          <div className="action-copy"><h2>Join a workspace</h2><p>Have an invite code? Jump right in.</p></div>
          <div className="action-input-row"><input aria-label="Invite code" placeholder="Enter invite code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /><button className="btn btn-dark" disabled={!code.trim()}>Join space <span>→</span></button></div>
        </form>
      </section>

      {err && <div className="error-banner">{err}</div>}

      <section className="workspace-section">
        <div className="section-heading">
          <div><span className="eyebrow">YOUR TEAM HUB</span><h2>Your workspaces <span className="count-badge">{list.length}</span></h2></div>
          <div className="search-wrap"><span>⌕</span><input aria-label="Search workspaces" placeholder="Find a workspace..." value={query} onChange={(e) => setQuery(e.target.value)} /></div>
        </div>
        {list.length === 0 ? (
          <div className="empty-state"><div className="empty-symbol">✳</div><h3>Your next big thing starts here.</h3><p>Create a workspace or join your team with an invite code.</p></div>
        ) : filtered.length === 0 ? (
          <div className="empty-state compact-empty">No workspaces match “{query}”.</div>
        ) : (
          <div className="workspace-cards">
            {filtered.map((w, index) => (
              <article key={w._id} className="workspace-card" onClick={() => onOpen(w._id)} tabIndex="0" onKeyDown={(e) => e.key === 'Enter' && onOpen(w._id)}>
                <div className={`workspace-symbol symbol-${index % 4}`}>{w.name?.trim()?.[0]?.toUpperCase() || 'W'}</div>
                <div className="workspace-card-main"><h3>{w.name}</h3><p><span className="member-dot" /> {w.members.length} {w.members.length === 1 ? 'member' : 'members'} <span className="meta-separator">·</span> Shared workspace</p></div>
                <div className="workspace-card-actions">
                  <button className="invite-copy" onClick={(e) => copyCode(e, w.code)} title="Copy invite code">{copied === w.code ? 'Copied ✓' : `Invite ${w.code} ⧉`}</button>
                  <span className="card-arrow">↗</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
