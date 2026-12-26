// Maiyam Desk — web server
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const { db, meta, setMeta, nextVersion, currentVersion, encrypt, decrypt, DATA_DIR } = require('./db');
const A = require('./auth');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC = path.join(__dirname, '..', 'public');

const COLLS = ['customers', 'applications', 'enquiries', 'links', 'ledger', 'reminders'];
const DOCS = ['settings', 'dismissed'];
const now = () => new Date().toISOString();
const uid = () => Date.now().toString(36) + crypto.randomBytes(4).toString('hex');

const app = express();
app.set('trust proxy', process.env.TRUST_PROXY === '1');
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(express.json({ limit: '25mb' }));
// CSRF guard: every state-changing API call must carry our custom header (cross-site forms cannot set it).
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'maiyam') return res.status(403).json({ error: 'Bad request' });
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// ---------- prepared statements ----------
const q = {
  userCount: db.prepare('SELECT COUNT(*) n FROM users'),
  userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  insUser: db.prepare('INSERT INTO users(id, username, name, role, pass_hash, active, created_by, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'),
  touchLogin: db.prepare('UPDATE users SET last_login = ? WHERE id = ?'),
  listUsers: db.prepare(`SELECT u.id, u.username, u.name, u.role, u.active, u.created_at, u.last_login, c.name AS created_by_name
                         FROM users u LEFT JOIN users c ON c.id = u.created_by ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, u.name`),
  activeAdmins: db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND active = 1"),
  staffNames: db.prepare('SELECT name FROM users WHERE active = 1 ORDER BY name'),
  getRec: db.prepare('SELECT data, deleted FROM records WHERE coll = ? AND id = ?'),
  upsertRec: db.prepare(`INSERT INTO records(coll, id, data, version, deleted, updated_by, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)
                         ON CONFLICT(coll, id) DO UPDATE SET data = excluded.data, version = excluded.version, deleted = 0, updated_by = excluded.updated_by, updated_at = excluded.updated_at`),
  delRec: db.prepare('UPDATE records SET data = NULL, deleted = 1, version = ?, updated_by = ?, updated_at = ? WHERE coll = ? AND id = ?'),
  allLive: db.prepare('SELECT coll, id, data FROM records WHERE deleted = 0'),
  since: db.prepare('SELECT coll, id, data, deleted FROM records WHERE version > ? ORDER BY version'),
  wipe: db.prepare('UPDATE records SET data = NULL, deleted = 1, version = ? WHERE deleted = 0'),
};
const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role });

// ---------- role-based filtering of what a user may read ----------
function visible(user, coll, data) {
  if (user.role === 'employee') {
    if (coll === 'ledger') return null;
    if (coll === 'links' && data) return { ...data, password: data.password ? '(hidden)' : '' };
  }
  return data;
}

// ================= auth routes =================
// On a public server set SETUP_CODE so only the owner can create the first Admin.
const SETUP_CODE = process.env.SETUP_CODE || '';
const sha = (v) => require('crypto').createHash('sha256').update(String(v || '')).digest();
const setupCodeOk = (v) => !SETUP_CODE || require('crypto').timingSafeEqual(sha(v), sha(SETUP_CODE));
app.get('/api/setup-status', (_req, res) => {
  const needsSetup = q.userCount.get().n === 0;
  res.json({ needsSetup, needsCode: needsSetup && !!SETUP_CODE });
});

app.post('/api/setup', (req, res) => {
  if (A.isLocked('setup', 10)) return res.status(429).json({ error: 'பல தவறான முயற்சிகள். 15 நிமிடம் கழித்து முயற்சிக்கவும்.' });
  const create = db.transaction(() => {
    if (q.userCount.get().n > 0) return { status: 409, body: { error: 'Admin ஏற்கனவே உருவாக்கப்பட்டுள்ளது' } };
    const { name, username, password, setupCode } = req.body || {};
    if (!setupCodeOk(setupCode)) return { status: 403, body: { error: 'Setup code தவறு' } };
    const err = A.validateUsername(username) || A.validatePassword(password) || (!String(name || '').trim() && 'பெயர் தேவை');
    if (err) return { status: 400, body: { error: err } };
    const id = uid();
    q.insUser.run(id, username.trim(), String(name).trim(), 'admin', A.hashPassword(password), null, now());
    return { status: 200, id };
  });
  const r = create();
  if (r.status === 403) A.noteFail('setup');
  if (r.status !== 200) return res.status(r.status).json(r.body);
  A.createSession(res, req, r.id);
  res.json({ user: publicUser(q.userById.get(r.id)) });
});

