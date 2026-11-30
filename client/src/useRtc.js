import { useEffect, useRef, useState } from 'react';

// STUN helps browsers find each other. Strict networks may also need a TURN server.
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

// ICE candidates can arrive before the remote description is set, so queue them
const flush = (pc) => { (pc._q || []).forEach((c) => pc.addIceCandidate(c).catch(() => {})); pc._q = []; };
const addIce = (pc, c) => { if (pc.remoteDescription) pc.addIceCandidate(c).catch(() => {}); else (pc._q = pc._q || []).push(c); };

// Calls onChange(true/false) depending on whether the stream is loud enough (who is speaking)
function watchLevel(stream, onChange) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  const an = ctx.createAnalyser();
  an.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Uint8Array(an.frequencyBinCount);
  const t = setInterval(() => {
    an.getByteFrequencyData(buf);
    onChange(buf.reduce((a, b) => a + b, 0) / buf.length > 12);
  }, 200);
  return () => { clearInterval(t); ctx.close().catch(() => {}); };
}

export function useRtc(sock) {
  const [inVoice, setInVoice] = useState(false);
  const [muted, setMuted] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [voiceList, setVoiceList] = useState([]);   // socket ids currently in the call
  const [speaking, setSpeaking] = useState({});     // socket id -> true/false
  const [presenter, setPresenter] = useState(null); // { sid, name } of whoever is sharing
  const [screenStatus, setScreenStatus] = useState('idle'); // idle | requested | granted | sharing | denied | busy
  const [requests, setRequests] = useState([]);     // admin only: pending screen requests
  const [screenStream, setScreenStream] = useState(null);

  // mutable things that must not trigger re-renders
  const r = useRef({ local: null, vpcs: {}, spcs: {}, audios: {}, stops: {}, share: null });

  const setSpeak = (sid, v) => setSpeaking((s) => (!!s[sid] === v ? s : { ...s, [sid]: v }));

  const makePc = (kind, sid) => {
    const pc = new RTCPeerConnection(ICE);
    pc.onicecandidate = (e) => e.candidate &&
      sock.emit('rtc:signal', { to: sid, data: { kind, type: 'ice', candidate: e.candidate } });
    return pc;
  };
  const send = (to, data) => sock.emit('rtc:signal', { to, data });

  // ---------------- voice (mesh: one connection per pair of people) ----------------
  const voicePeer = (sid) => {
    const R = r.current;
    if (R.vpcs[sid]) return R.vpcs[sid];
    const pc = makePc('voice', sid);
    R.local?.getTracks().forEach((t) => pc.addTrack(t, R.local));
    pc.ontrack = (e) => {
      const el = R.audios[sid] || (R.audios[sid] = new Audio());
      el.srcObject = e.streams[0];
      el.play().catch(() => {});
      R.stops[sid]?.();
      R.stops[sid] = watchLevel(e.streams[0], (v) => setSpeak(sid, v));
    };
    R.vpcs[sid] = pc;
    return pc;
  };

  const dropVoice = (sid) => {
    const R = r.current;
    R.vpcs[sid]?.close(); delete R.vpcs[sid];
    R.stops[sid]?.(); delete R.stops[sid];
    if (R.audios[sid]) { R.audios[sid].srcObject = null; delete R.audios[sid]; }
    setSpeaking((s) => { const n = { ...s }; delete n[sid]; return n; });
  };

  const stopLocalAudio = () => {
    const R = r.current;
    R.local?.getTracks().forEach((t) => t.stop());
    R.local = null;
    R.stops.me?.(); delete R.stops.me;
  };

  const joinVoice = async () => {
    if (r.current.local) return;
    setVoiceError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      r.current.local = stream;
      r.current.stops.me = watchLevel(stream, (v) => setSpeak(sock.id, v));
      setInVoice(true);
      setMuted(false);
      sock.emit('voice:join');
    } catch {
      setVoiceError('Allow microphone access in the browser to join voice.');
    }
  };

  const leaveVoice = () => {
    sock.emit('voice:leave');
    Object.keys(r.current.vpcs).forEach(dropVoice);
    stopLocalAudio();
    setInVoice(false);
    setSpeaking({});
  };

  const toggleMute = () => {
    const next = !muted;
    r.current.local?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    setMuted(next);
  };

  // ---------------- screen share ----------------
  const requestScreen = () => { setScreenStatus('requested'); sock.emit('screen:request'); };

  // must run from a click (browser rule), so approval only reveals a "Start sharing" button
  const startShare = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
      const track = stream.getVideoTracks()[0];
      track.contentHint = 'detail'; // keep code text sharp
      track.onended = () => sock.emit('screen:stop'); // browser's own "Stop sharing" bar
      r.current.share = stream;
      setScreenStatus('sharing');
      sock.emit('screen:start');
    } catch {
      setScreenStatus('idle');
    }
  };
  const stopShare = () => sock.emit('screen:stop');
  const decide = (sid, approve) => {
    sock.emit('screen:decide', { sid, approve });
    setRequests((l) => l.filter((x) => x.sid !== sid));
  };

  // ---------------- signaling + socket events ----------------
  const onSignal = async ({ from, data }) => {
    const R = r.current;
    if (!data) return;
    const { kind, type } = data;
    try {
      if (kind === 'voice') {
        if (!R.local) return;
        if (type === 'offer') {
          const pc = voicePeer(from);
          await pc.setRemoteDescription(data.sdp);
          flush(pc);
          await pc.setLocalDescription(await pc.createAnswer());
          send(from, { kind, type: 'answer', sdp: pc.localDescription });
        } else if (type === 'answer') {
          const pc = R.vpcs[from];
          if (pc) { await pc.setRemoteDescription(data.sdp); flush(pc); }
        } else if (type === 'ice' && R.vpcs[from]) addIce(R.vpcs[from], data.candidate);
      }

      if (kind === 'screen') {
        if (type === 'need' && R.share) {
          // presenter side: a viewer asked for the stream, so send them an offer
          R.spcs[from]?.close();
          const pc = makePc('screen', from);
          R.share.getTracks().forEach((t) => pc.addTrack(t, R.share));
          R.spcs[from] = pc;
          await pc.setLocalDescription(await pc.createOffer());
          send(from, { kind, type: 'offer', sdp: pc.localDescription });
        } else if (type === 'offer') {
          // viewer side
          R.spcs[from]?.close();
          const pc = makePc('screen', from);
          pc.ontrack = (e) => setScreenStream(e.streams[0]);
          R.spcs[from] = pc;
          await pc.setRemoteDescription(data.sdp);
          flush(pc);
          await pc.setLocalDescription(await pc.createAnswer());
          send(from, { kind, type: 'answer', sdp: pc.localDescription });
        } else if (type === 'answer') {
          const pc = R.spcs[from];
          if (pc) { await pc.setRemoteDescription(data.sdp); flush(pc); }
        } else if (type === 'ice' && R.spcs[from]) addIce(R.spcs[from], data.candidate);
      }
    } catch (e) {
      console.error('rtc error', e);
    }
  };

  const closeAll = () => {
    const R = r.current;
    Object.keys(R.vpcs).forEach(dropVoice);
    stopLocalAudio();
    Object.values(R.spcs).forEach((pc) => pc.close());
    R.spcs = {};
    R.share?.getTracks().forEach((t) => t.stop());
    R.share = null;
  };

  useEffect(() => {
    if (!sock) return;

    sock.on('rtc:signal', onSignal);

    sock.on('voice:peers', async (peers) => {
      for (const sid of peers) {
        const pc = voicePeer(sid);
        await pc.setLocalDescription(await pc.createOffer());
        send(sid, { kind: 'voice', type: 'offer', sdp: pc.localDescription });
      }
    });
    sock.on('voice:list', (list) => {
      setVoiceList(list);
      Object.keys(r.current.vpcs).forEach((sid) => { if (!list.includes(sid)) dropVoice(sid); });
    });

    sock.on('screen:state', (p) => {
      const R = r.current;
      const mine = p && p.sid === sock.id;
      if (!mine) { Object.values(R.spcs).forEach((pc) => pc.close()); R.spcs = {}; }
      if (!p) {
        R.share?.getTracks().forEach((t) => t.stop());
        R.share = null;
        setScreenStatus((s) => (s === 'sharing' || s === 'busy' ? 'idle' : s));
      }
      setPresenter(p);
      setScreenStream(null);
      if (p && !mine) send(p.sid, { kind: 'screen', type: 'need' }); // ask the presenter to send the stream
    });
    sock.on('screen:granted', () => setScreenStatus('granted'));
    sock.on('screen:denied', () => setScreenStatus('denied'));
    sock.on('screen:busy', () => setScreenStatus('busy'));
    sock.on('screen:request', (q) => setRequests((l) => (l.some((x) => x.sid === q.sid) ? l : [...l, q])));

    return closeAll;
  }, [sock]);

  return {
    inVoice, muted, voiceError, voiceList, speaking, joinVoice, leaveVoice, toggleMute,
    presenter, screenStatus, screenStream, requests, requestScreen, startShare, stopShare, decide,
  };
}
