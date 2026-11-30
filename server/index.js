import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import routes from './routes.js';
import { setupSocket } from './socket.js';

const secret = process.env.JWT_SECRET || '';
if (secret.length < 32 || /change_this/i.test(secret)) {
  console.error('JWT_SECRET is missing, too short (<32 chars) or still the placeholder. Set a real random secret in server/.env');
  process.exit(1);
}

const app = express();
app.set('trust proxy', 1); // behind Render's proxy, req.ip is the real client
const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';

app.use(cors({ origin: clientUrl }));
app.use(express.json({ limit: '100kb' }));
app.get('/', (_, res) => res.send('Collab server running'));
app.use('/api', routes);

// Express and Socket.IO share ONE http server (one port)
const server = http.createServer(app);
setupSocket(server, clientUrl);

await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/collab');
const port = process.env.PORT || 5000;
server.listen(port, () => console.log('Server running on port', port));
