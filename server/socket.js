import { Server } from 'socket.io';
import { verify } from './auth.js';
import { Workspace, Task, Message } from './models.js';
import { teammate } from './ai.js';

export function setupSocket(httpServer, clientUrl) {
  const io = new Server(httpServer, { cors: { origin: clientUrl } });
  const timers = new Map(); // workspaceId -> debounce timer for notes
  const voice = new Map();  // room -> Set(socketId) currently in the voice call
  const screen = new Map(); // room -> { granted } | { presenter, name }
  const safe = (fn) => (...a) => Promise.resolve(fn(...a)).catch(console.error);

  // Every socket must carry a valid JWT, same as the REST API
  io.use((socket, next) => {
    try { socket.user = verify(socket.handshake.auth.token); next(); }
    catch { next(new Error('unauthorized')); }
  });

  const people = async (room) =>
    (await io.in(room).fetchSockets()).map((s) => ({ sid: s.id, uid: s.data.uid, name: s.data.name }));
  const sendPresence = async (room) => io.to(room).emit('presence', await people(room));
  const toAdmins = async (room, event, payload) =>
    (await io.in(room).fetchSockets()).filter((s) => s.data.isAdmin).forEach((s) => s.emit(event, payload));
  const screenInfo = (room) => {
    const s = screen.get(room);
    return s?.presenter ? { sid: s.presenter, name: s.name } : null;
  };

  io.on('connection', (socket) => {
    let room = null;
    const wsId = () => socket.data.wsId;

    // ---------- join a workspace room (membership checked) ----------
    socket.on('join', safe(async (id) => {
      const ws = await Workspace.findOne({ _id: id, members: socket.user.id }).select('owner');
      if (!ws) return;
      socket.data = {
        uid: socket.user.id,
        name: socket.user.name,
        wsId: String(id),
        isAdmin: String(ws.owner) === String(socket.user.id),
      };
      room = 'ws:' + id;
      socket.join(room);
      await sendPresence(room);
      socket.emit('voice:list', [...(voice.get(room) || [])]);
      socket.emit('screen:state', screenInfo(room));
    }));

    // ---------- live notes ----------
    socket.on('notes:update', (text) => {
      if (!room || typeof text !== 'string') return;
      const id = wsId();
      socket.to(room).emit('notes:update', text);
      clearTimeout(timers.get(id));
      timers.set(id, setTimeout(() => Workspace.updateOne({ _id: id }, { notes: text }).catch(console.error), 800));
    });

    // ---------- tasks ----------
    const sendTasks = async () =>
      io.to(room).emit('tasks', await Task.find({ workspace: wsId() }).sort('createdAt'));

    socket.on('task:add', safe(async ({ text, assignee }) => {
      if (!room || !text?.trim()) return;
      await Task.create({ workspace: wsId(), text: text.trim(), assignee: assignee || '', createdBy: socket.data.name });
      await sendTasks();
    }));
    socket.on('task:update', safe(async ({ id, status, assignee }) => {
      if (!room) return;
      const patch = {};
      if (['todo', 'doing', 'done'].includes(status)) patch.status = status;
      if (typeof assignee === 'string') patch.assignee = assignee;
      await Task.updateOne({ _id: id, workspace: wsId() }, patch);
      await sendTasks();
    }));
    socket.on('task:delete', safe(async (id) => {
      if (!room) return;
      await Task.deleteOne({ _id: id, workspace: wsId() });
      await sendTasks();
    }));

    // ---------- chat + AI teammate ----------
    socket.on('chat:typing', () => room && socket.to(room).emit('chat:typing', socket.data.name));

    socket.on('chat:send', safe(async (text) => {
      if (!room || typeof text !== 'string' || !text.trim()) return;
      text = text.trim().slice(0, 1000);
      const msg = await Message.create({ workspace: wsId(), name: socket.data.name, text });
      io.to(room).emit('chat:new', msg);

      if (/^@ai\b/i.test(text)) {
        io.to(room).emit('chat:ai-typing', true);
        try {
          const ws = await Workspace.findById(wsId()).select('notes');
          const recent = (await Message.find({ workspace: wsId() }).sort('-createdAt').limit(15))
            .reverse().map((m) => `${m.name}: ${m.text}`).join('\n');
          const answer = await teammate({ notes: ws.notes, history: recent, prompt: text.replace(/^@ai\b/i, '').trim() || 'Help us.' });
          const reply = await Message.create({ workspace: wsId(), name: 'AI teammate', text: answer, isAi: true });
          io.to(room).emit('chat:new', reply);
        } finally {
          io.to(room).emit('chat:ai-typing', false);
        }
      }
    }));

    // ---------- voice: server only tells people who is in the call; audio flows peer to peer ----------
    socket.on('voice:join', () => {
      if (!room) return;
      if (!voice.has(room)) voice.set(room, new Set());
      const existing = [...voice.get(room)];
      voice.get(room).add(socket.id);
      socket.emit('voice:peers', existing); // the newcomer calls everyone already in the call
      io.to(room).emit('voice:list', [...voice.get(room)]);
    });
    const leaveVoice = () => {
      if (!room) return;
      voice.get(room)?.delete(socket.id);
      io.to(room).emit('voice:list', [...(voice.get(room) || [])]);
    };
    socket.on('voice:leave', leaveVoice);

    // ---------- WebRTC signaling relay (offers, answers, ICE candidates) ----------
    socket.on('rtc:signal', ({ to, data } = {}) => {
      const target = io.sockets.sockets.get(to);
      if (!room || !target || target.data.wsId !== wsId()) return;
      if (data?.kind === 'screen') {
        // screen signals only flow between the approved presenter and viewers
        const p = screen.get(room)?.presenter;
        if (!p || (socket.id !== p && to !== p)) return;
      }
      target.emit('rtc:signal', { from: socket.id, data });
    });

    // ---------- screen share with admin approval ----------
    socket.on('screen:request', safe(async () => {
      if (!room) return;
      if (screen.get(room)?.presenter) return socket.emit('screen:busy');
      if (socket.data.isAdmin) { screen.set(room, { granted: socket.id }); return socket.emit('screen:granted'); }
      await toAdmins(room, 'screen:request', { sid: socket.id, name: socket.data.name });
    }));

    socket.on('screen:decide', ({ sid, approve } = {}) => {
      if (!room || !socket.data.isAdmin) return; // only the admin can approve
      const target = io.sockets.sockets.get(sid);
      if (!target || target.data.wsId !== wsId()) return;
      if (approve && !screen.get(room)?.presenter) {
        screen.set(room, { granted: sid });
        target.emit('screen:granted');
      } else {
        target.emit('screen:denied');
      }
    });

    socket.on('screen:start', () => {
      if (!room || screen.get(room)?.granted !== socket.id) return; // must have been approved
      screen.set(room, { presenter: socket.id, name: socket.data.name });
      io.to(room).emit('screen:state', screenInfo(room));
    });

    const stopScreen = () => { screen.delete(room); io.to(room).emit('screen:state', null); };
    socket.on('screen:stop', () => {
      const s = screen.get(room);
      if (s && (s.presenter === socket.id || socket.data.isAdmin)) stopScreen();
    });

    // ---------- disconnect ----------
    socket.on('disconnect', safe(async () => {
      if (!room) return;
      leaveVoice();
      const s = screen.get(room);
      if (s && (s.presenter === socket.id || s.granted === socket.id)) stopScreen();
      await sendPresence(room);
    }));
  });
}