app.post('/api/login', (req, res) => {
  const { username, password, portal } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'Username, password தேவை' });
  const key = A.throttleKey(req, username);
  const ukey = 'user|' + username.trim().toLowerCase(); // across all IPs (IP can be spoofed behind proxies)
  const mins = A.isLocked(key) || A.isLocked(ukey, 40);
  if (mins) return res.status(429).json({ error: `பல தவறான முயற்சிகள். ${mins} நிமிடம் கழித்து முயற்சிக்கவும்.` });
  const u = q.userByName.get(username.trim());
  const ok = A.verifyPassword(password, u ? u.pass_hash : A.DUMMY) && u;
  if (!ok) { A.noteFail(key); A.noteFail(ukey); return res.status(401).json({ error: 'Username அல்லது password தவறு' }); }
  if (!u.active) return res.status(403).json({ error: 'இந்த கணக்கு முடக்கப்பட்டுள்ளது. Admin-ஐ தொடர்பு கொள்ளவும்.' });
  if (portal && A.ROLES.includes(portal) && portal !== u.role) {
    A.noteFail(key);
    return res.status(403).json({ error: `இது ${portal} portal. உங்கள் கணக்கு ${u.role} — ${u.role} portal-ல் login செய்யவும்.`, role: u.role });
  }
  A.clearFails(key); A.clearFails(ukey);
  q.touchLogin.run(now(), u.id);
  A.createSession(res, req, u.id);
  res.json({ user: publicUser(u) });
});

app.post('/api/logout', (req, res) => { A.destroySession(req, res); res.json({ ok: true }); });
app.get('/api/me', A.requireAuth, (req, res) => res.json({ user: req.user }));

app.post('/api/me/password', A.requireAuth, (req, res) => {
  const { current, next } = req.body || {};
  const u = q.userById.get(req.user.id);
  if (!A.verifyPassword(String(current || ''), u.pass_hash)) return res.status(400).json({ error: 'தற்போதைய password தவறு' });
  const err = A.validatePassword(next);
  if (err) return res.status(400).json({ error: err });
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(A.hashPassword(next), u.id);
  res.json({ ok: true });
});

// ================= user management =================
app.get('/api/staff', A.requireAuth, (_req, res) => res.json({ names: q.staffNames.all().map((r) => r.name) }));

app.get('/api/users', A.requireAuth, A.requireRole('admin', 'manager'), (req, res) => {
  const all = q.listUsers.all();
  const list = req.user.role === 'admin' ? all : all.filter((u) => u.role === 'employee' || u.id === req.user.id);
  res.json({ users: list });
});

app.post('/api/users', A.requireAuth, A.requireRole('admin', 'manager'), (req, res) => {
  const { name, username, password, role } = req.body || {};
  if (!A.canManage(req.user.role, role)) {
    return res.status(403).json({ error: role === 'manager' ? 'Manager-ஐ Admin மட்டுமே உருவாக்க முடியும்' : 'இந்த வகை user-ஐ உருவாக்க அனுமதி இல்லை' });
  }
  const err = A.validateUsername(username) || A.validatePassword(password) || (!String(name || '').trim() && 'பெயர் தேவை');
  if (err) return res.status(400).json({ error: err });
  if (q.userByName.get(username.trim())) return res.status(409).json({ error: 'இந்த username ஏற்கனவே உள்ளது' });
  const id = uid();
  q.insUser.run(id, username.trim(), String(name).trim(), role, A.hashPassword(password), req.user.id, now());
  res.json({ user: publicUser(q.userById.get(id)) });
});

app.patch('/api/users/:id', A.requireAuth, A.requireRole('admin', 'manager'), (req, res) => {
  const target = q.userById.get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User இல்லை' });
  if (!A.canManage(req.user.role, target.role)) return res.status(403).json({ error: 'இந்த user-ஐ மாற்ற அனுமதி இல்லை' });
  const { name, password, active } = req.body || {};
  if (name !== undefined) {
    if (!String(name).trim()) return res.status(400).json({ error: 'பெயர் தேவை' });
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(String(name).trim(), target.id);
  }
  if (password) {
    const err = A.validatePassword(password);
    if (err) return res.status(400).json({ error: err });
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(A.hashPassword(password), target.id);
    A.delUserSessions.run(target.id); // force re-login with the new password
  }
  if (active !== undefined) {
    db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, target.id);
    if (!active) A.delUserSessions.run(target.id);
  }
  res.json({ user: publicUser(q.userById.get(target.id)) });
});

