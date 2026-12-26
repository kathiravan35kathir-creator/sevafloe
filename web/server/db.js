// Counters (meta table) and encryption for saved portal passwords.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { open, DIALECT, DATA_DIR } = require('./store');

async function meta(d, key, def = null) {
  const r = await d.get('SELECT value FROM meta WHERE key = ?', [key]);
  return r ? r.value : def;
}
const setMeta = (d, key, value) =>
  d.run('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, String(value)]);

// Atomic +1 on a counter (row lock in Postgres, single writer in SQLite).
async function incr(d, key) {
  const r = await d.get(
    `INSERT INTO meta(key, value) VALUES(?, '1')
     ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(meta.value AS INTEGER) + 1 AS TEXT)
     RETURNING value`, [key]);
  return Number(r.value);
}
// Raise a counter to at least `n`.
const raiseTo = (d, key, n) =>
  d.run(`INSERT INTO meta(key, value) VALUES(?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value
         WHERE CAST(meta.value AS INTEGER) < CAST(excluded.value AS INTEGER)`, [key, String(n)]);

// Monotonic change counter used by clients to pull "changes since".
const nextVersion = (d) => incr(d, 'version');
const currentVersion = async (d) => Number(await meta(d, 'version', '0'));

// ---------- encryption key: SECRET_KEY env var, or data/secret.key on a local install ----------
let KEY;
function secretKey() {
  if (KEY) return KEY;
  if (process.env.SECRET_KEY) return (KEY = crypto.createHash('sha256').update(process.env.SECRET_KEY).digest());
  if (DIALECT === 'pg' && !process.env.ALLOW_KEY_FILE) {
    throw new Error('SECRET_KEY environment variable is not set');
  }
  const file = path.join(DATA_DIR, 'secret.key');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return (KEY = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex'));
}
function encrypt(text) {
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return 'gcm:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}
function decrypt(blob) {
  if (!blob) return '';
  if (!blob.startsWith('gcm:')) return null;
  const key = secretKey();
  try {
    const b = Buffer.from(blob.slice(4), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch (_) { return null; }
}

module.exports = { open, DIALECT, DATA_DIR, meta, setMeta, incr, raiseTo, nextVersion, currentVersion, encrypt, decrypt };
