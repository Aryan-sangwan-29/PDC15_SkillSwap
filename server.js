require('dotenv').config();
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { put } = require('@vercel/blob');
const { pool, initDb } = require('./db');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

app.use(async (_req, _res, next) => {
  try {
    await initDb();
    next();
  } catch (err) {
    next(err);
  }
});

function parseSkills(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr.map((s) => String(s).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

async function getUserCards(userId) {
  const { rows } = await pool.query(
    `SELECT id, mode, skill_name, level, free_hours, availability, created_at
     FROM skill_cards WHERE user_id = $1 ORDER BY id DESC`,
    [userId]
  );
  return rows;
}

async function sanitizeUser(row, includePrivate = false) {
  if (!row) return null;
  const cards = await getUserCards(row.id);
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

async function verifyToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [payload.userId]);
    return rows[0] || null;
  } catch {
    return null;
  }
}

async function authMiddleware(req, res, next) {
  const token = req.cookies?.ss_token || req.headers.authorization?.replace('Bearer ', '');
  const user = await verifyToken(token);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  req.user = user;
  next();
}

async function isSwapParticipant(swapId, userId) {
  const { rows } = await pool.query('SELECT * FROM swap_requests WHERE id = $1', [Number(swapId)]);
  const swap = rows[0];
  if (!swap) return null;
  if (swap.requester_id !== userId && swap.receiver_id !== userId) return null;
  return swap;
}

async function hasAcceptedSwap(userA, userB) {
  const { rows } = await pool.query(
    `SELECT id FROM swap_requests
     WHERE status IN ('accepted', 'completed')
       AND ((requester_id = $1 AND receiver_id = $2) OR (requester_id = $2 AND receiver_id = $1))
     LIMIT 1`,
    [userA, userB]
  );
  return rows.length > 0;
}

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

app.post('/api/auth/signup', async (req, res) => {
  const { name, email, password, phone } = req.body || {};
  if (!name || !email || !password || !phone) {
    return res.status(400).json({ error: 'Name, email, password, and phone are required.' });
  }
  const cleanEmail = String(email).trim().toLowerCase();
  const existing = await pool.query('SELECT id FROM users WHERE email = $1', [cleanEmail]);
  if (existing.rows.length) {
    return res.status(409).json({ error: 'Email already registered.' });
  }
  const hash = bcrypt.hashSync(String(password), 10);
  const { rows } = await pool.query(
    `INSERT INTO users (name, email, password_hash, phone)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [String(name).trim(), cleanEmail, hash, String(phone).trim()]
  );
  const user = rows[0];
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('ss_token', signToken(user.id), {
    httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 7 * 86400e3
  });
  res.status(201).json({ user: await sanitizeUser(user, true) });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password required.' });
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [String(email).trim().toLowerCase()]);
  const user = rows[0];
  if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials.' });
  }
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('ss_token', signToken(user.id), {
    httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 7 * 86400e3
  });
  res.json({ user: await sanitizeUser(user, true) });
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie('ss_token');
  res.json({ ok: true });
});

app.get('/api/me', authMiddleware, async (req, res) => {
  res.json({ user: await sanitizeUser(req.user, true) });
});

app.put('/api/profile', authMiddleware, async (req, res) => {
  const { name, phone, bio, availability, free_hours } = req.body || {};
  const { rows } = await pool.query(
    `UPDATE users
     SET name = $1, phone = $2, bio = $3, availability = $4, free_hours = $5
     WHERE id = $6 RETURNING *`,
    [
      String(name || req.user.name).trim(),
      String(phone || req.user.phone).trim(),
      String(bio ?? req.user.bio).trim(),
      String(availability || req.user.availability).trim(),
      Math.max(1, Math.min(40, Number(free_hours) || req.user.free_hours || 2)),
      req.user.id
    ]
  );
  res.json({ user: await sanitizeUser(rows[0], true) });
});

app.get('/api/cards', authMiddleware, async (req, res) => {
  res.json({ cards: await getUserCards(req.user.id) });
});

app.post('/api/cards', authMiddleware, async (req, res) => {
  const mode = String(req.body?.mode || '').toLowerCase();
  const skillName = String(req.body?.skill_name || '').trim();
  const level = String(req.body?.level || 'Intermediate').trim();
  const freeHours = Math.max(1, Math.min(40, Number(req.body?.free_hours) || 2));
  const availability = String(req.body?.availability || 'Flexible').trim();
  if (!['teach', 'learn'].includes(mode) || !skillName) {
    return res.status(400).json({ error: 'Mode and skill name are required.' });
  }
  const { rows } = await pool.query(
    `INSERT INTO skill_cards (user_id, mode, skill_name, level, free_hours, availability)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [req.user.id, mode, skillName, level, freeHours, availability]
  );
  res.status(201).json({ card: rows[0] });
});