// ================= data =================
app.get('/api/data', A.requireAuth, (req, res) => {
  const out = { version: currentVersion(), docs: {} };
  COLLS.forEach((c) => { out[c] = []; });
  for (const r of q.allLive.all()) {
    const data = visible(req.user, r.coll, JSON.parse(r.data));
    if (data == null) continue;
    if (r.coll === 'doc') out.docs[r.id] = data;
    else if (out[r.coll]) out[r.coll].push(data);
  }
  res.json(out);
});

app.get('/api/changes', A.requireAuth, (req, res) => {
  const since = Number(req.query.since) || 0;
  const rows = q.since.all(since).map((r) => ({ coll: r.coll, id: r.id, data: r.deleted ? null : visible(req.user, r.coll, JSON.parse(r.data)), deleted: !!r.deleted }))
    .filter((r) => r.deleted || r.data != null);
  res.json({ version: currentVersion(), records: rows });
});

class Forbidden extends Error {}
function bumpReceiptCounter(receiptNo) {
  const m = /(\d+)\s*$/.exec(receiptNo || '');
  if (m && Number(m[1]) > Number(meta('receipt', '0'))) setMeta.run('receipt', String(Number(m[1])));
}
// Stamp server-side identity on newly added history / note entries.
function stamp(user, coll, rec, old) {
  if (coll === 'applications' && Array.isArray(rec.history)) {
    const oldLen = old && Array.isArray(old.history) ? old.history.length : 0;
    rec.history.forEach((h, i) => { if (i >= oldLen && h) h.by = user.name; });
  }
  if (coll === 'customers' && Array.isArray(rec.notes)) {
    const oldIds = new Set(((old && old.notes) || []).map((n) => n.id));
    rec.notes.forEach((n) => { if (n && !oldIds.has(n.id)) n.by = user.name; });
  }
  return rec;
}

const applySync = db.transaction((user, body) => {
  const t = now();
  const role = user.role;
  for (const [coll, recs] of Object.entries(body.upserts || {})) {
    if (!COLLS.includes(coll) || !Array.isArray(recs)) throw new Forbidden(`Unknown collection ${coll}`);
    for (const rec of recs) {
      if (!rec || typeof rec.id !== 'string' || rec.id.length > 64) throw new Forbidden('Bad record');
      const row = q.getRec.get(coll, rec.id);
      const old = row && !row.deleted ? JSON.parse(row.data) : null;
      if (role === 'employee') {
        if (coll === 'links') throw new Forbidden('Employee-க்கு இணைப்புகளை மாற்ற அனுமதி இல்லை');
        if (coll === 'ledger' && old) throw new Forbidden('Employee-க்கு வரவு/செலவு மாற்ற அனுமதி இல்லை');
      }
      if (coll === 'links' && rec.password === '(hidden)') rec.password = old ? old.password : '';
      stamp(user, coll, rec, old);
      if (coll === 'applications') bumpReceiptCounter(rec.receiptNo);
      q.upsertRec.run(coll, rec.id, JSON.stringify(rec), nextVersion(), user.name, t);
    }
  }
  for (const [coll, ids] of Object.entries(body.deletes || {})) {
    if (!COLLS.includes(coll) || !Array.isArray(ids)) throw new Forbidden(`Unknown collection ${coll}`);
    if (ids.length && role === 'employee') throw new Forbidden('Employee-க்கு நீக்க அனுமதி இல்லை');
    for (const id of ids) q.delRec.run(nextVersion(), user.name, t, coll, String(id));
  }
  for (const [key, val] of Object.entries(body.docs || {})) {
    if (!DOCS.includes(key)) throw new Forbidden(`Unknown doc ${key}`);
    if (key === 'settings' && role !== 'admin') throw new Forbidden('Settings-ஐ Admin மட்டுமே மாற்ற முடியும்');
    q.upsertRec.run('doc', key, JSON.stringify(val), nextVersion(), user.name, t);
  }
  return currentVersion();
});

app.post('/api/sync', A.requireAuth, (req, res) => {
  try {
    res.json({ version: applySync(req.user, req.body || {}) });
  } catch (e) {
    if (e instanceof Forbidden) return res.status(403).json({ error: e.message });
    console.error(e);
    res.status(500).json({ error: 'Server பிழை' });
  }
});

