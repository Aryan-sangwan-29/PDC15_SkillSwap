require('dotenv').config();
const http = require('http');
const path = require('path');
const fs = require('fs');
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { Server } = require('socket.io');
const db = require('./db');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const uploadsDir = process.env.UPLOADS_DIR || path.join(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safe}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 15 * 1024 * 1024 } });

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(uploadsDir));
app.use(express.static(path.join(__dirname, 'public')));

function parseSkills(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr.map((s) => String(s).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function getUserCards(userId) {
  return db.prepare(`
    SELECT id, mode, skill_name, level, free_hours, availability, created_at
    FROM skill_cards WHERE user_id = ? ORDER BY id DESC
  `).all(userId);
}

function sanitizeUser(row, includePrivate = false) {
  if (!row) return null;
  const cards = getUserCards(row.id);
  const teachCards = cards.filter((c) => c.mode === 'teach').map((c) => c.skill_name);
  const learnCards = cards.filter((c) => c.mode === 'learn').map((c) => c.skill_name);

  const base = {
    id: row.id,
    name: row.name,
    bio: row.bio || '',
    availability: row.availability || 'Flexible',
    free_hours: Number(row.free_hours || 2),
    teach_skills: teachCards.length ? teachCards : parseSkills(row.teach_skills),
    learn_skills: learnCards.length ? learnCards : parseSkills(row.learn_skills),
    cards,
    exchange_hours: Number(row.exchange_hours || 0),
    rating_avg: Number(row.rating_avg || 5).toFixed(1),
    rating_count: Number(row.rating_count || 0)
  };
  if (includePrivate) {
    base.email = row.email;
    base.phone = row.phone;
  }
  return base;
}

function signToken(userId) {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: '7d' });
}

function verifyToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    return db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId) || null;
  } catch {
    return null;
  }
}

function authMiddleware(req, res, next) {
  const token = req.cookies?.ss_token || req.headers.authorization?.replace('Bearer ', '');
  const user = verifyToken(token);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  req.user = user;
  next();
}

function isSwapParticipant(swapId, userId) {
  const swap = db.prepare('SELECT * FROM swap_requests WHERE id = ?').get(Number(swapId));
  if (!swap) return null;
  if (swap.requester_id !== userId && swap.receiver_id !== userId) return null;
  return swap;
}

function hasAcceptedSwap(userA, userB) {
  const row = db.prepare(`
    SELECT id FROM swap_requests
    WHERE status IN ('accepted', 'completed')
      AND ((requester_id = ? AND receiver_id = ?) OR (requester_id = ? AND receiver_id = ?))
    LIMIT 1
  `).get(userA, userB, userB, userA);
  return Boolean(row);
}

// Public ICE config (STUN + optional TURN from env)
app.get('/api/rtc-config', (_req, res) => {
  const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (process.env.TURN_URLS) {
    const urls = process.env.TURN_URLS.split(',').map((s) => s.trim()).filter(Boolean);
    const server = { urls };
    if (process.env.TURN_USERNAME) server.username = process.env.TURN_USERNAME;
    if (process.env.TURN_CREDENTIAL) server.credential = process.env.TURN_CREDENTIAL;
    iceServers.push(server);
  }
  res.json({ iceServers });
});

app.post('/api/auth/signup', (req, res) => {
  const { name, email, password, phone } = req.body || {};
  if (!name || !email || !password || !phone) {
    return res.status(400).json({ error: 'Name, email, password, and phone are required.' });
  }
  const cleanEmail = String(email).trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail)) {
    return res.status(409).json({ error: 'Email already registered.' });
  }
  const hash = bcrypt.hashSync(String(password), 10);
  const info = db.prepare('INSERT INTO users (name, email, password_hash, phone) VALUES (?, ?, ?, ?)').run(
    String(name).trim(), cleanEmail, hash, String(phone).trim()
  );
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('ss_token', signToken(user.id), { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 7 * 86400e3 });
  res.status(201).json({ user: sanitizeUser(user, true) });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password required.' });
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim().toLowerCase());
  if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials.' });
  }
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('ss_token', signToken(user.id), { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 7 * 86400e3 });
  res.json({ user: sanitizeUser(user, true) });
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie('ss_token');
  res.json({ ok: true });
});