app.delete('/api/cards/:id', authMiddleware, async (req, res) => {
  const { rowCount } = await pool.query(
    'DELETE FROM skill_cards WHERE id = $1 AND user_id = $2',
    [Number(req.params.id), req.user.id]
  );
  if (!rowCount) return res.status(404).json({ error: 'Card not found.' });
  res.json({ ok: true });
});

app.get('/api/explore', authMiddleware, async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const me = await sanitizeUser(req.user, false);
  const meTeach = new Set(me.teach_skills.map((s) => s.toLowerCase()));
  const meLearn = new Set(me.learn_skills.map((s) => s.toLowerCase()));

  const { rows } = await pool.query(
    'SELECT * FROM users WHERE id != $1 ORDER BY rating_avg DESC, id DESC',
    [req.user.id]
  );

  const profiles = [];
  for (const row of rows) {
    const u = await sanitizeUser(row, false);
    const teachesWhatINeed = u.teach_skills.map((s) => s.toLowerCase()).filter((s) => meLearn.has(s));
    const needsWhatITeach = u.learn_skills.map((s) => s.toLowerCase()).filter((s) => meTeach.has(s));
    const isMutual = teachesWhatINeed.length > 0 && needsWhatITeach.length > 0;
    u.mutual_match = isMutual;
    u.match_score = teachesWhatINeed.length * 3 + needsWhatITeach.length * 3 + (isMutual ? 5 : 0);
    u.unlocked_phone = (await hasAcceptedSwap(req.user.id, u.id)) ? row.phone : null;
    if (!q || `${u.name} ${u.bio} ${u.teach_skills.join(' ')} ${u.learn_skills.join(' ')}`.toLowerCase().includes(q)) {
      profiles.push(u);
    }
  }
  profiles.sort((a, b) => b.match_score - a.match_score || b.id - a.id);
  res.json({ profiles });
});

app.get('/api/swaps', authMiddleware, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT sr.*, rq.name AS requester_name, rq.phone AS requester_phone,
            rv.name AS receiver_name, rv.phone AS receiver_phone
     FROM swap_requests sr
     JOIN users rq ON rq.id = sr.requester_id
     JOIN users rv ON rv.id = sr.receiver_id
     WHERE sr.requester_id = $1 OR sr.receiver_id = $1
     ORDER BY sr.updated_at DESC, sr.id DESC`,
    [req.user.id]
  );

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

app.post('/api/swaps', authMiddleware, async (req, res) => {
  const receiverId = Number(req.body?.receiver_id);
  if (!receiverId || receiverId === req.user.id) return res.status(400).json({ error: 'Valid partner required.' });
  const partner = await pool.query('SELECT id FROM users WHERE id = $1', [receiverId]);
  if (!partner.rows.length) return res.status(404).json({ error: 'Partner not found.' });
  const mins = Math.max(15, Math.min(240, Number(req.body?.agreed_minutes) || 60));
  const { rows } = await pool.query(
    `INSERT INTO swap_requests
       (requester_id, receiver_id, teach_skill, learn_skill, agreed_minutes, message, timer_remaining_seconds)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      req.user.id,
      receiverId,
      String(req.body?.teach_skill || 'Skill').trim(),
      String(req.body?.learn_skill || 'Skill').trim(),
      mins,
      String(req.body?.message || '').trim(),
      mins * 60
    ]
  );
  res.status(201).json({ id: rows[0].id, status: 'pending' });
});

app.post('/api/swaps/:id/respond', authMiddleware, async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM swap_requests WHERE id = $1', [Number(req.params.id)]);
  const swap = rows[0];
  if (!swap) return res.status(404).json({ error: 'Swap not found.' });
  if (swap.receiver_id !== req.user.id) return res.status(403).json({ error: 'Only receiver can respond.' });
  const nextStatus = req.body?.action === 'accept' ? 'accepted' : req.body?.action === 'decline' ? 'declined' : null;
  if (!nextStatus) return res.status(400).json({ error: 'Invalid action.' });
  await pool.query('UPDATE swap_requests SET status = $1, updated_at = NOW() WHERE id = $2', [nextStatus, swap.id]);
  res.json({ id: swap.id, status: nextStatus });
});