// Atomic receipt number so two counters never print the same number.
app.post('/api/receipt-no', A.requireAuth, (req, res) => {
  const n = db.transaction(() => {
    const v = Number(meta('receipt', '0')) + 1;
    setMeta.run('receipt', String(v));
    return v;
  })();
  const prefix = String((req.body && req.body.prefix) || 'R').replace(/[^\w-]/g, '').slice(0, 8) || 'R';
  res.json({ receiptNo: `${prefix}-${String(n).padStart(5, '0')}` });
});

// ---------- saved portal passwords ----------
app.post('/api/secret/encrypt', A.requireAuth, A.requireRole('admin', 'manager'), (req, res) => res.json({ blob: encrypt(req.body && req.body.text) }));
app.post('/api/secret/decrypt', A.requireAuth, A.requireRole('admin', 'manager'), (req, res) => res.json({ text: decrypt(req.body && req.body.blob) }));

// ---------- backup / restore (admin) ----------
app.get('/api/backup', A.requireAuth, A.requireRole('admin'), (_req, res) => {
  const out = { schema: 1, exportedAt: now(), counters: { receipt: Number(meta('receipt', '0')) } };
  COLLS.forEach((c) => { out[c] = []; });
  for (const r of q.allLive.all()) {
    const d = JSON.parse(r.data);
    if (r.coll === 'doc') out[r.id] = d; else if (out[r.coll]) out[r.coll].push(d);
  }
  res.setHeader('Content-Disposition', `attachment; filename="maiyam-backup-${now().slice(0, 10)}.json"`);
  res.json(out);
});
app.post('/api/restore', A.requireAuth, A.requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (!b.schema || !Array.isArray(b.customers)) return res.status(400).json({ error: 'இது Maiyam Desk backup file அல்ல' });
  db.transaction(() => {
    q.wipe.run(nextVersion());
    const t = now();
    for (const c of COLLS) for (const rec of b[c] || []) if (rec && rec.id) q.upsertRec.run(c, String(rec.id), JSON.stringify(rec), nextVersion(), req.user.name, t);
    if (b.settings) q.upsertRec.run('doc', 'settings', JSON.stringify(b.settings), nextVersion(), req.user.name, t);
    if (b.dismissed) q.upsertRec.run('doc', 'dismissed', JSON.stringify(b.dismissed), nextVersion(), req.user.name, t);
    setMeta.run('receipt', String(Number(b.counters && b.counters.receipt) || 0));
    (b.applications || []).forEach((a) => bumpReceiptCounter(a.receiptNo));
  })();
  res.json({ ok: true, customers: b.customers.length, applications: (b.applications || []).length });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// ================= pages =================
const page = (f) => (req, res) => res.sendFile(path.join(PUBLIC, f));
app.get('/login', page('login.html'));
['admin', 'manager', 'employee'].forEach((p) => app.get(`/${p}`, (req, res) => {
  const u = A.sessionUser(req);
  if (u && u.role === p) return res.redirect('/');
  res.redirect(`/login?portal=${p}`);
}));
app.get('/', (req, res) => (A.sessionUser(req) ? page('index.html')(req, res) : res.redirect('/login')));
app.use(express.static(PUBLIC, { index: false, maxAge: 0 }));

// ---------- automatic daily database backup (keeps 14 days) ----------
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
async function dailyBackup() {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const file = path.join(BACKUP_DIR, `maiyam-${now().slice(0, 10)}.db`);
    if (!fs.existsSync(file)) await db.backup(file);
    const old = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.db')).sort();
    while (old.length > 14) fs.unlinkSync(path.join(BACKUP_DIR, old.shift()));
  } catch (e) { console.error('backup failed', e.message); }
}
dailyBackup();
setInterval(dailyBackup, 3600000).unref();

app.listen(PORT, HOST, () => {
  console.log(`Maiyam Desk web running → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (HOST === '0.0.0.0') {
    const ips = Object.entries(require('os').networkInterfaces()).filter(([n]) => !/vEthernet|VirtualBox|VMware|WSL|Hyper-V/i.test(n)).flatMap(([, v]) => v)
      .filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => i.address);
    console.log('Other PCs on the same Wi-Fi/LAN can open:');
    for (const ip of ips) console.log(`   http://${ip}:${PORT}`);
  }
  if (q.userCount.get().n === 0) console.log('First run: open the address above and create the Admin account.');
});
