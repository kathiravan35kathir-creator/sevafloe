// Maiyam Desk — Express app (shared by the local server in index.js and the Netlify Function).
// Storage goes through server/repo.js: Firebase Firestore, Postgres or SQLite.
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { repo, KIND } = require('./repo');
const { encrypt, decrypt } = require('./db');
const A = require('./auth');

const PUBLIC = path.join(__dirname, '..', 'public');
const COLLS = ['customers', 'applications', 'enquiries', 'links', 'ledger', 'reminders'];
const DOCS = ['settings', 'dismissed'];
const ROLE_ORDER = { admin: 0, manager: 1, employee: 2 };
const now = () => new Date().toISOString();
const uid = () => Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role });
const receiptNum = (no) => { const m = /(\d+)\s*$/.exec(no || ''); return m ? Number(m[1]) : 0; };

// ---------- role-based filtering of what a user may read ----------
function visible(user, coll, data) {
  if (user.role === 'employee') {
    if (coll === 'ledger') return null;
    if (coll === 'links' && data) return { ...data, password: data.password ? '(hidden)' : '' };
  }
  return data;
}

const SETUP_CODE = process.env.SETUP_CODE || '';
const sha = (v) => crypto.createHash('sha256').update(String(v || '')).digest();
const setupCodeOk = (v) => !SETUP_CODE || crypto.timingSafeEqual(sha(v), sha(SETUP_CODE));

class Forbidden extends Error {}
// Stamp server-side identity on newly added history / note entries.
function stamp(user, coll, rec, old) {
  if (coll === 'applications' && Array.isArray(rec.history)) {
    const oldLen = old && Array.isArray(old.history) ? old.history.length : 0;
    rec.history.forEach((x, i) => { if (i >= oldLen && x) x.by = user.name; });
  }
  if (coll === 'customers' && Array.isArray(rec.notes)) {
    const oldIds = new Set(((old && old.notes) || []).map((n) => n.id));
    rec.notes.forEach((n) => { if (n && !oldIds.has(n.id)) n.by = user.name; });
  }
  return rec;
}

// Turn a /api/sync body into a flat list of record changes (validated for shape).
function syncItems(body, role) {
  const items = [];
  for (const [coll, recs] of Object.entries(body.upserts || {})) {
    if (!COLLS.includes(coll) || !Array.isArray(recs)) throw new Forbidden(`Unknown collection ${coll}`);
    for (const rec of recs) {
      if (!rec || typeof rec.id !== 'string' || rec.id.length > 64) throw new Forbidden('Bad record');
      items.push({ coll, id: rec.id, rec });
    }
  }
  for (const [coll, ids] of Object.entries(body.deletes || {})) {
    if (!COLLS.includes(coll) || !Array.isArray(ids)) throw new Forbidden(`Unknown collection ${coll}`);
    if (ids.length && role === 'employee') throw new Forbidden('Employee-க்கு நீக்க அனுமதி இல்லை');
    for (const id of ids) items.push({ coll, id: String(id).slice(0, 64), del: true });
  }
  for (const [key, val] of Object.entries(body.docs || {})) {
    if (!DOCS.includes(key)) throw new Forbidden(`Unknown doc ${key}`);
    if (key === 'settings' && role !== 'admin') throw new Forbidden('Settings-ஐ Admin மட்டுமே மாற்ற முடியும்');
    items.push({ coll: 'doc', id: key, rec: val, isDoc: true });
  }
  return items;
}
// Permission checks + server-side fixes for one change, given the stored version (old).
const computeChange = (user) => (it, old) => {
  if (it.del || it.isDoc) return { data: it.rec };
  const rec = it.rec;
  if (user.role === 'employee') {
    if (it.coll === 'links') throw new Forbidden('Employee-க்கு இணைப்புகளை மாற்ற அனுமதி இல்லை');
    if (it.coll === 'ledger' && old) throw new Forbidden('Employee-க்கு வரவு/செலவு மாற்ற அனுமதி இல்லை');
  }
  if (it.coll === 'links' && rec.password === '(hidden)') rec.password = old ? old.password : '';
  stamp(user, it.coll, rec, old);
  return { data: rec, receipt: it.coll === 'applications' ? receiptNum(rec.receiptNo) : 0 };
};

