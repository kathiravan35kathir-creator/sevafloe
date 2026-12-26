// Passwords, sessions, login throttling and role rules.
const crypto = require('crypto');
const { db } = require('./db');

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
const insSession = db.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)');
const getSession = db.prepare(`SELECT u.id, u.username, u.name, u.role, u.active, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`);
const delSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
const delUserSessions = db.prepare('DELETE FROM sessions WHERE user_id = ?');
const purge = db.prepare('DELETE FROM sessions WHERE expires_at < ?');

function createSession(res, req, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const exp = Date.now() + SESSION_DAYS * 86400000;
  insSession.run(sha(token), userId, exp);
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
function sessionUser(req) {
  const t = readToken(req);
  if (!t) return null;
  const row = getSession.get(sha(t));
  if (!row || row.expires_at < Date.now() || !row.active) return null;
  return { id: row.id, username: row.username, name: row.name, role: row.role };
}
function destroySession(req, res) {
  const t = readToken(req);
  if (t) delSession.run(sha(t));
  res.setHeader('Set-Cookie', cookieStr(req, '', 0));
}
setInterval(() => purge.run(Date.now()), 3600000).unref();

// ---------- login throttling: 8 failures per username+IP in 15 minutes ----------
const fails = new Map();
const WINDOW = 15 * 60000;
function throttleKey(req, username) { return `${req.ip}|${String(username).toLowerCase()}`; }
function isLocked(key, limit = 8) {
  const f = fails.get(key);
  if (!f) return 0;
  if (Date.now() - f.first > WINDOW) { fails.delete(key); return 0; }
  return f.count >= limit ? Math.ceil((f.first + WINDOW - Date.now()) / 60000) : 0;
}
function noteFail(key) {
  const f = fails.get(key);
  if (!f || Date.now() - f.first > WINDOW) fails.set(key, { count: 1, first: Date.now() });
  else f.count++;
}
const clearFails = (key) => fails.delete(key);

// ---------- middleware ----------
function requireAuth(req, res, next) {
  const u = sessionUser(req);
  if (!u) return res.status(401).json({ error: 'Login தேவை' });
  req.user = u;
  next();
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