app.post('/api/swaps/:id/complete', authMiddleware, async (req, res) => {
  const swap = await isSwapParticipant(req.params.id, req.user.id);
  if (!swap) return res.status(403).json({ error: 'Forbidden.' });
  const mins = Math.max(1, Number(req.body?.minutes_completed) || swap.agreed_minutes || 60);
  const hours = Number((mins / 60).toFixed(2));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("UPDATE swap_requests SET status = 'completed', updated_at = NOW() WHERE id = $1", [swap.id]);
    await client.query(
      'INSERT INTO session_logs (swap_id, minutes_completed, hours_credited) VALUES ($1, $2, $3)',
      [swap.id, mins, hours]
    );
    await client.query(
      'UPDATE users SET exchange_hours = ROUND((exchange_hours + $1)::numeric, 2)::double precision WHERE id = ANY($2::int[])',
      [hours, [swap.requester_id, swap.receiver_id]]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  res.json({ ok: true, minutes_completed: mins, hours_credited: hours });
});

app.post('/api/swaps/:id/rate', authMiddleware, async (req, res) => {
  const swap = await isSwapParticipant(req.params.id, req.user.id);
  if (!swap) return res.status(403).json({ error: 'Forbidden.' });
  const score = Math.max(1, Math.min(5, Number(req.body?.score) || 5));
  const isRequester = swap.requester_id === req.user.id;
  const partnerId = isRequester ? swap.receiver_id : swap.requester_id;
  const { rows } = await pool.query('SELECT rating_avg, rating_count FROM users WHERE id = $1', [partnerId]);
  const partner = rows[0];
  const newCount = Number(partner.rating_count || 0) + 1;
  const newAvg = ((Number(partner.rating_avg || 5) * Number(partner.rating_count || 0)) + score) / newCount;
  const rounded = Number(newAvg.toFixed(2));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('UPDATE users SET rating_avg = $1, rating_count = $2 WHERE id = $3', [rounded, newCount, partnerId]);
    if (isRequester) {
      await client.query('UPDATE swap_requests SET requester_rated = 1 WHERE id = $1', [swap.id]);
    } else {
      await client.query('UPDATE swap_requests SET receiver_rated = 1 WHERE id = $1', [swap.id]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  res.json({ ok: true, rating_avg: rounded });
});

app.get('/api/swaps/:id/notes', authMiddleware, async (req, res) => {
  const swap = await isSwapParticipant(req.params.id, req.user.id);
  if (!swap) return res.status(403).json({ error: 'Access denied.' });
  const { rows } = await pool.query(
    `SELECT sn.*, u.name AS sender_name
     FROM session_notes sn JOIN users u ON u.id = sn.sender_id
     WHERE sn.swap_id = $1 ORDER BY sn.id ASC`,
    [swap.id]
  );
  res.json({ notes: rows });
});

app.post('/api/swaps/:id/notes', authMiddleware, upload.single('file'), async (req, res) => {
  const swap = await isSwapParticipant(req.params.id, req.user.id);
  if (!swap) return res.status(403).json({ error: 'Access denied.' });
  const noteText = String(req.body?.note_text || '').trim();
  const fileName = req.file ? req.file.originalname : '';
  let filePath = '';

  if (req.file) {
    const safe = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const blob = await put(`skillswap/${swap.id}/${Date.now()}-${safe}`, req.file.buffer, {
      access: 'public',
      contentType: req.file.mimetype || 'application/octet-stream'
    });
    filePath = blob.url;
  }

  if (!noteText && !fileName) return res.status(400).json({ error: 'Write a note or attach a file.' });
  const { rows } = await pool.query(
    `INSERT INTO session_notes (swap_id, sender_id, note_text, file_name, file_path)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [swap.id, req.user.id, noteText, fileName, filePath]
  );
  const noteRes = await pool.query(
    `SELECT sn.*, u.name AS sender_name
     FROM session_notes sn JOIN users u ON u.id = sn.sender_id WHERE sn.id = $1`,
    [rows[0].id]
  );
  res.status(201).json({ note: noteRes.rows[0] });
});

app.get('/api/swaps/:id/timer', authMiddleware, async (req, res) => {
  const swap = await isSwapParticipant(req.params.id, req.user.id);
  if (!swap) return res.status(403).json({ error: 'Access denied.' });
  res.json({
    action: swap.timer_action || 'reset',
    remainingSeconds: Number(swap.timer_remaining_seconds ?? swap.agreed_minutes * 60),
    updatedAt: swap.timer_updated_at
  });
});

app.post('/api/swaps/:id/timer', authMiddleware, async (req, res) => {
  const swap = await isSwapParticipant(req.params.id, req.user.id);
  if (!swap) return res.status(403).json({ error: 'Access denied.' });
  const action = ['start', 'pause', 'reset'].includes(req.body?.action) ? req.body.action : 'reset';
  const remaining = Math.max(0, Math.min(14400, Number(req.body?.remainingSeconds) || swap.agreed_minutes * 60));
  const { rows } = await pool.query(
    `UPDATE swap_requests
     SET timer_action = $1, timer_remaining_seconds = $2, timer_updated_at = NOW()
     WHERE id = $3 RETURNING timer_action, timer_remaining_seconds, timer_updated_at`,
    [action, remaining, swap.id]
  );
  res.json(rows[0]);
});

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

if (!process.env.VERCEL) {
  initDb()
    .then(() => app.listen(PORT, () => console.log(`SkillSwap running on http://localhost:${PORT}`)))
    .catch((err) => {
      console.error('DB init failed:', err);
      process.exit(1);
    });
}

module.exports = app;
