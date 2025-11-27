const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = process.env.PORT || 8080;
const UPLOAD_DIR = path.join(__dirname, '..', 'app', 'assets', 'samples');

// simple storage for projects (in-memory + simple file)
const PROJECTS_FILE = path.join(__dirname, 'projects.json');
let projects = {};
if (fs.existsSync(PROJECTS_FILE)) {
  try { projects = JSON.parse(fs.readFileSync(PROJECTS_FILE)); } catch (e) { projects = {}; }
}

// express static to serve client and uploaded samples
app.use('/samples', express.static(UPLOAD_DIR));
app.use(express.json());

// multer for uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, UPLOAD_DIR);
  },
  filename: function (req, file, cb) {
    // preserve original name but avoid collisions by prefixing timestamp
    const safeName = Date.now() + '-' + file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_');
    cb(null, safeName);
  }
});
const upload = multer({ storage });

// upload endpoint for sample files
app.post('/upload-sample', upload.single('sample'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no file' });
  const publicUrl = `/samples/${req.file.filename}`;
  res.json({ url: publicUrl, name: req.file.originalname });
});

// project save/load
app.post('/save-project', (req, res) => {
  const { id, data } = req.body;
  const pid = id || Date.now().toString(36);
  projects[pid] = data;
  fs.writeFileSync(PROJECTS_FILE, JSON.stringify(projects, null, 2));
  res.json({ id: pid });
});

app.get('/project/:id', (req, res) => {
  const p = projects[req.params.id];
  if (!p) return res.status(404).json({ error: 'not found' });
  res.json(p);
});

// simple listing of samples
app.get('/samples-list', (req, res) => {
  const files = fs.readdirSync(UPLOAD_DIR).filter(f => !f.startsWith('.'));
  res.json(files.map(f => ({ url: '/samples/' + f, name: f })));
});

// WebSocket realtime server for transport & edits
const clients = new Map();

function broadcastRoom(room, msg, except = null) {
  for (const [ws, meta] of clients.entries()) {
    if (meta.room === room && ws.readyState === WebSocket.OPEN && ws !== except) {
      ws.send(JSON.stringify(msg));
    }
  }
}

wss.on('connection', (ws) => {
  const id = Math.random().toString(36).slice(2,9);
  clients.set(ws, { id, room: null });
  ws.send(JSON.stringify({ type: 'welcome', id }));

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    const meta = clients.get(ws);

    if (msg.type === 'join') {
      meta.room = msg.room || 'default';
      ws.send(JSON.stringify({ type: 'joined', room: meta.room }));
      broadcastRoom(meta.room, { type: 'peer-joined', id: meta.id }, ws);
      return;
    }

    if (msg.type === 'save-request') {
      // broadcast state to room to let clients agree on project state before saving
      broadcastRoom(meta.room, { type: 'save-request', from: meta.id, payload: msg.payload }, ws);
      return;
    }

    // general sync messages: transport, note edits, mixer changes
    if (msg.type === 'sync' && meta.room) {
      const out = { ...msg, from: meta.id, ts: Date.now() };
      broadcastRoom(meta.room, out, ws);
    }
  });

  ws.on('close', () => {
    const meta = clients.get(ws);
    if (meta && meta.room) broadcastRoom(meta.room, { type: 'peer-left', id: meta.id });
    clients.delete(ws);
  });
});

// ensure upload dir exists
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

server.listen(PORT, () => {
  console.log('Server listening on http://localhost:' + PORT);
});