app.get('/api/me', authMiddleware, (req, res) => res.json({ user: sanitizeUser(req.user, true) }));

app.put('/api/profile', authMiddleware, (req, res) => {
  const { name, phone, bio, availability, free_hours } = req.body || {};
  db.prepare(`
    UPDATE users SET name = ?, phone = ?, bio = ?, availability = ?, free_hours = ? WHERE id = ?
  `).run(
    String(name || req.user.name).trim(),
    String(phone || req.user.phone).trim(),
    String(bio ?? req.user.bio).trim(),
    String(availability || req.user.availability).trim(),
    Math.max(1, Math.min(40, Number(free_hours) || req.user.free_hours || 2)),
    req.user.id
  );
  res.json({ user: sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id), true) });
});

app.get('/api/cards', authMiddleware, (req, res) => res.json({ cards: getUserCards(req.user.id) }));

app.post('/api/cards', authMiddleware, (req, res) => {
  const mode = String(req.body?.mode || '').toLowerCase();
  const skillName = String(req.body?.skill_name || '').trim();
  const level = String(req.body?.level || 'Intermediate').trim();
  const freeHours = Math.max(1, Math.min(40, Number(req.body?.free_hours) || 2));
  const availability = String(req.body?.availability || 'Flexible').trim();
  if (!['teach', 'learn'].includes(mode) || !skillName) {
    return res.status(400).json({ error: 'Mode and skill name are required.' });
  }
  const info = db.prepare(`
    INSERT INTO skill_cards (user_id, mode, skill_name, level, free_hours, availability) VALUES (?, ?, ?, ?, ?, ?)
  `).run(req.user.id, mode, skillName, level, freeHours, availability);
  res.status(201).json({ card: db.prepare('SELECT * FROM skill_cards WHERE id = ?').get(info.lastInsertRowid) });
});

app.delete('/api/cards/:id', authMiddleware, (req, res) => {
  const info = db.prepare('DELETE FROM skill_cards WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'Card not found.' });
  res.json({ ok: true });
});

app.get('/api/explore', authMiddleware, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const me = sanitizeUser(req.user, false);
  const meTeach = new Set(me.teach_skills.map((s) => s.toLowerCase()));
  const meLearn = new Set(me.learn_skills.map((s) => s.toLowerCase()));

  const profiles = db.prepare('SELECT * FROM users WHERE id != ? ORDER BY rating_avg DESC, id DESC').all(req.user.id)
    .map((row) => {
      const u = sanitizeUser(row, false);
      const teachesWhatINeed = u.teach_skills.map((s) => s.toLowerCase()).filter((s) => meLearn.has(s));
      const needsWhatITeach = u.learn_skills.map((s) => s.toLowerCase()).filter((s) => meTeach.has(s));
      const isMutual = teachesWhatINeed.length > 0 && needsWhatITeach.length > 0;
      u.mutual_match = isMutual;
      u.match_score = teachesWhatINeed.length * 3 + needsWhatITeach.length * 3 + (isMutual ? 5 : 0);
      u.unlocked_phone = hasAcceptedSwap(req.user.id, u.id) ? row.phone : null;
      return u;
    })
    .filter((u) => !q || `${u.name} ${u.bio} ${u.teach_skills.join(' ')} ${u.learn_skills.join(' ')}`.toLowerCase().includes(q))
    .sort((a, b) => b.match_score - a.match_score || b.id - a.id);

  res.json({ profiles });
});

