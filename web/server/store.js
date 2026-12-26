// One async database API on top of two engines:
//   * Postgres  — when DATABASE_URL / NETLIFY_DATABASE_URL is set (Netlify DB, Neon, any hosted Postgres)
//   * SQLite    — otherwise (local PC / LAN), file in DATA_DIR
// SQL is written once with `?` placeholders; for Postgres they are rewritten to $1, $2, ...
const path = require('path');
const fs = require('fs');

const PG_URL = process.env.NETLIFY_DATABASE_URL || process.env.DATABASE_URL || '';
const DIALECT = PG_URL ? 'pg' : 'sqlite';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

const SCHEMA = (pg) => `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','manager','employee')),
  pass_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  last_login TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower ON users (lower(username));
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at ${pg ? 'BIGINT' : 'INTEGER'} NOT NULL
);
CREATE TABLE IF NOT EXISTS records (
  coll TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT,
  version ${pg ? 'BIGINT' : 'INTEGER'} NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT,
  PRIMARY KEY (coll, id)
);
CREATE INDEX IF NOT EXISTS records_version ON records(version);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS fails (key TEXT PRIMARY KEY, count INTEGER NOT NULL, first_at ${pg ? 'BIGINT' : 'INTEGER'} NOT NULL);
`;

// Old SQLite files used "username COLLATE NOCASE UNIQUE"; the new lower() index is added on top, which is fine.
const toPg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
// Postgres returns BIGINT / COUNT as strings; normalise the numeric columns we use.
const NUMERIC = new Set(['n', 'expires_at', 'version', 'deleted', 'active', 'count', 'first_at']);
const fixRow = (r) => { for (const k in r) if (NUMERIC.has(k) && r[k] != null) r[k] = Number(r[k]); return r; };

let ready;
const SERVERLESS = !!(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY);
class DbError extends Error { constructor(code, cause) { super(code); this.code = code; this.cause = cause; } }
function open() {
  if (ready) return ready;
  if (DIALECT === 'sqlite' && SERVERLESS) {
    // Netlify has no disk for SQLite: the Netlify DB extension must provide NETLIFY_DATABASE_URL.
    return Promise.reject(new DbError('DB_NOT_CONFIGURED'));
  }
  ready = DIALECT === 'pg'
    ? openPg().catch((e) => { throw new DbError('DB_CONNECT_FAILED:' + (e.code || e.name || 'error'), e); })
    : openSqlite();
  ready.catch(() => { ready = null; }); // allow a retry on the next request
  return ready;
}

async function openPg() {
  const { Pool } = require('pg');
  const url = PG_URL.replace(/([?&])sslmode=require/, '$1sslmode=verify-full');
  const pool = new Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX || 3), idleTimeoutMillis: 10000 });
  const wrap = (c) => ({
    async all(sql, p = []) { return (await c.query(toPg(sql), p)).rows.map(fixRow); },
    async get(sql, p = []) { return (await this.all(sql, p))[0]; },
    async run(sql, p = []) { const r = await c.query(toPg(sql), p); return { changes: r.rowCount }; },
  });
  await pool.query(SCHEMA(true));
  const api = wrap(pool);
  api.dialect = 'pg';
  api.tx = async (fn) => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(wrap(c));
      await c.query('COMMIT');
      return out;
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  };
  return api;
}

async function openSqlite() {
  const mod = 'better-sqlite3'; // required by name at runtime so serverless bundlers skip it
  const Database = require(mod);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new Database(path.join(DATA_DIR, 'maiyam.db'));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA(false));
  const cache = new Map();
  const st = (sql) => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
  const api = {
    dialect: 'sqlite',
    raw: db,
    async all(sql, p = []) { return st(sql).all(...p); },
    async get(sql, p = []) { return st(sql).get(...p); },
    async run(sql, p = []) { return { changes: st(sql).run(...p).changes }; },
  };
  // SQLite is single-writer and every call above is synchronous underneath, so a BEGIN IMMEDIATE
  // block with no awaits on other I/O inside behaves as one atomic transaction.
  let chain = Promise.resolve();
  api.tx = (fn) => {
    const p = chain.then(async () => {
      db.exec('BEGIN IMMEDIATE');
      try { const out = await fn(api); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    });
    chain = p.catch(() => {});
    return p;
  };
  return api;
}

module.exports = { open, DIALECT, DATA_DIR };