function createApp({ serveStatic = true } = {}) {
  const app = express();
  app.set('trust proxy', process.env.TRUST_PROXY === '1');
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    // On Netlify the edge sets this header itself, so it cannot be faked by the client.
    req.clientIp = req.headers['x-nf-client-connection-ip'] || req.ip;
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

  // ================= auth =================
  app.get('/api/setup-status', h(async (_req, res) => {
    const needsSetup = !(await (await repo()).hasUsers());
    res.json({ needsSetup, needsCode: needsSetup && !!SETUP_CODE, db: KIND });
  }));

  app.post('/api/setup', h(async (req, res) => {
    const done = { status: 409, error: 'Admin ஏற்கனவே உருவாக்கப்பட்டுள்ளது' };
    const r = await repo();
    if (await r.hasUsers()) return res.status(done.status).json({ error: done.error });
    if (await A.isLocked('setup', 10)) return res.status(429).json({ error: 'பல தவறான முயற்சிகள். 15 நிமிடம் கழித்து முயற்சிக்கவும்.' });
    const { name, username, password, setupCode } = req.body || {};
    if (!setupCodeOk(setupCode)) { await A.noteFail('setup'); return res.status(403).json({ error: 'Setup code தவறு' }); }
    const err = A.validateUsername(username) || A.validatePassword(password) || (!String(name || '').trim() && 'பெயர் தேவை');
    if (err) return res.status(400).json({ error: err });
    const u = { id: uid(), username: username.trim(), name: String(name).trim(), role: 'admin', pass_hash: A.hashPassword(password), created_by: null, created_at: now() };
    if (!(await r.createFirstAdmin(u))) return res.status(done.status).json({ error: done.error });
    await A.createSession(res, req, u.id);
    res.json({ user: publicUser(u) });
  }));

  app.post('/api/login', h(async (req, res) => {
    const { username, password, portal } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'Username, password தேவை' });
    const key = `${req.clientIp}|${username.trim().toLowerCase()}`;
    const ukey = 'user|' + username.trim().toLowerCase(); // across all IPs
    const mins = (await A.isLocked(key)) || (await A.isLocked(ukey, 40));
    if (mins) return res.status(429).json({ error: `பல தவறான முயற்சிகள். ${mins} நிமிடம் கழித்து முயற்சிக்கவும்.` });
    const r = await repo();
    const u = await r.userByName(username.trim());
    const ok = A.verifyPassword(password, u ? u.pass_hash : A.DUMMY) && u;
    if (!ok) { await A.noteFail(key); await A.noteFail(ukey); return res.status(401).json({ error: 'Username அல்லது password தவறு' }); }
    if (!u.active) return res.status(403).json({ error: 'இந்த கணக்கு முடக்கப்பட்டுள்ளது. Admin-ஐ தொடர்பு கொள்ளவும்.' });
    if (portal && A.ROLES.includes(portal) && portal !== u.role) {
      await A.noteFail(key);
      return res.status(403).json({ error: `இது ${portal} portal. உங்கள் கணக்கு ${u.role} — ${u.role} portal-ல் login செய்யவும்.`, role: u.role });
    }
    await A.clearFails(key); await A.clearFails(ukey);
    await r.updateUser(u.id, { last_login: now() });
    await A.createSession(res, req, u.id);
    res.json({ user: publicUser(u) });
  }));

  app.post('/api/logout', h(async (req, res) => { await A.destroySession(req, res); res.json({ ok: true }); }));
  app.get('/api/me', A.requireAuth, (req, res) => res.json({ user: req.user }));

  app.post('/api/me/password', A.requireAuth, h(async (req, res) => {
    const { current, next } = req.body || {};
    const r = await repo();
    const u = await r.userById(req.user.id);
    if (!A.verifyPassword(String(current || ''), u.pass_hash)) return res.status(400).json({ error: 'தற்போதைய password தவறு' });
    const err = A.validatePassword(next);
    if (err) return res.status(400).json({ error: err });
    await r.updateUser(u.id, { pass_hash: A.hashPassword(next) });
    res.json({ ok: true });
  }));

  // ================= user management =================
  app.get('/api/staff', A.requireAuth, h(async (_req, res) => {
    res.json({ names: (await (await repo()).staffNames()).sort((a, b) => a.localeCompare(b)) });
  }));

  app.get('/api/users', A.requireAuth, A.requireRole('admin', 'manager'), h(async (req, res) => {
    const all = (await (await repo()).listUsers())
      .sort((a, b) => (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || a.name.localeCompare(b.name));
    const list = req.user.role === 'admin' ? all : all.filter((u) => u.role === 'employee' || u.id === req.user.id);
    res.json({ users: list });
  }));

  app.post('/api/users', A.requireAuth, A.requireRole('admin', 'manager'), h(async (req, res) => {
    const { name, username, password, role } = req.body || {};
    if (!A.canManage(req.user.role, role)) {
      return res.status(403).json({ error: role === 'manager' ? 'Manager-ஐ Admin மட்டுமே உருவாக்க முடியும்' : 'இந்த வகை user-ஐ உருவாக்க அனுமதி இல்லை' });
    }
    const err = A.validateUsername(username) || A.validatePassword(password) || (!String(name || '').trim() && 'பெயர் தேவை');
    if (err) return res.status(400).json({ error: err });
    const u = { id: uid(), username: username.trim(), name: String(name).trim(), role, pass_hash: A.hashPassword(password), created_by: req.user.id, created_at: now() };
    if (!(await (await repo()).insertUser(u))) return res.status(409).json({ error: 'இந்த username ஏற்கனவே உள்ளது' });
    res.json({ user: publicUser(u) });
  }));

  app.patch('/api/users/:id', A.requireAuth, A.requireRole('admin', 'manager'), h(async (req, res) => {
    const r = await repo();
    const target = await r.userById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User இல்லை' });
    if (!A.canManage(req.user.role, target.role)) return res.status(403).json({ error: 'இந்த user-ஐ மாற்ற அனுமதி இல்லை' });
    const { name, password, active } = req.body || {};
    if (name !== undefined && !String(name).trim()) return res.status(400).json({ error: 'பெயர் தேவை' });
    const pwErr = password ? A.validatePassword(password) : null;
    if (pwErr) return res.status(400).json({ error: pwErr });
    const f = {};
    if (name !== undefined) f.name = String(name).trim();
    if (password) f.pass_hash = A.hashPassword(password);
    if (active !== undefined) f.active = !!active;
    // A new password or deactivation logs that user out everywhere.
    await r.updateUser(target.id, f, { killSessions: !!password || active === false });
    res.json({ user: publicUser(await r.userById(target.id)) });
  }));

  // ================= data =================
  app.get('/api/data', A.requireAuth, h(async (req, res) => {
    const { version, rows } = await (await repo()).allLive();
    const out = { version, docs: {} };
    COLLS.forEach((c) => { out[c] = []; });
    for (const r of rows) {
      const data = visible(req.user, r.coll, r.data);
      if (data == null) continue;
      if (r.coll === 'doc') out.docs[r.id] = data;
      else if (out[r.coll]) out[r.coll].push(data);
    }
    res.json(out);
  }));

  app.get('/api/changes', A.requireAuth, h(async (req, res) => {
    const { version, rows } = await (await repo()).since(Number(req.query.since) || 0);
    const records = rows
      .map((r) => ({ ...r, data: r.deleted ? null : visible(req.user, r.coll, r.data) }))
      .filter((r) => r.deleted || r.data != null);
    res.json({ version, records });
  }));

  app.post('/api/sync', A.requireAuth, h(async (req, res) => {
    try {
      const items = syncItems(req.body || {}, req.user.role);
      const version = await (await repo()).sync(items, computeChange(req.user), req.user.name, now());
      res.json({ version });
    } catch (e) {
      if (e instanceof Forbidden) return res.status(403).json({ error: e.message });
      throw e;
    }
  }));

  // Atomic receipt number so two counters never print the same number.
  app.post('/api/receipt-no', A.requireAuth, h(async (req, res) => {
    const n = await (await repo()).incrCounter('receipt');
    const prefix = String((req.body && req.body.prefix) || 'R').replace(/[^\w-]/g, '').slice(0, 8) || 'R';
    res.json({ receiptNo: `${prefix}-${String(n).padStart(5, '0')}` });
  }));

  // ---------- saved portal passwords ----------
  app.post('/api/secret/encrypt', A.requireAuth, A.requireRole('admin', 'manager'), (req, res) => res.json({ blob: encrypt(req.body && req.body.text) }));
  app.post('/api/secret/decrypt', A.requireAuth, A.requireRole('admin', 'manager'), (req, res) => res.json({ text: decrypt(req.body && req.body.blob) }));

  // ---------- backup / restore (admin) ----------
  app.get('/api/backup', A.requireAuth, A.requireRole('admin'), h(async (_req, res) => {
    const r = await repo();
    const out = { schema: 1, exportedAt: now(), counters: { receipt: await r.getCounter('receipt') } };
    COLLS.forEach((c) => { out[c] = []; });
    for (const row of (await r.allLive()).rows) {
      if (row.coll === 'doc') out[row.id] = row.data; else if (out[row.coll]) out[row.coll].push(row.data);
    }
    res.setHeader('Content-Disposition', `attachment; filename="maiyam-backup-${now().slice(0, 10)}.json"`);
    res.json(out);
  }));
  app.post('/api/restore', A.requireAuth, A.requireRole('admin'), h(async (req, res) => {
    const b = req.body || {};
    if (!b.schema || !Array.isArray(b.customers)) return res.status(400).json({ error: 'இது Maiyam Desk backup file அல்ல' });
    const rows = [];
    for (const c of COLLS) for (const rec of b[c] || []) if (rec && rec.id) rows.push({ coll: c, id: String(rec.id).slice(0, 64), data: rec });
    if (b.settings) rows.push({ coll: 'doc', id: 'settings', data: b.settings });
    if (b.dismissed) rows.push({ coll: 'doc', id: 'dismissed', data: b.dismissed });
    const receipt = Math.max(Number(b.counters && b.counters.receipt) || 0, ...(b.applications || []).map((a) => receiptNum(a && a.receiptNo)));
    await (await repo()).restore(rows, receipt, req.user.name, now());
    res.json({ ok: true, customers: b.customers.length, applications: (b.applications || []).length });
  }));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // ================= pages (local server only; on Netlify the CDN serves public/) =================
  if (serveStatic) {
    const page = (f) => (req, res) => res.sendFile(path.join(PUBLIC, f));
    app.get('/login', page('login.html'));
    A.ROLES.forEach((p) => app.get(`/${p}`, h(async (req, res) => {
      const u = await A.sessionUser(req);
      if (u && u.role === p) return res.redirect('/');
      res.redirect(`/login?portal=${p}`);
    })));
    app.get('/demo', (_req, res) => res.redirect('/login?demo=1&portal=admin'));
    // In demo mode the browser answers /api itself, so the page is served without a server session.
    const demoCookie = (req) => /(?:^|;\s*)md_demo=1(?:;|$)/.test(req.headers.cookie || '');
    app.get('/', h(async (req, res) => ((demoCookie(req) || (await A.sessionUser(req))) ? page('index.html')(req, res) : res.redirect('/login'))));
    app.use(express.static(PUBLIC, { index: false, maxAge: 0 }));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    console.error(err.cause || err);
    const m = String(err.message || '');
    let msg = 'Server பிழை', code = 'SERVER_ERROR';
    if (/SECRET_KEY/.test(m)) { msg = 'Server-ல் SECRET_KEY அமைக்கப்படவில்லை'; code = 'SECRET_KEY_MISSING'; }
    else if (m === 'DB_NOT_CONFIGURED') { msg = 'Database இணைக்கப்படவில்லை (Firebase settings இல்லை)'; code = m; }
    else if (m.startsWith('DB_CONNECT_FAILED')) { msg = 'Database-உடன் இணைக்க முடியவில்லை'; code = m; }
    res.status(500).json({ error: msg, code });
  });
  return app;
}

module.exports = { createApp };