app.get('/api/swaps', authMiddleware, (req, res) => {
  const rows = db.prepare(`
    SELECT sr.*, rq.name AS requester_name, rq.phone AS requester_phone, rv.name AS receiver_name, rv.phone AS receiver_phone
    FROM swap_requests sr
    JOIN users rq ON rq.id = sr.requester_id
    JOIN users rv ON rv.id = sr.receiver_id
    WHERE sr.requester_id = ? OR sr.receiver_id = ?
    ORDER BY sr.updated_at DESC, sr.id DESC
  `).all(req.user.id, req.user.id);

  const swaps = rows.map((r) => {
    const unlocked = r.status === 'accepted' || r.status === 'completed';
    const isRequester = r.requester_id === req.user.id;
    return {
      id: r.id,
      partner_id: isRequester ? r.receiver_id : r.requester_id,
      partner_name: isRequester ? r.receiver_name : r.requester_name,
      partner_phone: unlocked ? (isRequester ? r.receiver_phone : r.requester_phone) : null,
      teach_skill: r.teach_skill,
      learn_skill: r.learn_skill,
      agreed_minutes: Number(r.agreed_minutes || 60),
      message: r.message || '',
      status: r.status,
      direction: isRequester ? 'outgoing' : 'incoming',
      can_rate: isRequester ? !r.requester_rated : !r.receiver_rated,
      created_at: r.created_at
    };
  });
  res.json({ swaps });
});

app.post('/api/swaps', authMiddleware, (req, res) => {
  const receiverId = Number(req.body?.receiver_id);
  if (!receiverId || receiverId === req.user.id) return res.status(400).json({ error: 'Valid partner required.' });
  if (!db.prepare('SELECT id FROM users WHERE id = ?').get(receiverId)) return res.status(404).json({ error: 'Partner not found.' });
  const mins = Math.max(15, Math.min(240, Number(req.body?.agreed_minutes) || 60));
  const info = db.prepare(`
    INSERT INTO swap_requests (requester_id, receiver_id, teach_skill, learn_skill, agreed_minutes, message) VALUES (?, ?, ?, ?, ?, ?)
  `).run(req.user.id, receiverId, String(req.body?.teach_skill || 'Skill').trim(), String(req.body?.learn_skill || 'Skill').trim(), mins, String(req.body?.message || '').trim());
  res.status(201).json({ id: info.lastInsertRowid, status: 'pending' });
});

