// Passwords, sessions, login throttling and role rules.
// Everything lives in the database so it also works on serverless hosts (Netlify Functions).
const crypto = require('crypto');
const { open } = require('./store');

const SESSION_DAYS = Number(process.env.SESSION_DAYS || 7);
const COOKIE = 'md_sess';
const ROLES = ['admin', 'manager', 'employee'];

// ---------- passwords (scrypt, per-user salt) ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(hashHex, 'hex');
  const got = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), want.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(want, got);
}
// A constant hash so unknown usernames take the same time as wrong passwords.
const DUMMY = hashPassword(crypto.randomBytes(8).toString('hex'));

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 6) return 'Password குறைந்தது 6 எழுத்துகள் இருக்க வேண்டும்';
  if (pw.length > 128) return 'Password மிக நீளம்';
  return null;
}
function validateUsername(u) {
  if (typeof u !== 'string' || !/^[a-zA-Z0-9._-]{3,32}$/.test(u)) return 'Username: 3–32 எழுத்துகள் (a-z, 0-9, . _ -) மட்டும்';
  return null;
}

// ---------- sessions ----------
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

async function createSession(res, req, userId) {
  const d = await open();
  const token = crypto.randomBytes(32).toString('hex');
  const exp = Date.now() + SESSION_DAYS * 86400000;
  await d.run('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)', [sha(token), userId, exp]);
  if (Math.random() < 0.05) await d.run('DELETE FROM sessions WHERE expires_at < ?', [Date.now()]); // occasional cleanup
  res.setHeader('Set-Cookie', cookieStr(req, token, SESSION_DAYS * 86400));
}
function cookieStr(req, value, maxAge) {
  const secure = process.env.COOKIE_SECURE === '1' || req.secure || req.headers['x-forwarded-proto'] === 'https';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}
function readToken(req) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
  return m ? m[1] : null;
}
async function sessionUser(req) {
  const t = readToken(req);
  if (!t) return null;
  const d = await open();
  const row = await d.get(
    `SELECT u.id, u.username, u.name, u.role, u.active, s.expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`, [sha(t)]);
  if (!row || row.expires_at < Date.now() || !row.active) return null;
  return { id: row.id, username: row.username, name: row.name, role: row.role };
}
async function destroySession(req, res) {
  const t = readToken(req);
  if (t) await (await open()).run('DELETE FROM sessions WHERE token_hash = ?', [sha(t)]);
  res.setHeader('Set-Cookie', cookieStr(req, '', 0));
}
const delUserSessions = async (d, userId) => d.run('DELETE FROM sessions WHERE user_id = ?', [userId]);

// ---------- login throttling (stored in DB) ----------
const WINDOW = 15 * 60000;
function throttleKey(req, username) { return `${req.ip}|${String(username).toLowerCase()}`; }
async function isLocked(key, limit = 8) {
  const d = await open();
  const f = await d.get('SELECT count, first_at FROM fails WHERE key = ?', [key]);
  if (!f) return 0;
  if (Date.now() - f.first_at > WINDOW) { await d.run('DELETE FROM fails WHERE key = ?', [key]); return 0; }
  return f.count >= limit ? Math.ceil((f.first_at + WINDOW - Date.now()) / 60000) : 0;
}
async function noteFail(key) {
  const d = await open();
  const t = Date.now();
  await d.run(
    `INSERT INTO fails(key, count, first_at) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN fails.first_at < ? THEN 1 ELSE fails.count + 1 END,
       first_at = CASE WHEN fails.first_at < ? THEN excluded.first_at ELSE fails.first_at END`,
    [key, t, t - WINDOW, t - WINDOW]);
}
const clearFails = async (key) => (await open()).run('DELETE FROM fails WHERE key = ?', [key]);

// ---------- middleware ----------
async function requireAuth(req, res, next) {
  try {
    const u = await sessionUser(req);
    if (!u) return res.status(401).json({ error: 'Login தேவை' });
    req.user = u;
    next();
  } catch (e) { next(e); }
}
const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'இந்த செயலுக்கு அனுமதி இல்லை' });

// Who may create / manage which role.
function canManage(actorRole, targetRole) {
  if (actorRole === 'admin') return targetRole === 'manager' || targetRole === 'employee';
  if (actorRole === 'manager') return targetRole === 'employee';
  return false;
}

module.exports = {
  ROLES, hashPassword, verifyPassword, DUMMY, validatePassword, validateUsername,
  createSession, sessionUser, destroySession, delUserSessions,
  throttleKey, isLocked, noteFail, clearFails, requireAuth, requireRole, canManage,
};
