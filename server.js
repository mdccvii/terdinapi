import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';

const app = express();
app.use(cors({ origin: '*', credentials: false }));

// Serve static files from project root (one-level up from /server)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const staticDir = path.resolve(__dirname, '..');
app.use(express.static(staticDir));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

// Room structure: roomCode => Set(socketId)
const rooms = new Map();

io.on('connection', (socket) => {
  let currentRoom = null;

  socket.on('create-room', (roomCode, ack) => {
    if (rooms.has(roomCode)) {
      ack({ ok: false, error: 'ROOM_EXISTS' });
      return;
    }
    rooms.set(roomCode, new Set([socket.id]));
    socket.join(roomCode);
    currentRoom = roomCode;
    ack({ ok: true });
  });

  socket.on('join-room', (roomCode, ack) => {
    const set = rooms.get(roomCode);
    if (!set) {
      ack({ ok: false, error: 'ROOM_NOT_FOUND' });
      return;
    }
    if (set.size >= 2) {
      ack({ ok: false, error: 'ROOM_FULL' });
      return;
    }
    set.add(socket.id);
    socket.join(roomCode);
    currentRoom = roomCode;

    // Notify others in the room
    socket.to(roomCode).emit('peer-joined', { socketId: socket.id });
    ack({ ok: true, peers: Array.from(set).filter(id => id !== socket.id) });
  });

  // WebRTC signaling
  socket.on('signal', ({ to, data }) => {
    io.to(to).emit('signal', { from: socket.id, data });
  });

  socket.on('leave-room', () => {
    if (!currentRoom) return;
    const set = rooms.get(currentRoom);
    if (set) {
      set.delete(socket.id);
      socket.to(currentRoom).emit('peer-left', { socketId: socket.id });
      if (set.size === 0) rooms.delete(currentRoom);
    }
    socket.leave(currentRoom);
    currentRoom = null;
  });

  socket.on('disconnect', () => {
    if (!currentRoom) return;
    const set = rooms.get(currentRoom);
    if (set) {
      set.delete(socket.id);
      socket.to(currentRoom).emit('peer-left', { socketId: socket.id });
      if (set.size === 0) rooms.delete(currentRoom);
    }
  });
});

app.get('/health', (req, res) => res.json({ ok: true }));

// Fallback to index.html for SPA routes
app.get('*', (req, res) => res.sendFile(path.join(staticDir, 'index.html')));

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log(`Signaling server listening on :${PORT}`));