app.post('/api/swaps/:id/respond', authMiddleware, (req, res) => {
  const swap = db.prepare('SELECT * FROM swap_requests WHERE id = ?').get(Number(req.params.id));
  if (!swap) return res.status(404).json({ error: 'Swap not found.' });
  if (swap.receiver_id !== req.user.id) return res.status(403).json({ error: 'Only receiver can respond.' });
  const nextStatus = req.body?.action === 'accept' ? 'accepted' : req.body?.action === 'decline' ? 'declined' : null;
  if (!nextStatus) return res.status(400).json({ error: 'Invalid action.' });
  db.prepare("UPDATE swap_requests SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(nextStatus, swap.id);
  res.json({ id: swap.id, status: nextStatus });
});

app.post('/api/swaps/:id/complete', authMiddleware, (req, res) => {
  const swap = isSwapParticipant(req.params.id, req.user.id);
  if (!swap) return res.status(403).json({ error: 'Forbidden.' });
  const mins = Math.max(1, Number(req.body?.minutes_completed) || swap.agreed_minutes || 60);
  const hours = Number((mins / 60).toFixed(2));
  const tx = db.transaction(() => {
    db.prepare("UPDATE swap_requests SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(swap.id);
    db.prepare('INSERT INTO session_logs (swap_id, minutes_completed, hours_credited) VALUES (?, ?, ?)').run(swap.id, mins, hours);
    db.prepare('UPDATE users SET exchange_hours = ROUND(exchange_hours + ?, 2) WHERE id IN (?, ?)').run(hours, swap.requester_id, swap.receiver_id);
  });
  tx();
  res.json({ ok: true, minutes_completed: mins, hours_credited: hours });
});

app.post('/api/swaps/:id/rate', authMiddleware, (req, res) => {
  const swap = isSwapParticipant(req.params.id, req.user.id);
  if (!swap) return res.status(403).json({ error: 'Forbidden.' });
  const score = Math.max(1, Math.min(5, Number(req.body?.score) || 5));
  const isRequester = swap.requester_id === req.user.id;
  const partnerId = isRequester ? swap.receiver_id : swap.requester_id;
  const partner = db.prepare('SELECT rating_avg, rating_count FROM users WHERE id = ?').get(partnerId);
  const newCount = Number(partner.rating_count || 0) + 1;
  const newAvg = ((Number(partner.rating_avg || 5) * Number(partner.rating_count || 0)) + score) / newCount;
  const tx = db.transaction(() => {
    db.prepare('UPDATE users SET rating_avg = ?, rating_count = ? WHERE id = ?').run(Number(newAvg.toFixed(2)), newCount, partnerId);
    if (isRequester) db.prepare('UPDATE swap_requests SET requester_rated = 1 WHERE id = ?').run(swap.id);
    else db.prepare('UPDATE swap_requests SET receiver_rated = 1 WHERE id = ?').run(swap.id);
  });
  tx();
  res.json({ ok: true, rating_avg: Number(newAvg.toFixed(2)) });
});

app.get('/api/swaps/:id/notes', authMiddleware, (req, res) => {
  const swap = isSwapParticipant(req.params.id, req.user.id);
  if (!swap) return res.status(403).json({ error: 'Access denied.' });
  const notes = db.prepare(`
    SELECT sn.*, u.name AS sender_name FROM session_notes sn JOIN users u ON u.id = sn.sender_id WHERE sn.swap_id = ? ORDER BY sn.id ASC
  `).all(swap.id);
  res.json({ notes });
});

app.post('/api/swaps/:id/notes', authMiddleware, upload.single('file'), (req, res) => {
  const swap = isSwapParticipant(req.params.id, req.user.id);
  if (!swap) return res.status(403).json({ error: 'Access denied.' });
  const noteText = String(req.body?.note_text || '').trim();
  const fileName = req.file ? req.file.originalname : '';
  const filePath = req.file ? `/uploads/${req.file.filename}` : '';
  if (!noteText && !fileName) return res.status(400).json({ error: 'Write a note or attach a file.' });
  const info = db.prepare(`
    INSERT INTO session_notes (swap_id, sender_id, note_text, file_name, file_path) VALUES (?, ?, ?, ?, ?)
  `).run(swap.id, req.user.id, noteText, fileName, filePath);
  const note = db.prepare(`
    SELECT sn.*, u.name AS sender_name FROM session_notes sn JOIN users u ON u.id = sn.sender_id WHERE sn.id = ?
  `).get(info.lastInsertRowid);
  io.to(`room-${swap.id}`).emit('room:note', note);
  res.status(201).json({ note });
});

// Authenticated Socket.io signaling
io.use((socket, next) => {
  const cookieHeader = socket.handshake.headers.cookie || '';
  const match = cookieHeader.match(/(?:^|;\s*)ss_token=([^;]+)/);
  const token = match ? decodeURIComponent(match[1]) : socket.handshake.auth?.token;
  const user = verifyToken(token);
  if (!user) return next(new Error('Unauthorized'));
  socket.user = user;
  next();
});

io.on('connection', (socket) => {
  socket.on('room:join', ({ swapId }) => {
    const swap = isSwapParticipant(swapId, socket.user.id);
    if (!swap || swap.status !== 'accepted') return;
    const room = `room-${swap.id}`;
    socket.join(room);
    socket.to(room).emit('room:peer-joined', { userName: socket.user.name, socketId: socket.id });
  });

  socket.on('room:signal', ({ swapId, payload }) => {
    const swap = isSwapParticipant(swapId, socket.user.id);
    if (!swap || swap.status !== 'accepted') return;
    socket.to(`room-${swap.id}`).emit('room:signal', { from: socket.id, payload });
  });

  socket.on('room:timer', ({ swapId, action, remainingSeconds }) => {
    const swap = isSwapParticipant(swapId, socket.user.id);
    if (!swap || swap.status !== 'accepted') return;
    socket.to(`room-${swap.id}`).emit('room:timer', { action, remainingSeconds });
  });

  socket.on('room:hangup', ({ swapId }) => {
    const swap = isSwapParticipant(swapId, socket.user.id);
    if (!swap) return;
    socket.to(`room-${swap.id}`).emit('room:hangup');
  });
});

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

server.listen(PORT, () => console.log(`SkillSwap running on http://localhost:${PORT}`));
