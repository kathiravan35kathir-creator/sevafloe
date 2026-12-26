// Maiyam Desk — Express app (shared by the local server in index.js and the Netlify Function).
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const D = require('./db');
const A = require('./auth');

const PUBLIC = path.join(__dirname, '..', 'public');
const COLLS = ['customers', 'applications', 'enquiries', 'links', 'ledger', 'reminders'];
const DOCS = ['settings', 'dismissed'];
const now = () => new Date().toISOString();
const uid = () => Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const isUnique = (e) => e && (e.code === '23505' || /UNIQUE/i.test(String(e.code || e.message)));

const SQL = {
  userCount: 'SELECT CAST(COUNT(*) AS INTEGER) AS n FROM users',
  userByName: 'SELECT * FROM users WHERE lower(username) = lower(?)',
  userById: 'SELECT * FROM users WHERE id = ?',
  insUser: 'INSERT INTO users(id, username, name, role, pass_hash, active, created_by, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
  listUsers: `SELECT u.id, u.username, u.name, u.role, u.active, u.created_at, u.last_login, c.name AS created_by_name
              FROM users u LEFT JOIN users c ON c.id = u.created_by
              ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, u.name`,
  getRec: 'SELECT data, deleted FROM records WHERE coll = ? AND id = ?',
  upsertRec: `INSERT INTO records(coll, id, data, version, deleted, updated_by, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)
              ON CONFLICT(coll, id) DO UPDATE SET data = excluded.data, version = excluded.version, deleted = 0,
              updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  delRec: 'UPDATE records SET data = NULL, deleted = 1, version = ?, updated_by = ?, updated_at = ? WHERE coll = ? AND id = ?',
  allLive: 'SELECT coll, id, data FROM records WHERE deleted = 0',
  since: 'SELECT coll, id, data, deleted, version FROM records WHERE version > ? ORDER BY version',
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

const SETUP_CODE = process.env.SETUP_CODE || '';
const sha = (v) => crypto.createHash('sha256').update(String(v || '')).digest();
const setupCodeOk = (v) => !SETUP_CODE || crypto.timingSafeEqual(sha(v), sha(SETUP_CODE));

class Forbidden extends Error {}
async function bumpReceiptCounter(d, receiptNo) {
  const m = /(\d+)\s*$/.exec(receiptNo || '');
  if (m) await D.raiseTo(d, 'receipt', Number(m[1]));
}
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
    const d = await D.open();
    const needsSetup = (await d.get(SQL.userCount)).n === 0;
    res.json({ needsSetup, needsCode: needsSetup && !!SETUP_CODE });
  }));

  app.post('/api/setup', h(async (req, res) => {
    const done = { status: 409, error: 'Admin ஏற்கனவே உருவாக்கப்பட்டுள்ளது' };
    const d = await D.open();
    if ((await d.get(SQL.userCount)).n > 0) return res.status(done.status).json({ error: done.error });
    if (await A.isLocked('setup', 10)) return res.status(429).json({ error: 'பல தவறான முயற்சிகள். 15 நிமிடம் கழித்து முயற்சிக்கவும்.' });
    const { name, username, password, setupCode } = req.body || {};
    if (!setupCodeOk(setupCode)) { await A.noteFail('setup'); return res.status(403).json({ error: 'Setup code தவறு' }); }
    const err = A.validateUsername(username) || A.validatePassword(password) || (!String(name || '').trim() && 'பெயர் தேவை');
    if (err) return res.status(400).json({ error: err });
    const passHash = A.hashPassword(password);
    const id = await d.tx(async (t) => {
      if ((await t.get(SQL.userCount)).n > 0) return null;
      // Unique marker row: a second, concurrent setup blocks here and then gets nothing back.
      const won = await t.get("INSERT INTO meta(key, value) VALUES('setup_done', ?) ON CONFLICT(key) DO NOTHING RETURNING key", [now()]);
      if (!won) return null;
      const newId = uid();
      await t.run(SQL.insUser, [newId, username.trim(), String(name).trim(), 'admin', passHash, null, now()]);
      return newId;
    });
    if (!id) return res.status(done.status).json({ error: done.error });
    await A.createSession(res, req, id);
    res.json({ user: publicUser(await d.get(SQL.userById, [id])) });
  }));

  app.post('/api/login', h(async (req, res) => {
    const { username, password, portal } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'Username, password தேவை' });
    const key = `${req.clientIp}|${username.trim().toLowerCase()}`;
    const ukey = 'user|' + username.trim().toLowerCase(); // across all IPs
    const mins = (await A.isLocked(key)) || (await A.isLocked(ukey, 40));
    if (mins) return res.status(429).json({ error: `பல தவறான முயற்சிகள். ${mins} நிமிடம் கழித்து முயற்சிக்கவும்.` });
    const d = await D.open();
    const u = await d.get(SQL.userByName, [username.trim()]);
    const ok = A.verifyPassword(password, u ? u.pass_hash : A.DUMMY) && u;
    if (!ok) { await A.noteFail(key); await A.noteFail(ukey); return res.status(401).json({ error: 'Username அல்லது password தவறு' }); }
    if (!u.active) return res.status(403).json({ error: 'இந்த கணக்கு முடக்கப்பட்டுள்ளது. Admin-ஐ தொடர்பு கொள்ளவும்.' });
    if (portal && A.ROLES.includes(portal) && portal !== u.role) {
      await A.noteFail(key);
      return res.status(403).json({ error: `இது ${portal} portal. உங்கள் கணக்கு ${u.role} — ${u.role} portal-ல் login செய்யவும்.`, role: u.role });
    }
    await A.clearFails(key); await A.clearFails(ukey);
    await d.run('UPDATE users SET last_login = ? WHERE id = ?', [now(), u.id]);
    await A.createSession(res, req, u.id);
    res.json({ user: publicUser(u) });
  }));

  app.post('/api/logout', h(async (req, res) => { await A.destroySession(req, res); res.json({ ok: true }); }));
  app.get('/api/me', A.requireAuth, (req, res) => res.json({ user: req.user }));

  app.post('/api/me/password', A.requireAuth, h(async (req, res) => {
    const { current, next } = req.body || {};
    const d = await D.open();
    const u = await d.get(SQL.userById, [req.user.id]);
    if (!A.verifyPassword(String(current || ''), u.pass_hash)) return res.status(400).json({ error: 'தற்போதைய password தவறு' });
    const err = A.validatePassword(next);
    if (err) return res.status(400).json({ error: err });
    await d.run('UPDATE users SET pass_hash = ? WHERE id = ?', [A.hashPassword(next), u.id]);
    res.json({ ok: true });
  }));

  // ================= user management =================
  app.get('/api/staff', A.requireAuth, h(async (_req, res) => {
    const rows = await (await D.open()).all('SELECT name FROM users WHERE active = 1 ORDER BY name');
    res.json({ names: rows.map((r) => r.name) });
  }));

  app.get('/api/users', A.requireAuth, A.requireRole('admin', 'manager'), h(async (req, res) => {
    const all = await (await D.open()).all(SQL.listUsers);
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
    const d = await D.open();
    const dup = { status: 409, error: 'இந்த username ஏற்கனவே உள்ளது' };
    if (await d.get(SQL.userByName, [username.trim()])) return res.status(dup.status).json({ error: dup.error });
    const id = uid();
    try {
      await d.run(SQL.insUser, [id, username.trim(), String(name).trim(), role, A.hashPassword(password), req.user.id, now()]);
    } catch (e) {
      if (isUnique(e)) return res.status(dup.status).json({ error: dup.error });
      throw e;
    }
    res.json({ user: publicUser(await d.get(SQL.userById, [id])) });
  }));

  app.patch('/api/users/:id', A.requireAuth, A.requireRole('admin', 'manager'), h(async (req, res) => {
    const d = await D.open();
    const target = await d.get(SQL.userById, [req.params.id]);
    if (!target) return res.status(404).json({ error: 'User இல்லை' });
    if (!A.canManage(req.user.role, target.role)) return res.status(403).json({ error: 'இந்த user-ஐ மாற்ற அனுமதி இல்லை' });
    const { name, password, active } = req.body || {};
    if (name !== undefined && !String(name).trim()) return res.status(400).json({ error: 'பெயர் தேவை' });
    const pwErr = password ? A.validatePassword(password) : null;
    if (pwErr) return res.status(400).json({ error: pwErr });
    await d.tx(async (t) => {
      if (name !== undefined) await t.run('UPDATE users SET name = ? WHERE id = ?', [String(name).trim(), target.id]);
      if (password) {
        await t.run('UPDATE users SET pass_hash = ? WHERE id = ?', [A.hashPassword(password), target.id]);
        await A.delUserSessions(t, target.id); // force re-login with the new password
      }
      if (active !== undefined) {
        await t.run('UPDATE users SET active = ? WHERE id = ?', [active ? 1 : 0, target.id]);
        if (!active) await A.delUserSessions(t, target.id);
      }
    });
    res.json({ user: publicUser(await d.get(SQL.userById, [target.id])) });
  }));

  // ================= data =================
  app.get('/api/data', A.requireAuth, h(async (req, res) => {
    const d = await D.open();
    // Read the version first: anything written after this point will show up in the next /changes poll.
    const out = { version: await D.currentVersion(d), docs: {} };
    COLLS.forEach((c) => { out[c] = []; });
    for (const r of await d.all(SQL.allLive)) {
      const data = visible(req.user, r.coll, JSON.parse(r.data));
      if (data == null) continue;
      if (r.coll === 'doc') out.docs[r.id] = data;
      else if (out[r.coll]) out[r.coll].push(data);
    }
    res.json(out);
  }));

  app.get('/api/changes', A.requireAuth, h(async (req, res) => {
    const d = await D.open();
    const since = Number(req.query.since) || 0;
    const version = await D.currentVersion(d);
    const rows = (await d.all(SQL.since, [since]))
      .filter((r) => r.version <= version)
      .map((r) => ({ coll: r.coll, id: r.id, data: r.deleted ? null : visible(req.user, r.coll, JSON.parse(r.data)), deleted: !!r.deleted }))
      .filter((r) => r.deleted || r.data != null);
    res.json({ version, records: rows });
  }));

  app.post('/api/sync', A.requireAuth, h(async (req, res) => {
    const user = req.user;
    const body = req.body || {};
    const d = await D.open();
    try {
      const version = await d.tx(async (t) => {
        const ts = now();
        const role = user.role;
        for (const [coll, recs] of Object.entries(body.upserts || {})) {
          if (!COLLS.includes(coll) || !Array.isArray(recs)) throw new Forbidden(`Unknown collection ${coll}`);
          for (const rec of recs) {
            if (!rec || typeof rec.id !== 'string' || rec.id.length > 64) throw new Forbidden('Bad record');
            const row = await t.get(SQL.getRec, [coll, rec.id]);
            const old = row && !row.deleted ? JSON.parse(row.data) : null;
            if (role === 'employee') {
              if (coll === 'links') throw new Forbidden('Employee-க்கு இணைப்புகளை மாற்ற அனுமதி இல்லை');
              if (coll === 'ledger' && old) throw new Forbidden('Employee-க்கு வரவு/செலவு மாற்ற அனுமதி இல்லை');
            }
            if (coll === 'links' && rec.password === '(hidden)') rec.password = old ? old.password : '';
            stamp(user, coll, rec, old);
            if (coll === 'applications') await bumpReceiptCounter(t, rec.receiptNo);
            await t.run(SQL.upsertRec, [coll, rec.id, JSON.stringify(rec), await D.nextVersion(t), user.name, ts]);
          }
        }
        for (const [coll, ids] of Object.entries(body.deletes || {})) {
          if (!COLLS.includes(coll) || !Array.isArray(ids)) throw new Forbidden(`Unknown collection ${coll}`);
          if (ids.length && role === 'employee') throw new Forbidden('Employee-க்கு நீக்க அனுமதி இல்லை');
          for (const id of ids) await t.run(SQL.delRec, [await D.nextVersion(t), user.name, ts, coll, String(id)]);
        }
        for (const [key, val] of Object.entries(body.docs || {})) {
          if (!DOCS.includes(key)) throw new Forbidden(`Unknown doc ${key}`);
          if (key === 'settings' && role !== 'admin') throw new Forbidden('Settings-ஐ Admin மட்டுமே மாற்ற முடியும்');
          await t.run(SQL.upsertRec, ['doc', key, JSON.stringify(val), await D.nextVersion(t), user.name, ts]);
        }
        return D.currentVersion(t);
      });
      res.json({ version });
    } catch (e) {
      if (e instanceof Forbidden) return res.status(403).json({ error: e.message });
      throw e;
    }
  }));

  // Atomic receipt number so two counters never print the same number.
  app.post('/api/receipt-no', A.requireAuth, h(async (req, res) => {
    const n = await D.incr(await D.open(), 'receipt');
    const prefix = String((req.body && req.body.prefix) || 'R').replace(/[^\w-]/g, '').slice(0, 8) || 'R';
    res.json({ receiptNo: `${prefix}-${String(n).padStart(5, '0')}` });
  }));

  // ---------- saved portal passwords ----------
  app.post('/api/secret/encrypt', A.requireAuth, A.requireRole('admin', 'manager'), (req, res) => res.json({ blob: D.encrypt(req.body && req.body.text) }));
  app.post('/api/secret/decrypt', A.requireAuth, A.requireRole('admin', 'manager'), (req, res) => res.json({ text: D.decrypt(req.body && req.body.blob) }));

  // ---------- backup / restore (admin) ----------
  app.get('/api/backup', A.requireAuth, A.requireRole('admin'), h(async (_req, res) => {
    const d = await D.open();
    const out = { schema: 1, exportedAt: now(), counters: { receipt: Number(await D.meta(d, 'receipt', '0')) } };
    COLLS.forEach((c) => { out[c] = []; });
    for (const r of await d.all(SQL.allLive)) {
      const x = JSON.parse(r.data);
      if (r.coll === 'doc') out[r.id] = x; else if (out[r.coll]) out[r.coll].push(x);
    }
    res.setHeader('Content-Disposition', `attachment; filename="maiyam-backup-${now().slice(0, 10)}.json"`);
    res.json(out);
  }));
  app.post('/api/restore', A.requireAuth, A.requireRole('admin'), h(async (req, res) => {
    const b = req.body || {};
    if (!b.schema || !Array.isArray(b.customers)) return res.status(400).json({ error: 'இது Maiyam Desk backup file அல்ல' });
    const d = await D.open();
    await d.tx(async (t) => {
      await t.run('UPDATE records SET data = NULL, deleted = 1, version = ? WHERE deleted = 0', [await D.nextVersion(t)]);
      const ts = now();
      for (const c of COLLS) {
        for (const rec of b[c] || []) {
          if (rec && rec.id) await t.run(SQL.upsertRec, [c, String(rec.id), JSON.stringify(rec), await D.nextVersion(t), req.user.name, ts]);
        }
      }
      if (b.settings) await t.run(SQL.upsertRec, ['doc', 'settings', JSON.stringify(b.settings), await D.nextVersion(t), req.user.name, ts]);
      if (b.dismissed) await t.run(SQL.upsertRec, ['doc', 'dismissed', JSON.stringify(b.dismissed), await D.nextVersion(t), req.user.name, ts]);
      await D.setMeta(t, 'receipt', Number(b.counters && b.counters.receipt) || 0);
      for (const a of b.applications || []) await bumpReceiptCounter(t, a.receiptNo);
    });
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
    app.get('/', h(async (req, res) => ((await A.sessionUser(req)) ? page('index.html')(req, res) : res.redirect('/login'))));
    app.use(express.static(PUBLIC, { index: false, maxAge: 0 }));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    console.error(err);
    const m = String(err.message || '');
    let msg = 'Server பிழை', code = 'SERVER_ERROR';
    if (/SECRET_KEY/.test(m)) { msg = 'Server-ல் SECRET_KEY அமைக்கப்படவில்லை'; code = 'SECRET_KEY_MISSING'; }
    else if (m === 'DB_NOT_CONFIGURED') { msg = 'Database இணைக்கப்படவில்லை (Netlify DB / NETLIFY_DATABASE_URL இல்லை)'; code = m; }
    else if (m.startsWith('DB_CONNECT_FAILED')) { msg = 'Database-உடன் இணைக்க முடியவில்லை'; code = m; }
    res.status(500).json({ error: msg, code });
  });
  return app;
}

module.exports = { createApp, SQL };
