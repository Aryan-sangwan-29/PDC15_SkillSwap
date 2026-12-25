const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required for Postgres');
}

const pool = new Pool({
  connectionString,
  ssl: connectionString.includes('localhost') ? false : { rejectUnauthorized: false }
});

let initialized = false;

async function initDb() {
  if (initialized) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      phone TEXT NOT NULL,
      bio TEXT DEFAULT '',
      availability TEXT DEFAULT 'Flexible',
      free_hours INTEGER DEFAULT 2,
      teach_skills TEXT DEFAULT '[]',
      learn_skills TEXT DEFAULT '[]',
      exchange_hours DOUBLE PRECISION DEFAULT 0,
      rating_avg DOUBLE PRECISION DEFAULT 5.0,
      rating_count INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS skill_cards (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK(mode IN ('teach', 'learn')),
      skill_name TEXT NOT NULL,
      level TEXT DEFAULT 'Intermediate',
      free_hours INTEGER DEFAULT 2,
      availability TEXT DEFAULT 'Flexible',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS swap_requests (
      id SERIAL PRIMARY KEY,
      requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      receiver_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      teach_skill TEXT NOT NULL,
      learn_skill TEXT NOT NULL,
      agreed_minutes INTEGER DEFAULT 60,
      message TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      requester_rated INTEGER DEFAULT 0,
      receiver_rated INTEGER DEFAULT 0,
      timer_action TEXT DEFAULT 'reset',
      timer_remaining_seconds INTEGER DEFAULT 3600,
      timer_updated_at TIMESTAMPTZ DEFAULT NOW(),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS session_notes (
      id SERIAL PRIMARY KEY,
      swap_id INTEGER NOT NULL REFERENCES swap_requests(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      note_text TEXT DEFAULT '',
      file_name TEXT DEFAULT '',
      file_path TEXT DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS session_logs (
      id SERIAL PRIMARY KEY,
      swap_id INTEGER NOT NULL REFERENCES swap_requests(id) ON DELETE CASCADE,
      minutes_completed INTEGER NOT NULL,
      hours_credited DOUBLE PRECISION NOT NULL,
      completed_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  initialized = true;
}

module.exports = { pool, initDb };
