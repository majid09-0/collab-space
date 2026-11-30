import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, API } from './api.js';
import { useRtc } from './useRtc.js';
import People from './People.jsx';
import Chat from './Chat.jsx';
import Tasks from './Tasks.jsx';

function ScreenView({ stream }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted />;
}

export default function Workspace({ id, user, onBack }) {
  const [ws, setWs] = useState(null);
  const [notes, setNotes] = useState('');
  const [tasks, setTasks] = useState([]);
  const [messages, setMessages] = useState([]);
  const [presence, setPresence] = useState([]);
  const [typing, setTyping] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [tab, setTab] = useState('chat');
  const [sock, setSock] = useState(null);
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [focusMode, setFocusMode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [screenHidden, setScreenHidden] = useState(false);
  const screenFrameRef = useRef(null);
  const rtc = useRtc(sock);

  async function openScreenFullscreen() {
    try {
      if (screenFrameRef.current?.requestFullscreen) await screenFrameRef.current.requestFullscreen();
    } catch {
      setErr('Fullscreen could not be opened in this browser.');
    }
  }

  useEffect(() => {
    let alive = true;
    // 1) saved data over normal HTTP
    api(`/workspaces/${id}`)
      .then((d) => {
        if (!alive) return;
        setWs(d.workspace); setNotes(d.workspace.notes); setTasks(d.tasks); setMessages(d.messages);
      })
      .catch((e) => setErr(e.message));
    // 2) live updates over WebSocket
    const s = io(API, { auth: { token: localStorage.getItem('token') } });
    let t;
    s.on('connect', () => s.emit('join', id));
    s.on('notes:update', setNotes);
    s.on('tasks', setTasks);
    s.on('presence', setPresence);
    s.on('chat:new', (m) => setMessages((l) => [...l, m]));
    s.on('chat:ai-typing', setAiBusy);
    s.on('chat:typing', (name) => {
      setTyping(name);
      clearTimeout(t);
      t = setTimeout(() => setTyping(''), 2000);
    });
    setSock(s);
    return () => { alive = false; clearTimeout(t); s.disconnect(); };
  }, [id]);

  const onNotes = (e) => { setNotes(e.target.value); sock.emit('notes:update', e.target.value); };
  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(ws.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { setErr('Could not copy invite code. Please copy it manually.'); }
  }
  async function summarize() {
    setBusy(true);
    setSummary('');
    try { setSummary((await api(`/workspaces/${id}/summary`, { method: 'POST' })).summary); }
    catch (e) { setSummary(e.message); }
    setBusy(false);
  }

  if (err) return <div className="error">{err} <button className="link" onClick={onBack}>Back to workspaces</button></div>;
  if (!ws || !sock) return <p className="muted">Loading workspace...</p>;

  const isAdmin = String(ws.owner) === String(user.id);
  const presenterIsMe = rtc.presenter?.sid === sock.id;
  const names = [...new Set([...ws.members.map((m) => m.name), ...presence.map((p) => p.name)])];

  return (
    <div className="workspace-view">
      <div className="room-head">
        <div className="room-title-block">
          <button className="back-link" onClick={onBack}>← All workspaces</button>
          <span className="eyebrow">TEAM WORKSPACE</span>
          <h1>{ws.name}</h1>
          <p className="room-subtitle">Your team's shared space to think, plan and build.</p>
        </div>
        <div className="room-head-actions">
          <div className="invite-chip"><span>INVITE CODE</span><b>{ws.code}</b><button onClick={copyInvite}>{copied ? 'Copied ✓' : 'Copy'}</button></div>
        </div>
      </div>

      {isAdmin && rtc.requests.map((q) => (
        <div key={q.sid} className="ask">
          <span><b>{q.name}</b> wants to share their screen</span>
          <span className="row">
            <button className="primary" onClick={() => rtc.decide(q.sid, true)}>Allow</button>
            <button onClick={() => rtc.decide(q.sid, false)}>Decline</button>
          </span>
        </div>
      ))}

      {rtc.presenter && (
        <div className="stage">
          <div className="stage-bar">
            <span>{presenterIsMe ? 'You are sharing your screen' : `${rtc.presenter.name} is sharing their screen`}</span>
            <div className="stage-actions">
              {!presenterIsMe && (
                <>
                  <button onClick={() => setScreenHidden((v) => !v)}>{screenHidden ? 'Show screen' : 'Hide screen'}</button>
                  {!screenHidden && <button onClick={openScreenFullscreen}>Full screen ⤢</button>}
                </>
              )}
              {(presenterIsMe || isAdmin) && <button onClick={rtc.stopShare}>Stop sharing</button>}
            </div>
          </div>
          {!presenterIsMe && (
            screenHidden ? (
              <div className="stage-hidden">Screen preview hidden. Sharing is still active.</div>
            ) : (
              <div className="stage-media" ref={screenFrameRef}>
                {rtc.screenStream ? <ScreenView stream={rtc.screenStream} /> : <p>Connecting to the screen...</p>}
              </div>
            )
          )}
        </div>
      )}

      <div className={`room-grid${focusMode ? ' focus-mode' : ''}`}>
        {!focusMode && <People members={ws.members} presence={presence} rtc={rtc} me={user} ownerId={String(ws.owner)} sockId={sock.id} isAdmin={isAdmin} />}

        <section className="notes panel">
          <div className="panel-heading">
            <div><span className="eyebrow">SHARED DOCUMENT</span><h2>Team notes</h2><p>Ideas, decisions and useful links — all in one place.</p></div>
            <button className="btn btn-quiet btn-small" onClick={() => setFocusMode(!focusMode)}>{focusMode ? 'Exit focus ↙' : 'Focus mode ⤢'}</button>
          </div>
          <textarea value={notes} onChange={onNotes} placeholder="Start writing your team's notes here..." />
          <div className="notes-footer"><span>{notes.trim() ? notes.trim().split(/\\s+/).length : 0} words <i /> Live collaboration enabled</span><button className="btn btn-primary" onClick={summarize} disabled={busy}>{busy ? 'Thinking...' : '✦ Summarise with AI'}</button></div>
          {summary && <pre className="summary">{summary}</pre>}
        </section>

        {!focusMode && <section className="side panel">
          <div className="tabs">
            <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>Chat</button>
            <button className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')}>
              Tasks ({tasks.filter((t) => t.status !== 'done').length})
            </button>
          </div>
          {tab === 'chat'
            ? <Chat messages={messages} me={user.name} typing={typing} aiBusy={aiBusy}
                onSend={(t) => sock.emit('chat:send', t)} onTyping={() => sock.emit('chat:typing')} />
            : <Tasks tasks={tasks} names={names} emit={(ev, p) => sock.emit(ev, p)} />}
        </section>}
      </div>
    </div>
  );
}
