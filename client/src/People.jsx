export default function People({ members, presence, rtc, me, ownerId, sockId, isAdmin }) {
  const online = new Set(presence.map((p) => p.uid));
  const list = [...members];
  presence.forEach((p) => { if (!list.some((m) => m._id === p.uid)) list.push({ _id: p.uid, name: p.name }); });

  const sidsOf = (uid) => presence.filter((p) => p.uid === uid).map((p) => p.sid);
  const inVoice = (uid) => sidsOf(uid).some((s) => rtc.voiceList.includes(s));
  const talking = (uid) => sidsOf(uid).some((s) => rtc.speaking[s]);

  const s = rtc.screenStatus;
  const someoneElse = rtc.presenter && rtc.presenter.sid !== sockId;

  return (
    <aside className="people">
      <h3>People</h3>
      <ul>
        {list.map((m) => (
          <li key={m._id} className={online.has(m._id) ? 'on' : 'off'}>
            <i className={'dot' + (talking(m._id) ? ' talk' : '')} />
            <span>{m.name}{m._id === me.id ? ' (you)' : ''}</span>
            {m._id === ownerId && <small className="muted">admin</small>}
            {inVoice(m._id) && <small className="mic">in voice</small>}
          </li>
        ))}
      </ul>

      <div className="ctl">
        <h4>Voice</h4>
        {!rtc.inVoice ? (
          <button className="primary" onClick={rtc.joinVoice}>Join voice</button>
        ) : (
          <div className="row">
            <button onClick={rtc.toggleMute}>{rtc.muted ? 'Unmute' : 'Mute'}</button>
            <button onClick={rtc.leaveVoice}>Leave</button>
          </div>
        )}
        {rtc.voiceError && <div className="error small">{rtc.voiceError}</div>}
        <p className="muted small">Use earphones to avoid echo.</p>
      </div>

      <div className="ctl">
        <h4>Screen</h4>
        {s === 'sharing' ? (
          <button onClick={rtc.stopShare}>Stop sharing</button>
        ) : s === 'granted' ? (
          <button className="primary" onClick={rtc.startShare}>Start sharing</button>
        ) : s === 'requested' ? (
          <p className="muted small">Waiting for the admin to approve...</p>
        ) : (
          <button disabled={someoneElse} onClick={rtc.requestScreen}>
            {someoneElse ? `${rtc.presenter.name} is sharing` : isAdmin ? 'Share my screen' : 'Request to share screen'}
          </button>
        )}
        {s === 'denied' && <p className="error small">The admin declined your request.</p>}
        {s === 'busy' && <p className="error small">Someone is already sharing.</p>}
      </div>
    </aside>
  );
}
